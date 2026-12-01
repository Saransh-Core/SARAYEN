'use client';

import { useEffect, useRef, type MutableRefObject } from 'react';
import * as THREE from 'three';
import {
  PALETTE,
  buildConveyorAssembly,
  buildIndustrialRackBay,
  buildOverheadGantryTruss,
  createIndustrialMaterials,
} from '../../lib/three/industrialKit';
import {
  applyStudioEnvironment,
  createIndustrialRenderer,
  createPacedRenderLoop,
  disposeSceneGraph,
  probeWebGL,
} from '../../lib/three/webglGuard';

export interface WarehouseStationInfo {
  id: string;
  label: string;
  detail: string;
}

const STATIONS: Record<string, WarehouseStationInfo> = {
  conveyor: {
    id: 'conveyor',
    label: 'Automated Conveyor Corridor',
    detail: 'Dual dispatch lines syncing packed orders straight to loading bays',
  },
  scanner: {
    id: 'scanner',
    label: 'Optical RFID Scan Gate',
    detail: 'Instant SKU & scheme verification before dispatch stock lock',
  },
  racks: {
    id: 'racks',
    label: 'Live Inventory Bays',
    detail: 'Real-time reorder thresholds monitored across every godown rack',
  },
  nexus: {
    id: 'nexus',
    label: 'Voice Telemetry Nexus',
    detail: 'Hindi, Hinglish & English commands processed with confirmation safety',
  },
};

// Four camera waypoints synchronized with the 4 landing page scroll chapters
const WAYPOINTS = [
  { pos: new THREE.Vector3(6.9, 3.6, 11.4), look: new THREE.Vector3(-0.6, 1.45, -1.6) },
  { pos: new THREE.Vector3(-3.8, 2.35, 5.2), look: new THREE.Vector3(0.9, 1.15, -3.4) },
  { pos: new THREE.Vector3(4.4, 4.65, 2.8), look: new THREE.Vector3(0.0, 3.25, -1.8) },
  { pos: new THREE.Vector3(0.0, 8.0, 13.6), look: new THREE.Vector3(0.0, 1.1, -2.8) },
];

// Reusable scratch vectors to ensure zero GC inside the render loop
const _targetPos = new THREE.Vector3();
const _targetLook = new THREE.Vector3();
const _currentLook = new THREE.Vector3(-0.6, 1.45, -1.6);
const _pointer = new THREE.Vector2();

interface Props {
  scrollProgressRef: MutableRefObject<number>;
  presetIndex: number | null;
  onStationSelect?: (station: WarehouseStationInfo) => void;
  onReady?: () => void;
}

