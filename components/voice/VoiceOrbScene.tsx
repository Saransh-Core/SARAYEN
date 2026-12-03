'use client';

import { Canvas, useFrame } from '@react-three/fiber';
import { useMemo, useRef, type MutableRefObject } from 'react';
import * as THREE from 'three';
import { orbLook, type OrbState } from './VoiceOrb';

const VERT = /* glsl */ `
  uniform float uTime;
  uniform float uAmp;
  varying vec3 vNormal;
  varying vec3 vView;
  varying float vDisp;
  void main() {
    vec3 p = position;
    float t = uTime;
    float n = sin(p.x * 2.6 + t * 1.15) * sin(p.y * 2.9 + t * 1.35) * sin(p.z * 2.3 + t * 0.9);
    float n2 = sin(p.x * 5.0 - t * 1.7 + p.y * 3.1) * 0.42;
    float d = (n + n2 * 0.45) * uAmp;
    vDisp = d;
    vec3 displaced = p + normal * d;
    vec4 mv = modelViewMatrix * vec4(displaced, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vView = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;

const FRAG = /* glsl */ `
  uniform vec3 uCore;
  uniform vec3 uRim;
  uniform float uTime;
  uniform float uGlow;
  uniform float uBands;
  varying vec3 vNormal;
  varying vec3 vView;
  varying float vDisp;
  void main() {
    float fres = pow(1.0 - max(dot(vNormal, vView), 0.0), 2.1);
    float key = max(dot(vNormal, normalize(vec3(-0.35, 0.75, 0.6))), 0.0);
    vec3 body = uCore * (0.9 + key * 1.65) + vec3(0.06, 0.09, 0.08) * key;
    vec3 col = mix(body, uRim, clamp(fres * uGlow + vDisp * 1.35, 0.0, 1.0));
    float band = sin(vNormal.y * 9.0 + uTime * 2.4) * 0.5 + 0.5;
    col += uRim * band * uBands * 0.22;
    gl_FragColor = vec4(col, 0.96);
  }
