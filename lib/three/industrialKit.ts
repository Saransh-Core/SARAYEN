import * as THREE from 'three';

/** Exact SUTR Industrial Brand Palette in 3D sRGB hex */
export const PALETTE = {
  abyss: 0x001b1e,
  deepOcean: 0x003135,
  darkTeal: 0x024950,
  steelTeal: 0x065c64,
  electricTeal: 0x0fa4af,
  iceBlue: 0xafdde5,
  iceBright: 0xe6f6f9,
  terracotta: 0x964734,
  terracottaGlow: 0xc25e46,
} as const;

export interface IndustrialMaterialKit {
  steelDark: THREE.MeshStandardMaterial;
  steelTeal: THREE.MeshStandardMaterial;
  brushedMetal: THREE.MeshStandardMaterial;
  electricGlow: THREE.MeshStandardMaterial;
  iceGlow: THREE.MeshStandardMaterial;
  terracottaGlow: THREE.MeshStandardMaterial;
  terracottaMatte: THREE.MeshStandardMaterial;
  beltMat: THREE.MeshStandardMaterial;
  cartonTealMat: THREE.MeshStandardMaterial;
  cartonAlertMat: THREE.MeshStandardMaterial;
  cartonIceMat: THREE.MeshStandardMaterial;
  floorMat: THREE.MeshStandardMaterial;
  glassScanMat: THREE.MeshPhysicalMaterial;
  beltTexture: THREE.CanvasTexture;
}

/** Procedural industrial epoxy warehouse floor with crisp bay markings & micro-grain */
export function createFloorGridTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#00272b';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle concrete/epoxy tonal grain
  for (let i = 0; i < 1800; i++) {
    const x = (i * 73) % 512;
    const y = (i * 139) % 512;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(175, 221, 229, 0.025)' : 'rgba(0, 20, 22, 0.14)';
    ctx.fillRect(x, y, 3, 3);
  }

  // Secondary structural sub-grid
  ctx.strokeStyle = 'rgba(15, 164, 175, 0.14)';
  ctx.lineWidth = 1;
  for (let p = 64; p < 512; p += 64) {
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(512, p);
    ctx.stroke();
  }

  // Primary warehouse bay grid seams
  ctx.strokeStyle = 'rgba(175, 221, 229, 0.24)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, 510, 510);

  // Subtle corner crosshairs
  ctx.strokeStyle = 'rgba(15, 164, 175, 0.45)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 14);
  ctx.lineTo(14, 14);
  ctx.lineTo(14, 0);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(14, 18);
  tex.anisotropy = Math.min(8, maxAnisotropy);
  return tex;
}

/** Procedural ribbed industrial conveyor belt with subtle directional chevron markers */
export function createConveyorBeltTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#012428';
  ctx.fillRect(0, 0, 256, 256);

  // Slat ribs
  for (let x = 0; x < 256; x += 16) {
    ctx.fillStyle = x % 32 === 0 ? '#033c42' : '#022f34';
    ctx.fillRect(x, 0, 11, 256);
    ctx.fillStyle = 'rgba(0, 15, 18, 0.65)';
    ctx.fillRect(x + 11, 0, 5, 256);
  }

  // Edge guide stripes
  ctx.fillStyle = '#0FA4AF';
  ctx.fillRect(0, 10, 256, 5);
  ctx.fillRect(0, 241, 256, 5);

  // Subtle directional chevron in center
  ctx.strokeStyle = 'rgba(175, 221, 229, 0.35)';
  ctx.lineWidth = 4;
  for (let x = 32; x < 256; x += 128) {
    ctx.beginPath();
    ctx.moveTo(x - 16, 104);
    ctx.lineTo(x + 8, 128);
    ctx.lineTo(x - 16, 152);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 1);
  tex.anisotropy = Math.min(8, maxAnisotropy);
  return tex;
}

