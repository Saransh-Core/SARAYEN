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
    label: 'Packing & Dispatch Belt',
    detail: 'Dual dispatch lines moving verified wholesale cartons to loading bays',
  },
  scanner: {
    id: 'scanner',
    label: 'Dispatch Check Arch',
    detail: 'Confirms SKU counts and trade schemes right before stock deducts',
  },
  racks: {
    id: 'racks',
    label: 'Godown Pallet Racks',
    detail: 'Live stock counts and low-stock reorder alerts across every bay',
  },
  desk: {
    id: 'desk',
    label: 'Godown Control Bridge',
    detail: 'Hindi, Hinglish, and English voice assistant paired with stock checks',
  },
};

const WAYPOINTS = [
  { pos: new THREE.Vector3(6.9, 3.6, 11.4), look: new THREE.Vector3(-0.6, 1.45, -1.6) },
  { pos: new THREE.Vector3(-3.8, 2.35, 5.2), look: new THREE.Vector3(0.9, 1.15, -3.4) },
  { pos: new THREE.Vector3(4.4, 4.4, 3.0), look: new THREE.Vector3(0.0, 2.6, -1.8) },
  { pos: new THREE.Vector3(0.0, 8.0, 13.6), look: new THREE.Vector3(0.0, 1.1, -2.8) },
];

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
    scene.background = new THREE.Color(PALETTE.warehouseShadow);
    scene.fog = new THREE.FogExp2(PALETTE.warehouseShadow, 0.026);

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

    // Natural warehouse daylight lighting rig (clerestory warm sunlight + soft cool bounce)
    const hemi = new THREE.HemisphereLight(0xf6f3ea, 0x3b413e, 1.15);
    scene.add(hemi);

    const sunKey = new THREE.DirectionalLight(0xfff1dc, 1.95);
    sunKey.position.set(11, 16, 10);
    if (!isSoftwareGl) {
      sunKey.castShadow = true;
      sunKey.shadow.mapSize.set(1024, 1024);
      sunKey.shadow.camera.near = 2;
      sunKey.shadow.camera.far = 44;
      sunKey.shadow.camera.left = -14;
      sunKey.shadow.camera.right = 14;
      sunKey.shadow.camera.top = 14;
      sunKey.shadow.camera.bottom = -14;
      sunKey.shadow.bias = -0.0005;
      sunKey.shadow.normalBias = 0.025;
    }
    scene.add(sunKey);

    const coolFill = new THREE.DirectionalLight(0xd9e4df, 0.72);
    coolFill.position.set(-10, 8, -9);
    scene.add(coolFill);

    const bayLampA = new THREE.PointLight(0xfff2dc, 16, 26, 1.5);
    bayLampA.position.set(0, 5.4, 2.5);
    scene.add(bayLampA);

    const bayLampB = new THREE.PointLight(0xfff2dc, 14, 26, 1.5);
    bayLampB.position.set(0, 5.4, -7.5);
    scene.add(bayLampB);

    // 1. Polished concrete warehouse floor
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(46, 56), mats.floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0, -4);
    floor.receiveShadow = true;
    scene.add(floor);

    // Safety Orange forklift & walkway boundary stripes
    for (const sx of [-3.6, 3.6]) {
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 34), mats.safetyOrangeMat);
      strip.rotation.x = -Math.PI / 2;
      strip.position.set(sx, 0.02, -3);
      scene.add(strip);
    }

    // 2. Overhead warehouse roof trusses & daylight bay fixtures
    const trussZPositions = [7, 1, -5, -11, -17];
    for (const z of trussZPositions) {
      const truss = buildOverheadGantryTruss(16.8, 7.6, mats);
      truss.position.set(0, 0, z);
      scene.add(truss);
    }

    // 3. Dual dispatch conveyor belts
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

    // 4. Moving brown corrugated FMCG cartons on both conveyor lines
    interface BeltBox {
      mesh: THREE.Mesh;
      direction: 1 | -1;
      z: number;
      speed: number;
    }
    const beltBoxes: BeltBox[] = [];
    const boxGeos = [
      new THREE.BoxGeometry(0.76, 0.52, 0.72),
      new THREE.BoxGeometry(0.86, 0.6, 0.68),
      new THREE.BoxGeometry(0.66, 0.48, 0.64),
    ];
    const boxMats = [mats.cartonKraftMat, mats.cartonStaplesMat, mats.cartonAlertMat];

    for (let i = 0; i < 16; i++) {
      const lane = i % 2 === 0 ? -1 : 1;
      const geo = boxGeos[i % boxGeos.length];
      const mat = boxMats[i % boxMats.length];
      const box = new THREE.Mesh(geo, mat);
      const h = (geo.parameters as { height: number }).height;
      const z = -12.5 + (Math.floor(i / 2) / 8) * 20;
      box.position.set(lane * 1.35, 0.78 + h / 2, z);
      box.rotation.y = ((i * 19) % 7 - 3) * 0.025;
      box.castShadow = !isSoftwareGl;
      box.receiveShadow = true;
      box.userData = { station: lane === -1 ? 'conveyor' : 'scanner' };
      scene.add(box);
      beltBoxes.push({
        mesh: box,
        direction: lane === -1 ? 1 : -1,
        z,
        speed: 1.35 + (lane === 1 ? 0.2 : 0),
      });
    }

    // 5. Flanking industrial pallet racks with wooden pallets & brown FMCG cartons
    const rackZList = [6.2, 2.4, -1.4, -5.2, -9.0, -12.8];
    rackZList.forEach((z, idx) => {
      for (const side of [-1, 1]) {
        const isAlert = (idx === 1 && side === 1) || (idx === 3 && side === -1);
        const fill = isAlert ? 0.3 : 0.68 + ((idx * 13 + (side > 0 ? 5 : 0)) % 32) / 100;
        const bay = buildIndustrialRackBay(3.2, 4.8, 1.55, fill, isAlert, mats, { station: 'racks' });
        bay.rotation.y = side === -1 ? Math.PI / 2 : -Math.PI / 2;
        bay.position.set(side * 6.2, 0, z);
        scene.add(bay);
        interactiveMeshes.push(bay);
      }
    });

    // 6. Realistic Overhead Industrial Dispatch Bridge Signboard (replaces sci-fi hologram)
    const bridgeGroup = new THREE.Group();
    bridgeGroup.position.set(0, 3.85, -1.8);
    bridgeGroup.userData = { station: 'desk' };

    const signBox = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.78, 0.26), mats.steelGreen);
    signBox.castShadow = true;
    signBox.userData = { station: 'desk' };
    bridgeGroup.add(signBox);

    const signTrim = new THREE.Mesh(new THREE.BoxGeometry(3.92, 0.08, 0.3), mats.beamOrange);
    signTrim.position.y = -0.39;
    bridgeGroup.add(signTrim);

    // Steel suspension rods connecting sign cleanly up to roof truss
    for (const rx of [-1.45, 1.45]) {
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 2.8, 8), mats.brushedMetal);
      rod.position.set(rx, 1.75, 0);
      bridgeGroup.add(rod);
    }

    scene.add(bridgeGroup);
    interactiveMeshes.push(bridgeGroup);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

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
        mats.beltTexture.offset.x = (elapsed * 0.48) % 1;

        for (const item of beltBoxes) {
          item.z += item.direction * item.speed * dt;
          if (item.direction === 1 && item.z > 8.2) item.z = -12.6;
          if (item.direction === -1 && item.z < -12.6) item.z = 8.2;
          item.mesh.position.z = item.z;
        }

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

        _targetPos.x += mouseX * 0.55;
        _targetPos.y += mouseY * 0.28;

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