`;

/* SUTR Grounded Industrial Palette in Three.js Color space */
const COLORS = {
  core: new THREE.Color('#23483D'),       // Industrial Green core
  rimIdle: new THREE.Color('#397D78'),    // Muted Teal resting rim
  rimListen: new THREE.Color('#E58A35'),  // Safety Orange active listening
  rimSpeak: new THREE.Color('#F2F0E9'),   // Warm White speaking reply
  rimError: new THREE.Color('#C4493A'),   // Warm Brick error alert
  rimSuccess: new THREE.Color('#6FA894'), // Soft Industrial Green confirmation
};

interface Props {
  state: OrbState;
  level: MutableRefObject<number>;
  active: boolean;
  onReady: () => void;
}

const PARTICLE_COUNT = 120;

function AcousticWaveStage({ state: phase, level, onReady }: Omit<Props, 'active'>) {
  const state = orbLook(phase);
  const coreMesh = useRef<THREE.Mesh>(null);
  const waveRingA = useRef<THREE.Mesh>(null);
  const waveRingB = useRef<THREE.Mesh>(null);
  const particlesRef = useRef<THREE.Points>(null);
  const smooth = useRef(0);
  const readyFired = useRef(false);

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uAmp: { value: 0.05 },
      uGlow: { value: 0.9 },
      uBands: { value: 0 },
      uCore: { value: COLORS.core.clone() },
      uRim: { value: COLORS.rimIdle.clone() },
    }),
    [],
  );

  const particleGeometry = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    const positions = new Float32Array(PARTICLE_COUNT * 3);
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const theta = (i / PARTICLE_COUNT) * Math.PI * 2 * 4;
      const phi = (((i * 37) % 100) / 100) * Math.PI * 2;
      const r = 1.45 + (((i * 19) % 100) / 100) * 0.95;
      positions[i * 3] = Math.cos(theta) * r;
      positions[i * 3 + 1] = Math.sin(phi) * 0.44 * (r - 0.9);
      positions[i * 3 + 2] = Math.sin(theta) * r;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return geo;
  }, []);

  useFrame((frame, dt) => {
    if (!readyFired.current) {
      readyFired.current = true;
      onReady();
    }
    const t = frame.clock.elapsedTime;
    const targetLevel = state === 'listening' ? level.current : state === 'speaking' ? 0.22 + 0.18 * Math.abs(Math.sin(t * 6.0)) : 0;
    smooth.current += (targetLevel - smooth.current) * Math.min(1, dt * 11);
    const breathe = 0.5 + 0.5 * Math.sin(t * (state === 'idle' ? 0.85 : 1.55));

    let amp = 0.04 + breathe * 0.015;
    let glow = 0.8;
    let bands = 0;
    let spin = 0.12;

    if (state === 'listening') {
      amp = 0.08 + smooth.current * 0.36 + breathe * 0.02;
      glow = 1.25 + smooth.current * 0.7;
      spin = 0.22 + smooth.current * 0.5;
    } else if (state === 'processing') {
      amp = 0.09 + Math.sin(t * 3.1) * 0.02;
      glow = 1.3;
      bands = 0.85;
      spin = 1.15;
    } else if (state === 'speaking') {
      amp = 0.075 + (0.5 + 0.5 * Math.sin(t * 6.8)) * 0.065;
      glow = 1.2;
      bands = 0.35;
      spin = 0.26;
    } else if (state === 'waiting') {
      amp = 0.055 + breathe * 0.03;
      glow = 1.05 + breathe * 0.2;
      spin = 0.07;
    } else if (state === 'success') {
      amp = 0.05;
      glow = 1.45;
      spin = 0.18;
    } else if (state === 'error') {
      amp = 0.04 + Math.max(0, Math.sin(t * 12)) * 0.025;
      glow = 1.05;
      spin = 0.05;
    }

    uniforms.uTime.value = t;
    uniforms.uAmp.value += (amp - uniforms.uAmp.value) * Math.min(1, dt * 6);
    uniforms.uGlow.value += (glow - uniforms.uGlow.value) * Math.min(1, dt * 4);
    uniforms.uBands.value += (bands - uniforms.uBands.value) * Math.min(1, dt * 5);

    const targetRim =
      state === 'listening'
        ? COLORS.rimListen
        : state === 'error'
          ? COLORS.rimError
          : state === 'success'
            ? COLORS.rimSuccess
            : state === 'speaking'
              ? COLORS.rimSpeak
              : COLORS.rimIdle;
    uniforms.uRim.value.lerp(targetRim, Math.min(1, dt * 4));

    if (coreMesh.current) coreMesh.current.rotation.y += dt * spin;

    const rings = [waveRingA.current, waveRingB.current];
    rings.forEach((ring, idx) => {
      if (!ring) return;
      const base = 1.32 + idx * 0.3;
      const pulse = Math.sin(t * (state === 'listening' || state === 'speaking' ? 2.9 : 0.95) - idx * 1.1) * 0.045;
      ring.scale.setScalar(base + smooth.current * (0.26 + idx * 0.12) + pulse);
      ring.rotation.z += dt * (idx % 2 === 0 ? 0.16 : -0.14) * (state === 'processing' ? 2.4 : 1.0);
      const mat = ring.material as THREE.MeshBasicMaterial;
      mat.opacity = state === 'idle' ? 0.24 - idx * 0.06 : 0.54 - idx * 0.12;
      mat.color.lerp(state === 'error' ? COLORS.rimError : idx === 0 ? COLORS.rimListen : COLORS.rimSpeak, Math.min(1, dt * 4));
    });

    if (particlesRef.current) {
      particlesRef.current.rotation.y += dt * (0.1 + smooth.current * 0.4 + (state === 'processing' ? 0.5 : 0));
      particlesRef.current.scale.setScalar(1 + smooth.current * 0.18);
      const pMat = particlesRef.current.material as THREE.PointsMaterial;
      pMat.color.lerp(state === 'error' ? COLORS.rimError : state === 'listening' ? COLORS.rimListen : COLORS.rimSpeak, Math.min(1, dt * 4));
    }
  });

  return (
    <group>
      <mesh ref={coreMesh}>
        <icosahedronGeometry args={[0.92, 32]} />
        <shaderMaterial vertexShader={VERT} fragmentShader={FRAG} uniforms={uniforms} transparent />
      </mesh>

      <mesh ref={waveRingA} rotation={[Math.PI / 2.35, 0.16, 0]}>
        <torusGeometry args={[1, 0.01, 8, 96]} />
        <meshBasicMaterial color="#E58A35" transparent opacity={0.32} />
      </mesh>
      <mesh ref={waveRingB} rotation={[Math.PI / 2.6, -0.22, 0]}>
        <torusGeometry args={[1, 0.007, 8, 96]} />
        <meshBasicMaterial color="#F2F0E9" transparent opacity={0.22} />
      </mesh>

      <points ref={particlesRef} geometry={particleGeometry}>
        <pointsMaterial color="#F2F0E9" size={0.036} transparent opacity={0.55} depthWrite={false} sizeAttenuation />
      </points>
    </group>
  );
}

export default function VoiceOrbScene({ state, level, active, onReady }: Props) {
  return (
    <Canvas
      className="orb-canvas"
      camera={{ position: [0, 0.25, 4.4], fov: 38 }}
      dpr={[1, 1.5]}
      gl={{ antialias: true, alpha: true, powerPreference: 'low-power' }}
      frameloop={active ? 'always' : 'never'}
      aria-hidden
    >
      <AcousticWaveStage state={state} level={level} onReady={onReady} />
    </Canvas>
  );
}