/** Procedural FMCG shipping carton texture with barcode strip & SUTR industrial seal */
export function createCartonTexture(variant: 'teal' | 'terracotta' | 'ice', maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  const base = variant === 'terracotta' ? '#6d3527' : variant === 'ice' ? '#2c656c' : '#0b4b52';
  const band = variant === 'terracotta' ? '#964734' : variant === 'ice' ? '#AFDDE5' : '#0FA4AF';

  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 256, 256);

  // Panel edge bevel lines
  ctx.strokeStyle = 'rgba(0, 20, 22, 0.55)';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 248, 248);

  // Center packing tape seam
  ctx.fillStyle = 'rgba(0, 49, 53, 0.65)';
  ctx.fillRect(0, 114, 256, 28);

  // Identification color band
  ctx.fillStyle = band;
  ctx.fillRect(18, 24, 220, 16);

  // Crisp shipping label & procedural barcode
  ctx.fillStyle = '#E6F6F9';
  ctx.fillRect(24, 156, 116, 72);
  ctx.fillStyle = '#003135';
  for (let x = 32; x < 130; x += 6) {
    const w = (x * 7) % 4 === 0 ? 4 : 2;
    ctx.fillRect(x, 186, w, 32);
  }
  ctx.fillRect(32, 166, 62, 6);
  ctx.fillStyle = '#0FA4AF';
  ctx.fillRect(102, 166, 28, 6);

  // Corner crate structural marks
  ctx.strokeStyle = 'rgba(175, 221, 229, 0.35)';
  ctx.lineWidth = 3;
  ctx.strokeRect(168, 166, 56, 56);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  return tex;
}

export function createIndustrialMaterials(renderer: THREE.WebGLRenderer, isSoftwareGl: boolean): IndustrialMaterialKit {
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const floorTex = createFloorGridTexture(maxAniso);
  const beltTexture = createConveyorBeltTexture(maxAniso);
  const cartonTealTex = createCartonTexture('teal', maxAniso);
  const cartonAlertTex = createCartonTexture('terracotta', maxAniso);
  const cartonIceTex = createCartonTexture('ice', maxAniso);

  return {
    steelDark: new THREE.MeshStandardMaterial({ color: PALETTE.deepOcean, metalness: 0.78, roughness: 0.36 }),
    steelTeal: new THREE.MeshStandardMaterial({ color: PALETTE.darkTeal, metalness: 0.68, roughness: 0.32 }),
    brushedMetal: new THREE.MeshStandardMaterial({ color: 0x3b6f75, metalness: 0.85, roughness: 0.24 }),
    electricGlow: new THREE.MeshStandardMaterial({
      color: PALETTE.electricTeal,
      emissive: PALETTE.electricTeal,
      emissiveIntensity: 1.5,
      roughness: 0.2,
      metalness: 0.1,
    }),
    iceGlow: new THREE.MeshStandardMaterial({
      color: PALETTE.iceBlue,
      emissive: PALETTE.iceBlue,
      emissiveIntensity: 1.15,
      roughness: 0.18,
      metalness: 0.1,
    }),
    terracottaGlow: new THREE.MeshStandardMaterial({
      color: PALETTE.terracottaGlow,
      emissive: PALETTE.terracotta,
      emissiveIntensity: 1.35,
      roughness: 0.28,
      metalness: 0.15,
    }),
    terracottaMatte: new THREE.MeshStandardMaterial({ color: PALETTE.terracotta, metalness: 0.22, roughness: 0.62 }),
    beltMat: new THREE.MeshStandardMaterial({ map: beltTexture, metalness: 0.25, roughness: 0.72 }),
    cartonTealMat: new THREE.MeshStandardMaterial({ map: cartonTealTex, metalness: 0.14, roughness: 0.68 }),
    cartonAlertMat: new THREE.MeshStandardMaterial({ map: cartonAlertTex, metalness: 0.14, roughness: 0.66 }),
    cartonIceMat: new THREE.MeshStandardMaterial({ map: cartonIceTex, metalness: 0.18, roughness: 0.62 }),
    floorMat: new THREE.MeshStandardMaterial({ map: floorTex, metalness: 0.32, roughness: 0.48 }),
    glassScanMat: new THREE.MeshPhysicalMaterial({
      color: PALETTE.electricTeal,
      transparent: true,
      opacity: isSoftwareGl ? 0.22 : 0.28,
      roughness: 0.12,
      metalness: 0.1,
      depthWrite: false,
    }),
    beltTexture,
  };
}

/**
 * Multi-part procedural conveyor line assembly (grounded at y = 0):
 * steel support legs, side guide rails, motorized belt deck, end rollers, and optical scan arch.
 */
