'use client';

import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { PALETTE, createFloorGridTexture } from '../../lib/three/industrialKit';
import {
  applyStudioEnvironment,
  createIndustrialRenderer,
  createPacedRenderLoop,
  disposeSceneGraph,
  probeWebGL,
} from '../../lib/three/webglGuard';

export interface RouteStopNode {
  orderId: string;
  retailerName: string;
  area: string;
  city: string;
  itemsCount: number;
  status: 'out_for_delivery' | 'delivered' | 'ready' | 'discrepancy';
  href: string;
}

const _mouse = new THREE.Vector2();
const _targetPos = new THREE.Vector3();

interface Props {
  stops: RouteStopNode[];
  onHoverStop: (stop: RouteStopNode | null) => void;
  onSelectStop: (stop: RouteStopNode) => void;
}

export default function DeliveryRouteScene({ stops, onHoverStop, onSelectStop }: Props) {
  const mountRef = useRef<HTMLDivElement>(null);
  const onHoverRef = useRef(onHoverStop);
  const onSelectRef = useRef(onSelectStop);

  useEffect(() => {
    onHoverRef.current = onHoverStop;
  }, [onHoverStop]);
  useEffect(() => {
    onSelectRef.current = onSelectStop;
  }, [onSelectStop]);

  const stopSignature = stops.map((s) => `${s.orderId}:${s.status}`).join('|');

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;
    const { supported, isSoftwareGl } = probeWebGL();
    if (!supported) return;

    const renderer = createIndustrialRenderer(container, isSoftwareGl, false);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(PALETTE.abyss);
    scene.fog = new THREE.FogExp2(PALETTE.abyss, 0.036);
    const envTex = applyStudioEnvironment(renderer, scene);

    const camera = new THREE.PerspectiveCamera(
      42,
      Math.max(container.clientWidth, 1) / Math.max(container.clientHeight, 1),
      0.1,
      70,
    );
    camera.position.set(0, 7.2, 10.4);
    camera.lookAt(0, 0.4, 0);

    // Lighting
    scene.add(new THREE.HemisphereLight(PALETTE.iceBlue, PALETTE.deepOcean, 0.85));
    const key = new THREE.DirectionalLight(0xeef9fb, 1.4);
    key.position.set(8, 12, 8);
    scene.add(key);

    const accent = new THREE.PointLight(PALETTE.electricTeal, 14, 24, 1.6);
    accent.position.set(0, 3.6, 0);
    scene.add(accent);

    // Topographic Deep Ocean ground plane
    const gridTex = createFloorGridTexture(renderer.capabilities.getMaxAnisotropy());
    gridTex.repeat.set(10, 10);
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(30, 30),
      new THREE.MeshStandardMaterial({ map: gridTex, metalness: 0.3, roughness: 0.55 }),
    );
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);

    // Subtle distance rings radiating from central godown hub
    const ringMat = new THREE.MeshBasicMaterial({ color: PALETTE.electricTeal, transparent: true, opacity: 0.22 });
    for (const r of [2.8, 5.2, 7.6]) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(r - 0.025, r + 0.025, 64), ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.02;
      scene.add(ring);
    }

    // Central Distribution Hub monument (multi-part composite)
    const hub = new THREE.Group();
    const hubBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.95, 1.12, 0.34, 6),
      new THREE.MeshStandardMaterial({ color: PALETTE.darkTeal, metalness: 0.72, roughness: 0.3 }),
    );
    hubBase.position.y = 0.17;
    hub.add(hubBase);

    const hubCore = new THREE.Mesh(
      new THREE.BoxGeometry(0.9, 1.05, 0.9),
      new THREE.MeshStandardMaterial({ color: PALETTE.deepOcean, metalness: 0.8, roughness: 0.28 }),
    );
    hubCore.position.y = 0.86;
    hub.add(hubCore);

    const hubBeacon = new THREE.Mesh(
      new THREE.CylinderGeometry(0.56, 0.56, 0.12, 6),
      new THREE.MeshStandardMaterial({
        color: PALETTE.electricTeal,
        emissive: PALETTE.electricTeal,
        emissiveIntensity: 1.6,
        roughness: 0.2,
      }),
    );
    hubBeacon.position.y = 1.44;
    hub.add(hubBeacon);
    scene.add(hub);

    // Build stop nodes & transit arcs
    const hitTargets: THREE.Object3D[] = [];
    const transitPods: { mesh: THREE.Mesh; curve: THREE.QuadraticBezierCurve3; offset: number; speed: number }[] = [];
    const stopHalos = new Map<string, THREE.Mesh>();

    const displayed = stops.slice(0, 8);
    const total = Math.max(displayed.length, 1);

    displayed.forEach((stop, idx) => {
      const angle = (idx / total) * Math.PI * 2 - Math.PI / 2 + 0.35;
      const radius = 3.8 + (idx % 3) * 1.45;
      const sx = Math.cos(angle) * radius;
      const sz = Math.sin(angle) * radius;

      const isTransit = stop.status === 'out_for_delivery';
      const isAlert = stop.status === 'discrepancy' || stop.status === 'ready';
      const nodeColor = isAlert ? PALETTE.terracottaGlow : isTransit ? PALETTE.electricTeal : PALETTE.iceBlue;

      const stopGroup = new THREE.Group();
      stopGroup.position.set(sx, 0, sz);

      const plinth = new THREE.Mesh(
        new THREE.CylinderGeometry(0.45, 0.55, 0.18, 16),
        new THREE.MeshStandardMaterial({ color: PALETTE.darkTeal, metalness: 0.65, roughness: 0.35 }),
      );
      plinth.position.y = 0.09;
      stopGroup.add(plinth);

      const pillarH = isTransit ? 0.95 : 0.65;
      const pillar = new THREE.Mesh(
        new THREE.BoxGeometry(0.44, pillarH, 0.44),
        new THREE.MeshStandardMaterial({
          color: PALETTE.deepOcean,
          emissive: nodeColor,
          emissiveIntensity: 0.35,
          metalness: 0.55,
          roughness: 0.32,
        }),
      );
      pillar.position.y = 0.18 + pillarH / 2;
      stopGroup.add(pillar);

      const cap = new THREE.Mesh(
        new THREE.BoxGeometry(0.48, 0.09, 0.48),
        new THREE.MeshStandardMaterial({
          color: nodeColor,
          emissive: nodeColor,
          emissiveIntensity: 1.4,
          roughness: 0.2,
        }),
      );
      cap.position.y = 0.18 + pillarH + 0.05;
      stopGroup.add(cap);

      const halo = new THREE.Mesh(
        new THREE.RingGeometry(0.62, 0.74, 28),
        new THREE.MeshBasicMaterial({ color: nodeColor, transparent: true, opacity: 0.25, side: THREE.DoubleSide }),
      );
      halo.rotation.x = -Math.PI / 2;
      halo.position.y = 0.03;
      stopGroup.add(halo);
      stopHalos.set(stop.orderId, halo);

      scene.add(stopGroup);

      // Click proxy
      const proxy = new THREE.Mesh(
        new THREE.CylinderGeometry(0.8, 0.8, 1.5, 12),
        new THREE.MeshBasicMaterial({ visible: false }),
      );
      proxy.position.set(sx, 0.75, sz);
      proxy.userData = { orderId: stop.orderId };
      scene.add(proxy);
      hitTargets.push(proxy);

      // Elevated curved route tube from Hub -> Stop
      const mid = new THREE.Vector3(sx * 0.5, 1.85 + (idx % 2) * 0.45, sz * 0.5);
      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(0, 1.2, 0),
        mid,
        new THREE.Vector3(sx, 0.25 + pillarH, sz),
      );
      const tubeGeo = new THREE.TubeGeometry(curve, 28, isTransit ? 0.042 : 0.024, 8, false);
      const tubeMat = new THREE.MeshStandardMaterial({
        color: nodeColor,
        emissive: nodeColor,
        emissiveIntensity: isTransit ? 1.0 : 0.35,
        transparent: true,
        opacity: isTransit ? 0.92 : 0.45,
      });
      scene.add(new THREE.Mesh(tubeGeo, tubeMat));

      // Moving transit vehicle pod for live out_for_delivery routes
      if (isTransit) {
        const pod = new THREE.Mesh(
          new THREE.SphereGeometry(0.14, 14, 14),
          new THREE.MeshStandardMaterial({
            color: PALETTE.iceBright,
            emissive: PALETTE.electricTeal,
            emissiveIntensity: 2.0,
          }),
        );
        scene.add(pod);
        transitPods.push({ mesh: pod, curve, offset: (idx * 0.27) % 1, speed: 0.22 });
      }
    });

    if (!isSoftwareGl) renderer.compile(scene, camera);

    const raycaster = new THREE.Raycaster();
    let hoveredId: string | null = null;
    let orbitYaw = 0;
    let targetYaw = 0;
    let dragging = false;
    let dragX = 0;
    let lastCheck = 0;

    const pickStop = (cx: number, cy: number): RouteStopNode | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      _mouse.set(((cx - rect.left) / rect.width) * 2 - 1, -((cy - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(_mouse, camera);
      const hits = raycaster.intersectObjects(hitTargets, false);
      if (!hits.length) return null;
      const oid = hits[0].object.userData?.orderId as string | undefined;
      return displayed.find((s) => s.orderId === oid) ?? null;
    };

    const onDown = (e: PointerEvent) => {
      dragging = true;
      dragX = e.clientX;
    };
    const onMove = (e: PointerEvent) => {
      if (dragging) {
        targetYaw += (e.clientX - dragX) * 0.0055;
        dragX = e.clientX;
        return;
      }
      const now = performance.now();
      if (now - lastCheck < 45) return;
      lastCheck = now;
      const hit = pickStop(e.clientX, e.clientY);
      const next = hit?.orderId ?? null;
      if (next !== hoveredId) {
        hoveredId = next;
        renderer.domElement.style.cursor = hit ? 'pointer' : 'grab';
        onHoverRef.current(hit);
      }
    };
    const onUp = () => {
      dragging = false;
    };
    const onClick = (e: MouseEvent) => {
      const hit = pickStop(e.clientX, e.clientY);
      if (hit) onSelectRef.current(hit);
    };

    renderer.domElement.style.cursor = 'grab';
    renderer.domElement.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', onUp);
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
        // Gentle automatic orbital drift when not dragging
        if (!dragging) targetYaw += dt * 0.06;
        orbitYaw = THREE.MathUtils.damp(orbitYaw, targetYaw, 4.5, dt);

        _targetPos.set(Math.sin(orbitYaw) * 10.6, 6.8, Math.cos(orbitYaw) * 10.6);
        camera.position.lerp(_targetPos, Math.min(1, dt * 6));
        camera.lookAt(0, 0.5, 0);

        // Animate active transit pods along delivery arcs
        for (const pod of transitPods) {
          const t = (elapsed * pod.speed + pod.offset) % 1;
          pod.curve.getPoint(t, pod.mesh.position);
        }

        // Hover halo boost
        stopHalos.forEach((halo, id) => {
          const mat = halo.material as THREE.MeshBasicMaterial;
          mat.opacity = THREE.MathUtils.damp(mat.opacity, id === hoveredId ? 0.85 : 0.25, 8, dt);
        });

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
      renderer.domElement.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      renderer.domElement.removeEventListener('click', onClick);
      disposeSceneGraph(scene, renderer, envTex);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stopSignature]);

  return <div ref={mountRef} className="stage-3d-canvas" aria-label="Interactive 3D delivery route topology" />;
}