export default function LandingWarehouseScene({ scrollProgressRef, presetIndex, onStationSelect, onReady }: Props) {
  const mountRef = useRef<HTMLDivElement>(null);
  const presetRef = useRef<number | null>(presetIndex);
  const onSelectRef = useRef(onStationSelect);
  const onReadyRef = useRef(onReady);

  useEffect(() => {
    presetRef.current = presetIndex;
  }, [presetIndex]);
  useEffect(() => {
    onSelectRef.current = onStationSelect;
  }, [onStationSelect]);
  useEffect(() => {
    onReadyRef.current = onReady;
  }, [onReady]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const { supported, isSoftwareGl } = probeWebGL();
    if (!supported) return;

    const renderer = createIndustrialRenderer(container, isSoftwareGl, false);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(PALETTE.abyss);
    scene.fog = new THREE.FogExp2(PALETTE.abyss, 0.032);

    const envTex = applyStudioEnvironment(renderer, scene);

    const camera = new THREE.PerspectiveCamera(
      44,
      Math.max(container.clientWidth, 1) / Math.max(container.clientHeight, 1),
      0.1,
      90,
    );
    camera.position.copy(WAYPOINTS[0].pos);
    _currentLook.copy(WAYPOINTS[0].look);
    camera.lookAt(_currentLook);

    const mats = createIndustrialMaterials(renderer, isSoftwareGl);

    // Balanced industrial lighting rig (<= 2 shadow casters, warm/cool contrast)
    const hemi = new THREE.HemisphereLight(PALETTE.iceBlue, PALETTE.deepOcean, 0.72);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xeef9fb, 1.65);
    keyLight.position.set(10, 15, 11);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 2;
      keyLight.shadow.camera.far = 42;
      keyLight.shadow.camera.left = -14;
      keyLight.shadow.camera.right = 14;
      keyLight.shadow.camera.top = 14;
      keyLight.shadow.camera.bottom = -14;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.025;
    }
    scene.add(keyLight);

    // Subtle warm terracotta architectural rim light for sculptural industrial contrast
    const rimLight = new THREE.DirectionalLight(0xe07b61, 0.7);
    rimLight.position.set(-11, 7, -10);
    scene.add(rimLight);

    // Focused Electric Teal corridor accent lights
    const corridorLightA = new THREE.PointLight(PALETTE.electricTeal, 18, 22, 1.7);
    corridorLightA.position.set(0, 4.4, 2.2);
    scene.add(corridorLightA);

    const corridorLightB = new THREE.PointLight(PALETTE.iceBlue, 14, 24, 1.7);
    corridorLightB.position.set(0, 4.6, -7.2);
    scene.add(corridorLightB);

    // 1. Sealed industrial epoxy floor
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(46, 56), mats.floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0, -4);
    floor.receiveShadow = true;
    scene.add(floor);

    // Safety floor guide strips flanking central conveyor aisle (offset +0.02 Y to prevent Z-fighting)
    for (const sx of [-3.6, 3.6]) {
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 34), mats.electricGlow);
      strip.rotation.x = -Math.PI / 2;
      strip.position.set(sx, 0.02, -3);
      scene.add(strip);
    }

    // 2. Architectural overhead gantry trusses down the warehouse nave
    const trussZPositions = [7, 1, -5, -11, -17];
    for (const z of trussZPositions) {
      const truss = buildOverheadGantryTruss(16.8, 7.6, mats);
      truss.position.set(0, 0, z);
      scene.add(truss);
    }

    // 3. Dual motorized conveyor systems oriented along Z axis (rotated PI/2)
    const interactiveMeshes: THREE.Object3D[] = [];

    const leftConveyor = buildConveyorAssembly(22, 1.35, mats, { withScanGate: true, scanGateX: 1.8 });
    leftConveyor.rotation.y = Math.PI / 2;
    leftConveyor.position.set(-1.35, 0, -2.5);
    leftConveyor.userData = { station: 'conveyor' };
    scene.add(leftConveyor);
    interactiveMeshes.push(leftConveyor);

    const rightConveyor = buildConveyorAssembly(22, 1.35, mats, { withScanGate: true, scanGateX: -2.2 });
    rightConveyor.rotation.y = -Math.PI / 2;
    rightConveyor.position.set(1.35, 0, -2.5);
    rightConveyor.userData = { station: 'scanner' };
    scene.add(rightConveyor);
    interactiveMeshes.push(rightConveyor);

    // 4. Moving packages on both conveyor belts
    interface BeltBox {
      mesh: THREE.Mesh;
      laneX: number;
      direction: 1 | -1;
      z: number;
      speed: number;
      baseScaleY: number;
    }
    const beltBoxes: BeltBox[] = [];
    const boxGeos = [
      new THREE.BoxGeometry(0.74, 0.52, 0.72),
      new THREE.BoxGeometry(0.86, 0.62, 0.68),
      new THREE.BoxGeometry(0.64, 0.46, 0.64),
    ];
    const boxMats = [mats.cartonTealMat, mats.cartonIceMat, mats.cartonAlertMat];

    for (let i = 0; i < 16; i++) {
      const lane = i % 2 === 0 ? -1 : 1;
      const geo = boxGeos[i % boxGeos.length];
      const mat = boxMats[i % boxMats.length];
      const box = new THREE.Mesh(geo, mat);
      const h = (geo.parameters as { height: number }).height;
      const z = -12.5 + (Math.floor(i / 2) / 8) * 20;
      box.position.set(lane * 1.35, 0.78 + h / 2, z);
      box.rotation.y = ((i * 19) % 7 - 3) * 0.03;
      box.castShadow = !isSoftwareGl;
      box.receiveShadow = true;
      box.userData = { station: lane === -1 ? 'conveyor' : 'scanner' };
      scene.add(box);
      beltBoxes.push({
        mesh: box,
        laneX: lane * 1.35,
        direction: lane === -1 ? 1 : -1,
        z,
        speed: 1.55 + (lane === 1 ? 0.25 : 0),
        baseScaleY: 1,
      });
    }

    // 5. Flanking industrial pallet racks along left and right warehouse bays
    const rackZList = [6.2, 2.4, -1.4, -5.2, -9.0, -12.8];
    rackZList.forEach((z, idx) => {
      for (const side of [-1, 1]) {
        const isAlert = (idx === 1 && side === 1) || (idx === 3 && side === -1);
        const fill = isAlert ? 0.28 : 0.65 + ((idx * 13 + (side > 0 ? 5 : 0)) % 35) / 100;
        const bay = buildIndustrialRackBay(3.2, 4.8, 1.55, fill, isAlert, mats, { station: 'racks' });
        bay.rotation.y = side === -1 ? Math.PI / 2 : -Math.PI / 2;
        bay.position.set(side * 6.2, 0, z);
        scene.add(bay);
        interactiveMeshes.push(bay);
      }
    });

    // 6. Central Suspended Voice AI Acoustic Telemetry Nexus
    const nexusGroup = new THREE.Group();
    nexusGroup.position.set(0, 3.45, -1.8);
    nexusGroup.userData = { station: 'nexus' };

    const nexusCore = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.62, 1),
      new THREE.MeshStandardMaterial({
        color: PALETTE.darkTeal,
        emissive: PALETTE.electricTeal,
        emissiveIntensity: 0.55,
        metalness: 0.85,
        roughness: 0.18,
      }),
    );
    nexusCore.userData = { station: 'nexus' };
    nexusGroup.add(nexusCore);

    const nexusCage = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.86, 1),
      new THREE.MeshBasicMaterial({ color: PALETTE.iceBlue, wireframe: true, transparent: true, opacity: 0.35 }),
    );
    nexusGroup.add(nexusCage);

    const ringOuter = new THREE.Mesh(
      new THREE.TorusGeometry(1.28, 0.025, 10, 80),
      mats.electricGlow,
    );
    ringOuter.rotation.x = Math.PI / 2.2;
    nexusGroup.add(ringOuter);

    const ringInner = new THREE.Mesh(
      new THREE.TorusGeometry(1.02, 0.018, 10, 64),
      mats.terracottaGlow,
    );
    ringInner.rotation.set(Math.PI / 3, Math.PI / 5, 0);
    nexusGroup.add(ringInner);

    scene.add(nexusGroup);
    interactiveMeshes.push(nexusGroup);

    // 7. Atmospheric floating telemetry particles (lightweight Points geometry)
    const particleCount = isSoftwareGl ? 90 : 180;
    const pPositions = new Float32Array(particleCount * 3);
    for (let i = 0; i < particleCount; i++) {
      pPositions[i * 3] = (Math.random() - 0.5) * 18;
      pPositions[i * 3 + 1] = 0.6 + Math.random() * 6.5;
      pPositions[i * 3 + 2] = -14 + Math.random() * 24;
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPositions, 3));
    const pMat = new THREE.PointsMaterial({
      color: PALETTE.iceBlue,
      size: 0.065,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    const particles = new THREE.Points(pGeo, pMat);
    scene.add(particles);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Pointer parallax & click raycasting
    let mouseX = 0;
    let mouseY = 0;
    const raycaster = new THREE.Raycaster();

    const onPointerMove = (e: PointerEvent) => {
      mouseX = (e.clientX / window.innerWidth) * 2 - 1;
      mouseY = -(e.clientY / window.innerHeight) * 2 + 1;
    };

    const onClick = (e: MouseEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) return;
      // Ignore clicks on DOM interactive controls above the canvas
      const target = e.target as HTMLElement | null;
      if (target && target.closest('a, button, input, select, [data-interactive-ui]')) return;
      _pointer.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(_pointer, camera);
      const hits = raycaster.intersectObjects(interactiveMeshes, true);
      if (hits.length > 0) {
        let obj: THREE.Object3D | null = hits[0].object;
        while (obj && !obj.userData?.station) obj = obj.parent;
        const key = obj?.userData?.station as string | undefined;
        if (key && STATIONS[key]) onSelectRef.current?.(STATIONS[key]);
      }
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('click', onClick);

    const onResize = () => {
      const w = Math.max(container.clientWidth, 1);
      const h = Math.max(container.clientHeight, 1);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(container);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      loop.pause();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    let firedReady = false;
    const loop = createPacedRenderLoop(
      renderer,
      (dt, elapsed) => {
        // Scroll conveyor belt texture continuously
        mats.beltTexture.offset.x = (elapsed * 0.55) % 1;

        // Advance cartons along both conveyor lanes
        for (const item of beltBoxes) {
          item.z += item.direction * item.speed * dt;
          if (item.direction === 1 && item.z > 8.2) item.z = -12.6;
          if (item.direction === -1 && item.z < -12.6) item.z = 8.2;
          item.mesh.position.z = item.z;
          // Subtle scan lift when crossing optical scan gate
          const distGate = Math.abs(item.z - (item.direction === 1 ? -4.3 : -0.3));
          const lift = distGate < 0.7 ? (1 - distGate / 0.7) * 0.04 : 0;
          item.mesh.scale.y = item.baseScaleY + lift;
        }

        // Animate central Voice AI Nexus
        nexusCore.rotation.y = elapsed * 0.45;
        nexusCore.rotation.x = Math.sin(elapsed * 0.6) * 0.2;
        nexusCage.rotation.y = -elapsed * 0.28;
        ringOuter.rotation.z = elapsed * 0.55;
        ringInner.rotation.y = -elapsed * 0.7;
        nexusGroup.position.y = 3.45 + Math.sin(elapsed * 1.1) * 0.14;

        // Gentle particle drift
        particles.rotation.y = elapsed * 0.025;

        // Compute damped camera target from scroll progress OR manual viewpoint preset
        const forcedPreset = presetRef.current;
        if (forcedPreset !== null && WAYPOINTS[forcedPreset]) {
          _targetPos.copy(WAYPOINTS[forcedPreset].pos);
          _targetLook.copy(WAYPOINTS[forcedPreset].look);
        } else {
          const p = Math.max(0, Math.min(1, scrollProgressRef.current));
          const scaled = p * (WAYPOINTS.length - 1);
          const idx = Math.min(WAYPOINTS.length - 2, Math.floor(scaled));
          const frac = scaled - idx;
          const smoothFrac = frac * frac * (3 - 2 * frac);
          _targetPos.lerpVectors(WAYPOINTS[idx].pos, WAYPOINTS[idx + 1].pos, smoothFrac);
          _targetLook.lerpVectors(WAYPOINTS[idx].look, WAYPOINTS[idx + 1].look, smoothFrac);
        }

        // Subtle pointer-reactive parallax offset
        _targetPos.x += mouseX * 0.65;
        _targetPos.y += mouseY * 0.35;

        const dampLambda = 4.2;
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _targetPos.x, dampLambda, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _targetPos.y, dampLambda, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _targetPos.z, dampLambda, dt);

        _currentLook.x = THREE.MathUtils.damp(_currentLook.x, _targetLook.x, dampLambda, dt);
        _currentLook.y = THREE.MathUtils.damp(_currentLook.y, _targetLook.y, dampLambda, dt);
        _currentLook.z = THREE.MathUtils.damp(_currentLook.z, _targetLook.z, dampLambda, dt);
        camera.lookAt(_currentLook);

        renderer.render(scene, camera);
        if (!firedReady) {
          firedReady = true;
          onReadyRef.current?.();
        }
      },
      isSoftwareGl,
    );

    const onVisibility = () => {
      if (document.hidden) loop.pause();
      else loop.start();
    };
    document.addEventListener('visibilitychange', onVisibility);
    loop.start();

    return () => {
      loop.stop();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('click', onClick);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      ro.disconnect();
      disposeSceneGraph(scene, renderer, envTex);
    };
  }, [scrollProgressRef]);

  return <div ref={mountRef} className="landing-canvas-mount" aria-hidden />;
}