export function buildConveyorAssembly(
  length: number,
  width: number,
  mats: IndustrialMaterialKit,
  options: { withScanGate?: boolean; scanGateX?: number } = {},
): THREE.Group {
  const group = new THREE.Group();
  const deckY = 0.72;

  // Main moving belt deck
  const belt = new THREE.Mesh(new THREE.BoxGeometry(length, 0.12, width), mats.beltMat);
  belt.position.set(0, deckY, 0);
  belt.receiveShadow = true;
  group.add(belt);

  // Brushed aluminum side rails
  const railGeo = new THREE.BoxGeometry(length + 0.16, 0.22, 0.1);
  for (const side of [-1, 1]) {
    const rail = new THREE.Mesh(railGeo, mats.steelTeal);
    rail.position.set(0, deckY + 0.04, side * (width / 2 + 0.06));
    rail.castShadow = true;
    rail.receiveShadow = true;
    group.add(rail);

    // Thin Electric Teal trim strip along outer rail
    const trim = new THREE.Mesh(new THREE.BoxGeometry(length, 0.03, 0.02), mats.electricGlow);
    trim.position.set(0, deckY + 0.06, side * (width / 2 + 0.115));
    group.add(trim);
  }

  // End motorized rollers
  const rollerGeo = new THREE.CylinderGeometry(0.11, 0.11, width + 0.12, 16);
  rollerGeo.rotateX(Math.PI / 2);
  for (const end of [-1, 1]) {
    const roller = new THREE.Mesh(rollerGeo, mats.brushedMetal);
    roller.position.set(end * (length / 2), deckY - 0.02, 0);
    group.add(roller);
  }

  // Grounded steel support legs with cross-struts
  const legCount = Math.max(3, Math.floor(length / 3.4) + 1);
  const legGeo = new THREE.BoxGeometry(0.14, deckY, 0.14);
  const footGeo = new THREE.BoxGeometry(0.28, 0.05, 0.28);
  const strutGeo = new THREE.BoxGeometry(0.08, 0.08, width + 0.1);

  for (let i = 0; i < legCount; i++) {
    const lx = -length / 2 + 0.6 + (i / (legCount - 1)) * (length - 1.2);
    for (const side of [-1, 1]) {
      const lz = side * (width / 2 + 0.04);
      const leg = new THREE.Mesh(legGeo, mats.steelDark);
      leg.position.set(lx, deckY / 2, lz);
      leg.castShadow = true;
      group.add(leg);

      const foot = new THREE.Mesh(footGeo, mats.brushedMetal);
      foot.position.set(lx, 0.025, lz);
      group.add(foot);
    }
    const strut = new THREE.Mesh(strutGeo, mats.steelDark);
    strut.position.set(lx, 0.26, 0);
    group.add(strut);
  }

  // Optical AI Barcode / RFID Scanner Gate Arch
  if (options.withScanGate) {
    const gx = options.scanGateX ?? 0;
    const arch = new THREE.Group();
    arch.position.set(gx, 0, 0);
    const pillarH = 2.45;
    for (const side of [-1, 1]) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.26, pillarH, 0.24), mats.steelDark);
      pillar.position.set(0, pillarH / 2, side * (width / 2 + 0.24));
      pillar.castShadow = true;
      arch.add(pillar);

      const accent = new THREE.Mesh(new THREE.BoxGeometry(0.06, pillarH - 0.5, 0.04), mats.electricGlow);
      accent.position.set(0.14, pillarH / 2, side * (width / 2 + 0.13));
      arch.add(accent);
    }
    const header = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.28, width + 0.72), mats.steelTeal);
    header.position.set(0, pillarH + 0.1, 0);
    header.castShadow = true;
    arch.add(header);

    // Top status beacon in Burnt Terracotta
    const beacon = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 0.42), mats.terracottaGlow);
    beacon.position.set(0, pillarH + 0.28, 0);
    arch.add(beacon);

    // Laser scan curtain plane
    const curtain = new THREE.Mesh(new THREE.PlaneGeometry(0.02, 1.55), mats.glassScanMat);
    curtain.rotation.y = Math.PI / 2;
    curtain.scale.set(width * 48, 1, 1);
    curtain.position.set(0, deckY + 0.85, 0);
    arch.add(curtain);

    group.add(arch);
  }

  return group;
}

/**
 * Multi-part procedural overhead warehouse gantry truss & suspended industrial lighting rig.
 */
