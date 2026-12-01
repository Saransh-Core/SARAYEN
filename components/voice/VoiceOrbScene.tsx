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
    float n = sin(p.x * 2.8 + t * 1.25) * sin(p.y * 3.1 + t * 1.45) * sin(p.z * 2.5 + t * 0.95);
    float n2 = sin(p.x * 5.6 - t * 1.9 + p.y * 3.4) * 0.45;
    float d = (n + n2 * 0.5) * uAmp;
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
    float fres = pow(1.0 - max(dot(vNormal, vView), 0.0), 2.2);
    float key = max(dot(vNormal, normalize(vec3(-0.4, 0.7, 0.65))), 0.0);
    vec3 body = uCore * (0.85 + key * 1.85) + vec3(0.01, 0.09, 0.11) * key;
    vec3 col = mix(body, uRim, clamp(fres * uGlow + vDisp * 1.5, 0.0, 1.0));
    float band = sin(vNormal.y * 10.0 + uTime * 2.8) * 0.5 + 0.5;
    col += uRim * band * uBands * 0.28;
    gl_FragColor = vec4(col, 0.95);
  }
`;

/* Exact SUTR Brand Palette in Three.js Color space */
const COLORS = {
  core: new THREE.Color('#024950'),        // Dark Teal core
  rimIdle: new THREE.Color('#0FA4AF'),     // Electric Teal rim
  rimListen: new THREE.Color('#AFDDE5'),   // Ice Blue active resonance
  rimSpeak: new THREE.Color('#0FA4AF'),    // Electric Teal speech wave
  rimError: new THREE.Color('#964734'),    // Burnt Terracotta alert
  rimSuccess: new THREE.Color('#AFDDE5'),  // Ice Blue confirmation
};

interface Props {
  state: OrbState;
  level: MutableRefObject<number>;
  active: boolean;
  onReady: () => void;
}

const PARTICLE_COUNT = 200;

function AcousticWaveStage({ state: phase, level, onReady }: Omit<Props, 'active'>) {
  const state = orbLook(phase);
  const coreMesh = useRef<THREE.Mesh>(null);
  const cageMesh = useRef<THREE.Mesh>(null);
  const waveRingA = useRef<THREE.Mesh>(null);
  const waveRingB = useRef<THREE.Mesh>(null);
  const waveRingC = useRef<THREE.Mesh>(null);
  const particlesRef = useRef<THREE.Points>(null);
  const smooth = useRef(0);
  const readyFired = useRef(false);

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uAmp: { value: 0.07 },
      uGlow: { value: 1.0 },
      uBands: { value: 0 },
      uCore: { value: COLORS.core.clone() },
      uRim: { value: COLORS.rimIdle.clone() },
    }),
    [],
  );

  // Pre-build deterministic acoustic particle field arranged in a wide resonant ring
  const particleGeometry = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    const positions = new Float32Array(PARTICLE_COUNT * 3);
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const theta = (i / PARTICLE_COUNT) * Math.PI * 2 * 5;
      const phi = ((i * 37) % 100) / 100 * Math.PI * 2;
      const r = 1.45 + (((i * 19) % 100) / 100) * 1.15;
      positions[i * 3] = Math.cos(theta) * r;
      positions[i * 3 + 1] = Math.sin(phi) * 0.52 * (r - 0.9);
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
    const targetLevel = state === 'listening' ? level.current : state === 'speaking' ? 0.25 + 0.2 * Math.abs(Math.sin(t * 6.5)) : 0;
    smooth.current += (targetLevel - smooth.current) * Math.min(1, dt * 12);
    const breathe = 0.5 + 0.5 * Math.sin(t * (state === 'idle' ? 0.9 : 1.7));

    let amp = 0.05 + breathe * 0.02;
    let glow = 0.85;
    let bands = 0;
    let spin = 0.14;

    if (state === 'listening') {
      amp = 0.1 + smooth.current * 0.44 + breathe * 0.03;
      glow = 1.3 + smooth.current * 0.9;
      spin = 0.24 + smooth.current * 0.65;
    } else if (state === 'processing') {
      amp = 0.12 + Math.sin(t * 3.4) * 0.025;
      glow = 1.45;
      bands = 1;
      spin = 1.45;
    } else if (state === 'speaking') {
      amp = 0.09 + (0.5 + 0.5 * Math.sin(t * 7.2)) * 0.08;
      glow = 1.35;
      bands = 0.45;
      spin = 0.32;
    } else if (state === 'waiting') {
      amp = 0.07 + breathe * 0.04;
      glow = 1.15 + breathe * 0.25;
      spin = 0.08;
    } else if (state === 'success') {
      amp = 0.06;
      glow = 1.8;
      spin = 0.22;
    } else if (state === 'error') {
      amp = 0.045 + Math.max(0, Math.sin(t * 14)) * 0.03;
      glow = 1.15;
      spin = 0.06;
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
    if (cageMesh.current) {
      cageMesh.current.rotation.y -= dt * spin * 0.55;
      cageMesh.current.rotation.x += dt * 0.06;
      cageMesh.current.scale.setScalar(1.18 + smooth.current * 0.14);
    }

    // Concentric 3D sound-wave rings expanding with real audio amplitude
    const rings = [waveRingA.current, waveRingB.current, waveRingC.current];
    rings.forEach((ring, idx) => {
      if (!ring) return;
      const base = 1.32 + idx * 0.28;
      const pulse = Math.sin(t * (state === 'listening' || state === 'speaking' ? 3.2 : 1.1) - idx * 1.1) * 0.06;
      ring.scale.setScalar(base + smooth.current * (0.32 + idx * 0.14) + pulse);
      ring.rotation.z += dt * (idx % 2 === 0 ? 0.22 : -0.18) * (state === 'processing' ? 3.0 : 1.0);
      const mat = ring.material as THREE.MeshBasicMaterial;
      mat.opacity = state === 'idle' ? 0.22 - idx * 0.04 : 0.55 - idx * 0.1;
      mat.color.lerp(state === 'error' ? COLORS.rimError : idx === 1 ? COLORS.rimListen : COLORS.rimIdle, Math.min(1, dt * 4));
    });

    // Orbiting audio-reactive particles
    if (particlesRef.current) {
      particlesRef.current.rotation.y += dt * (0.14 + smooth.current * 0.55 + (state === 'processing' ? 0.65 : 0));
      particlesRef.current.rotation.x = Math.sin(t * 0.45) * 0.16;
      const pScale = 1 + smooth.current * 0.24;
      particlesRef.current.scale.setScalar(pScale);
      const pMat = particlesRef.current.material as THREE.PointsMaterial;
      pMat.color.lerp(state === 'error' ? COLORS.rimError : COLORS.rimListen, Math.min(1, dt * 4));
    }
  });

  return (
    <group>
      {/* Sculpted Acoustic Shader Core */}
      <mesh ref={coreMesh}>
        <icosahedronGeometry args={[0.92, 36]} />
        <shaderMaterial vertexShader={VERT} fragmentShader={FRAG} uniforms={uniforms} transparent />
      </mesh>

      {/* Precision Geometric Wireframe Shell */}
      <mesh ref={cageMesh}>
        <icosahedronGeometry args={[0.96, 1]} />
        <meshBasicMaterial color="#AFDDE5" wireframe transparent opacity={0.18} />
      </mesh>

      {/* 3D Concentric Sound-Wave Rings */}
      <mesh ref={waveRingA} rotation={[Math.PI / 2.35, 0.18, 0]}>
        <torusGeometry args={[1, 0.009, 8, 120]} />
        <meshBasicMaterial color="#0FA4AF" transparent opacity={0.35} />
      </mesh>
      <mesh ref={waveRingB} rotation={[Math.PI / 2.6, -0.25, 0]}>
        <torusGeometry args={[1, 0.007, 8, 120]} />
        <meshBasicMaterial color="#AFDDE5" transparent opacity={0.25} />
      </mesh>
      <mesh ref={waveRingC} rotation={[Math.PI / 2.1, 0.08, 0]}>
        <torusGeometry args={[1, 0.005, 8, 120]} />
        <meshBasicMaterial color="#0FA4AF" transparent opacity={0.18} />
      </mesh>

      {/* Orbiting Audio-Reactive Particle Field */}
      <points ref={particlesRef} geometry={particleGeometry}>
        <pointsMaterial color="#AFDDE5" size={0.04} transparent opacity={0.7} depthWrite={false} sizeAttenuation />
      </points>
    </group>
  );
}

export default function VoiceOrbScene({ state, level, active, onReady }: Props) {
  return (
    <Canvas
      className="orb-canvas"
      camera={{ position: [0, 0.3, 4.5], fov: 38 }}
      dpr={[1, 1.5]}
      gl={{ antialias: true, alpha: true, powerPreference: 'low-power' }}
      frameloop={active ? 'always' : 'never'}
      aria-hidden
    >
      <AcousticWaveStage state={state} level={level} onReady={onReady} />
    </Canvas>
  );
}
