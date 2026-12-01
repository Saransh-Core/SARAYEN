'use client';

import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import type { Product } from '../../lib/domain/types';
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

export type TwinViewPreset = 'overview' | 'aisle' | 'dispatch';

const PRESETS: Record<TwinViewPreset, { pos: [number, number, number]; look: [number, number, number] }> = {
  overview: { pos: [9.4, 7.2, 10.6], look: [0, 1.3, 0] },
  aisle: { pos: [-7.2, 4.4, 6.2], look: [0.5, 1.5, -0.5] },
  dispatch: { pos: [0.4, 3.2, 9.6], look: [0, 1.0, -2.5] },
};

const _targetPos = new THREE.Vector3();
const _targetLook = new THREE.Vector3();
const _curLook = new THREE.Vector3(0, 1.3, 0);
const _mouse = new THREE.Vector2();

interface Props {
  products: Product[];
  activeOrdersCount: number;
  viewPreset: TwinViewPreset;
  selectedProductId: string | null;
  onHoverProduct: (product: Product | null) => void;
  onSelectProduct: (product: Product) => void;
}

export default function WarehouseStockScene({
  products,
  activeOrdersCount,
  viewPreset,
  selectedProductId,
  onHoverProduct,
  onSelectProduct,
}: Props) {
  const mountRef = useRef<HTMLDivElement>(null);
  const presetRef = useRef<TwinViewPreset>(viewPreset);
  const onHoverRef = useRef(onHoverProduct);
  const onSelectRef = useRef(onSelectProduct);
  const selectedRef = useRef(selectedProductId);

  useEffect(() => {
    presetRef.current = viewPreset;
  }, [viewPreset]);
  useEffect(() => {
    onHoverRef.current = onHoverProduct;
  }, [onHoverProduct]);
  useEffect(() => {
    onSelectRef.current = onSelectProduct;
  }, [onSelectProduct]);
  useEffect(() => {
    selectedRef.current = selectedProductId;
  }, [selectedProductId]);

  // Serialize product stock/reorder signature so 3D racks rebuild only when stock actually changes
  const stockSignature = products.map((p) => `${p.id}:${p.stock}:${p.reorderLevel}`).join('|');

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;
    const { supported, isSoftwareGl } = probeWebGL();
    if (!supported) return;

    const renderer = createIndustrialRenderer(container, isSoftwareGl, false);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(PALETTE.abyss);
    scene.fog = new THREE.FogExp2(PALETTE.abyss, 0.028);
    const envTex = applyStudioEnvironment(renderer, scene);

    const camera = new THREE.PerspectiveCamera(
      42,
      Math.max(container.clientWidth, 1) / Math.max(container.clientHeight, 1),
      0.1,
      80,
    );
    const initP = PRESETS[presetRef.current];
    camera.position.set(...initP.pos);
    _curLook.set(...initP.look);
    camera.lookAt(_curLook);

    const mats = createIndustrialMaterials(renderer, isSoftwareGl);

    // Industrial 3-point lighting rig
    scene.add(new THREE.HemisphereLight(PALETTE.iceBlue, PALETTE.deepOcean, 0.8));

    const key = new THREE.DirectionalLight(0xf0fafc, 1.55);
    key.position.set(11, 14, 9);
    if (!isSoftwareGl) {
      key.castShadow = true;
      key.shadow.mapSize.set(1024, 1024);
      key.shadow.camera.left = -12;
      key.shadow.camera.right = 12;
      key.shadow.camera.top = 12;
      key.shadow.camera.bottom = -12;
      key.shadow.bias = -0.0005;
      key.shadow.normalBias = 0.02;
    }
    scene.add(key);

    const rim = new THREE.DirectionalLight(0xd9735b, 0.55);
    rim.position.set(-10, 6, -9);
    scene.add(rim);

    const centerGlow = new THREE.PointLight(PALETTE.electricTeal, 15, 22, 1.7);
    centerGlow.position.set(0, 4.2, 0);
    scene.add(centerGlow);

    // Sealed floor
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(34, 34), mats.floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    // Overhead structural steel trusses
    for (const z of [4.2, -4.2]) {
      const truss = buildOverheadGantryTruss(13.6, 5.8, mats);
      truss.position.set(0, 0, z);
      scene.add(truss);
    }

    // Central dispatch conveyor carrying live active order volume
    const conveyor = buildConveyorAssembly(13.5, 1.25, mats, { withScanGate: true, scanGateX: 0 });
    conveyor.rotation.y = Math.PI / 2;
    conveyor.position.set(0, 0, 0);
    scene.add(conveyor);

    const cartonCount = Math.max(2, Math.min(10, activeOrdersCount + 2));
    const movingCartons: { mesh: THREE.Mesh; z: number }[] = [];
    const cartonGeo = new THREE.BoxGeometry(0.68, 0.48, 0.64);
    for (let i = 0; i < cartonCount; i++) {
      const mat = i % 3 === 0 ? mats.cartonIceMat : mats.cartonTealMat;
      const mesh = new THREE.Mesh(cartonGeo, mat);
      const z = -6.0 + (i / cartonCount) * 12.0;
      mesh.position.set(0, 0.78 + 0.24, z);
      mesh.castShadow = !isSoftwareGl;
      scene.add(mesh);
      movingCartons.push({ mesh, z });
    }

    // Build 1:1 procedural storage rack bays for real products in state
    const bayHitTargets: THREE.Object3D[] = [];
    const bayHighlights = new Map<string, THREE.Mesh>();
    const displayed = products.slice(0, 10);
    const perSide = Math.ceil(displayed.length / 2);

    displayed.forEach((product, i) => {
      const side = i < perSide ? -1 : 1;
      const slot = i < perSide ? i : i - perSide;
      const zOffset = (slot - (perSide - 1) / 2) * 2.85;
      const fillRatio = product.stock <= 0 ? 0 : Math.min(1, product.stock / Math.max(product.reorderLevel * 3, 15));
      const isLow = product.stock < product.reorderLevel;

      const bay = buildIndustrialRackBay(2.35, 3.65, 1.45, fillRatio, isLow, mats, { productId: product.id });
      bay.rotation.y = side === -1 ? Math.PI / 2 : -Math.PI / 2;
      bay.position.set(side * 4.5, 0, zOffset);
      scene.add(bay);

      // Subtle floor selection pad beneath each bay (offset +0.025 Y to prevent Z-fighting)
      const padMat = new THREE.MeshBasicMaterial({
        color: isLow ? PALETTE.terracottaGlow : PALETTE.electricTeal,
        transparent: true,
        opacity: 0.14,
      });
      const pad = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 2.55), padMat);
      pad.rotation.x = -Math.PI / 2;
      pad.position.set(side * 4.5, 0.025, zOffset);
      scene.add(pad);
      bayHighlights.set(product.id, pad);

      // Simplified invisible click proxy box for fast, accurate raycasting
      const proxy = new THREE.Mesh(
        new THREE.BoxGeometry(1.75, 3.7, 2.45),
        new THREE.MeshBasicMaterial({ visible: false }),
      );
      proxy.position.set(side * 4.5, 1.85, zOffset);
      proxy.userData = { productId: product.id };
      scene.add(proxy);
      bayHitTargets.push(proxy);
    });

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Interactive orbit yaw drag + throttled hover/click raycasting
    const raycaster = new THREE.Raycaster();
    let hoveredId: string | null = null;
    let dragging = false;
    let dragStartX = 0;
    let orbitYaw = 0;
    let targetYaw = 0;
    let lastRaycast = 0;

    const pickProduct = (clientX: number, clientY: number): Product | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      _mouse.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(_mouse, camera);
      const hits = raycaster.intersectObjects(bayHitTargets, false);
      if (!hits.length) return null;
      const pid = hits[0].object.userData?.productId as string | undefined;
      return displayed.find((p) => p.id === pid) ?? null;
    };

    const onPointerDown = (e: PointerEvent) => {
      dragging = true;
      dragStartX = e.clientX;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (dragging) {
        const dx = e.clientX - dragStartX;
        dragStartX = e.clientX;
        targetYaw = Math.max(-0.85, Math.min(0.85, targetYaw + dx * 0.005));
        return;
      }
      const now = performance.now();
      if (now - lastRaycast < 45) return;
      lastRaycast = now;
      const hit = pickProduct(e.clientX, e.clientY);
      const nextId = hit?.id ?? null;
      if (nextId !== hoveredId) {
        hoveredId = nextId;
        renderer.domElement.style.cursor = hit ? 'pointer' : 'grab';
        onHoverRef.current(hit);
      }
    };

    const onPointerUp = () => {
      dragging = false;
    };

    const onClick = (e: MouseEvent) => {
      const hit = pickProduct(e.clientX, e.clientY);
      if (hit) onSelectRef.current(hit);
    };

    renderer.domElement.style.cursor = 'grab';
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('click', onClick);

    const ro = new ResizeObserver(() => {
      const w = Math.max(container.clientWidth, 1);
      const h = Math.max(container.clientHeight, 1);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    });
    ro.observe(container);

    let inView = true;
    const io = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      if (inView && !document.hidden) loop.start();
      else loop.pause();
    }, { threshold: 0.05 });
    io.observe(container);

    const loop = createPacedRenderLoop(
      renderer,
      (dt, elapsed) => {
        // Move conveyor & dispatch cartons
        const speed = activeOrdersCount > 0 ? 1.15 : 0.35;
        mats.beltTexture.offset.x = (elapsed * 0.42 * speed) % 1;
        for (const item of movingCartons) {
          item.z += speed * dt;
          if (item.z > 6.2) item.z = -6.2;
          item.mesh.position.z = item.z;
        }

        // Highlight hovered or selected rack floor pads
        bayHighlights.forEach((pad, id) => {
          const mat = pad.material as THREE.MeshBasicMaterial;
          const active = id === hoveredId || id === selectedRef.current;
          mat.opacity = THREE.MathUtils.damp(mat.opacity, active ? 0.58 : 0.14, 8, dt);
        });

        // Smooth camera damping with gentle orbit yaw
        orbitYaw = THREE.MathUtils.damp(orbitYaw, targetYaw, 5, dt);
        const preset = PRESETS[presetRef.current];
        const baseX = preset.pos[0];
        const baseZ = preset.pos[2];
        const cos = Math.cos(orbitYaw);
        const sin = Math.sin(orbitYaw);
        _targetPos.set(baseX * cos - baseZ * sin, preset.pos[1], baseX * sin + baseZ * cos);
        _targetLook.set(...preset.look);

        camera.position.x = THREE.MathUtils.damp(camera.position.x, _targetPos.x, 4.5, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _targetPos.y, 4.5, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _targetPos.z, 4.5, dt);

        _curLook.x = THREE.MathUtils.damp(_curLook.x, _targetLook.x, 4.5, dt);
        _curLook.y = THREE.MathUtils.damp(_curLook.y, _targetLook.y, 4.5, dt);
        _curLook.z = THREE.MathUtils.damp(_curLook.z, _targetLook.z, 4.5, dt);
        camera.lookAt(_curLook);

        renderer.render(scene, camera);
      },
      isSoftwareGl,
    );

    const onVis = () => {
      if (document.hidden || !inView) loop.pause();
      else loop.start();
    };
    document.addEventListener('visibilitychange', onVis);
    loop.start();

    return () => {
      loop.stop();
      io.disconnect();
      ro.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('click', onClick);
      disposeSceneGraph(scene, renderer, envTex);
    };
    // Rebuild 3D bays when real inventory counts or active orders change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stockSignature, activeOrdersCount]);

  return <div ref={mountRef} className="stage-3d-canvas" aria-label="Interactive 3D warehouse stock visualization" />;
}