export function buildOverheadGantryTruss(span: number, height: number, mats: IndustrialMaterialKit): THREE.Group {
  const group = new THREE.Group();

  // Left and right industrial columns grounded at y = 0
  const colGeo = new THREE.BoxGeometry(0.42, height, 0.42);
  const plinthGeo = new THREE.BoxGeometry(0.72, 0.24, 0.72);
  for (const side of [-1, 1]) {
    const x = side * (span / 2);
    const col = new THREE.Mesh(colGeo, mats.steelDark);
    col.position.set(x, height / 2, 0);
    col.castShadow = true;
    group.add(col);

    const plinth = new THREE.Mesh(plinthGeo, mats.steelTeal);
    plinth.position.set(x, 0.12, 0);
    group.add(plinth);
  }

  // Dual horizontal truss chords
  const topBeam = new THREE.Mesh(new THREE.BoxGeometry(span + 0.4, 0.22, 0.26), mats.steelDark);
  topBeam.position.set(0, height, 0);
  group.add(topBeam);

  const botBeam = new THREE.Mesh(new THREE.BoxGeometry(span, 0.16, 0.22), mats.steelTeal);
  botBeam.position.set(0, height - 0.72, 0);
  group.add(botBeam);

  // Diagonal truss web members
  const segments = 8;
  const segW = span / segments;
  const diagLen = Math.hypot(segW, 0.72);
  const diagGeo = new THREE.BoxGeometry(diagLen, 0.08, 0.1);
  const angle = Math.atan2(0.72, segW);
  for (let i = 0; i < segments; i++) {
    const cx = -span / 2 + segW * (i + 0.5);
    const diag = new THREE.Mesh(diagGeo, mats.brushedMetal);
    diag.position.set(cx, height - 0.36, 0);
    diag.rotation.z = i % 2 === 0 ? angle : -angle;
    group.add(diag);
  }

  // Two suspended Ice-Teal industrial LED bay light bars
  for (const lx of [-span * 0.24, span * 0.24]) {
    const housing = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.12, 0.36), mats.steelDark);
    housing.position.set(lx, height - 0.92, 0);
    group.add(housing);

    const diffuser = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.05, 0.26), mats.iceGlow);
    diffuser.position.set(lx, height - 0.99, 0);
    group.add(diffuser);
  }

  return group;
}

/**
 * Multi-part procedural pallet racking bay whose carton stacks and LED strip
 * reflect real SKU fill ratio and reorder alert status.
 */
export function buildIndustrialRackBay(
  width: number,
  height: number,
  depth: number,
  fillRatio: number,
  isLowStock: boolean,
  mats: IndustrialMaterialKit,
  userData?: Record<string, unknown>,
): THREE.Group {
  const group = new THREE.Group();
  if (userData) group.userData = userData;

  const postGeo = new THREE.BoxGeometry(0.1, height, 0.1);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const post = new THREE.Mesh(postGeo, mats.steelDark);
      post.position.set(sx * (width / 2 - 0.06), height / 2, sz * (depth / 2 - 0.06));
      post.castShadow = true;
      group.add(post);
    }
  }

  const levels = 3;
  const clampedFill = Math.max(0, Math.min(1, fillRatio));
  const totalSlots = levels * 2;
  const filledSlots = clampedFill === 0 ? 0 : Math.max(1, Math.round(clampedFill * totalSlots));

  let slotIndex = 0;
  for (let lvl = 0; lvl < levels; lvl++) {
    const y = 0.22 + lvl * ((height - 0.55) / levels);
    // Front & back orange/teal rack load beams
    const beamMat = isLowStock ? mats.terracottaMatte : mats.steelTeal;
    for (const sz of [-1, 1]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(width, 0.09, 0.07), beamMat);
      beam.position.set(0, y, sz * (depth / 2 - 0.06));
      group.add(beam);
    }

    // Deck plate
    const deck = new THREE.Mesh(new THREE.BoxGeometry(width - 0.16, 0.04, depth - 0.14), mats.steelDark);
    deck.position.set(0, y + 0.03, 0);
    deck.receiveShadow = true;
    group.add(deck);

    // 2 pallet slots per shelf level
    for (const side of [-0.26, 0.26]) {
      if (slotIndex < filledSlots) {
        const pallet = new THREE.Mesh(new THREE.BoxGeometry(width * 0.42, 0.08, depth * 0.78), mats.brushedMetal);
        pallet.position.set(side * width, y + 0.09, 0);
        group.add(pallet);

        const boxH = 0.56 + ((slotIndex * 17) % 10) * 0.022;
        const cartonMat = isLowStock
          ? mats.cartonAlertMat
          : slotIndex % 3 === 0
            ? mats.cartonIceMat
            : mats.cartonTealMat;
        const carton = new THREE.Mesh(new THREE.BoxGeometry(width * 0.39, boxH, depth * 0.72), cartonMat);
        carton.position.set(side * width, y + 0.13 + boxH / 2, 0);
        carton.castShadow = true;
        carton.receiveShadow = true;
        if (userData) carton.userData = userData;
        group.add(carton);
      }
      slotIndex++;
    }
  }

  // Top telemetry LED status strip (Electric Teal = healthy, Burnt Terracotta = low/out)
  const statusBar = new THREE.Mesh(
    new THREE.BoxGeometry(width - 0.12, 0.07, 0.08),
    isLowStock ? mats.terracottaGlow : mats.electricGlow,
  );
  statusBar.position.set(0, height - 0.05, depth / 2 - 0.03);
  group.add(statusBar);

  return group;
}
