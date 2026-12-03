import * as THREE from 'three';

/** Grounded SUTR Realistic Industrial Warehouse Palette in 3D sRGB hex */
export const PALETTE = {
  charcoal: 0x202725,
  warehouseShadow: 0x262d2a,
  industrialGreen: 0x23483d,
  steelGreen: 0x2b5548,
  concreteGrey: 0x8d928e,
  concreteDark: 0x626764,
  warmWhite: 0xf2f0e9,
  safetyOrange: 0xe58a35,
  mutedTeal: 0x397d78,
  timberPallet: 0xb98d59,
  kraftLight: 0xc29563,
  kraftMid: 0xae7f4f,
  kraftDark: 0x93693f,
  alertRed: 0xb64a38,
} as const;

export interface IndustrialMaterialKit {
  steelDark: THREE.MeshStandardMaterial;
  steelGreen: THREE.MeshStandardMaterial;
  beamOrange: THREE.MeshStandardMaterial;
  brushedMetal: THREE.MeshStandardMaterial;
  palletWood: THREE.MeshStandardMaterial;
  safetyOrangeMat: THREE.MeshStandardMaterial;
  warmLightDiffuser: THREE.MeshStandardMaterial;
  statusGreenMat: THREE.MeshStandardMaterial;
  statusAlertMat: THREE.MeshStandardMaterial;
  beltMat: THREE.MeshStandardMaterial;
  cartonKraftMat: THREE.MeshStandardMaterial;
  cartonStaplesMat: THREE.MeshStandardMaterial;
  cartonAlertMat: THREE.MeshStandardMaterial;
  floorMat: THREE.MeshStandardMaterial;
  beltTexture: THREE.CanvasTexture;
}

/** Procedural polished concrete warehouse floor with expansion joints & subtle wear */
export function createFloorGridTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#737874';
  ctx.fillRect(0, 0, 512, 512);

  // Realistic concrete aggregate variation & subtle forklift tire patina
  for (let i = 0; i < 3200; i++) {
    const x = (i * 89) % 512;
    const y = (i * 151) % 512;
    const w = 2 + (i % 4);
    ctx.fillStyle = i % 3 === 0 ? 'rgba(242, 240, 233, 0.045)' : i % 3 === 1 ? 'rgba(32, 39, 37, 0.075)' : 'rgba(165, 170, 165, 0.05)';
    ctx.fillRect(x, y, w, w);
  }

  // Concrete slab expansion joints
  ctx.strokeStyle = 'rgba(32, 39, 37, 0.34)';
  ctx.lineWidth = 3;
  ctx.strokeRect(1.5, 1.5, 509, 509);

  ctx.strokeStyle = 'rgba(32, 39, 37, 0.16)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(256, 0);
  ctx.lineTo(256, 512);
  ctx.moveTo(0, 256);
  ctx.lineTo(512, 256);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(12, 16);
  tex.anisotropy = Math.min(8, maxAnisotropy);
  return tex;
}

/** Procedural matte charcoal rubber conveyor belt with Safety Orange guide borders */
export function createConveyorBeltTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#252a28';
  ctx.fillRect(0, 0, 256, 256);

  // Rubber grip ribs
  for (let x = 0; x < 256; x += 16) {
    ctx.fillStyle = x % 32 === 0 ? '#313734' : '#2a2f2d';
    ctx.fillRect(x, 0, 11, 256);
    ctx.fillStyle = 'rgba(18, 22, 20, 0.72)';
    ctx.fillRect(x + 11, 0, 5, 256);
  }

  // Industrial Safety Orange edge stripes
  ctx.fillStyle = '#E58A35';
  ctx.fillRect(0, 8, 256, 6);
  ctx.fillRect(0, 242, 256, 6);

  // Subtle directional tread arrows
  ctx.strokeStyle = 'rgba(242, 240, 233, 0.22)';
  ctx.lineWidth = 3;
  for (let x = 40; x < 256; x += 128) {
    ctx.beginPath();
    ctx.moveTo(x - 12, 108);
    ctx.lineTo(x + 8, 128);
    ctx.lineTo(x - 12, 148);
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

/** Procedural corrugated brown kraft cardboard FMCG shipping carton with tape & white barcode label */
export function createCartonTexture(variant: 'kraft' | 'staples' | 'alert', maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  const base = variant === 'staples' ? '#c19664' : variant === 'alert' ? '#a6724c' : '#b28352';
  const band = variant === 'alert' ? '#E58A35' : variant === 'staples' ? '#23483D' : '#397D78';

  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 256, 256);

  // Corrugated cardboard grain
  for (let y = 0; y < 256; y += 4) {
    ctx.fillStyle = y % 8 === 0 ? 'rgba(66, 42, 20, 0.08)' : 'rgba(242, 240, 233, 0.04)';
    ctx.fillRect(0, y, 256, 2);
  }

  // Carton fold seams
  ctx.strokeStyle = 'rgba(72, 46, 22, 0.45)';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 250, 250);

  // Kraft brown packing tape across middle
  ctx.fillStyle = 'rgba(138, 96, 52, 0.72)';
  ctx.fillRect(0, 114, 256, 28);

  // FMCG category stripe
  ctx.fillStyle = band;
  ctx.fillRect(18, 22, 220, 14);

  // White paper shipping label & crisp black barcode
  ctx.fillStyle = '#F2F0E9';
  ctx.fillRect(24, 156, 116, 72);
  ctx.fillStyle = '#202725';
  for (let x = 32; x < 130; x += 6) {
    const w = (x * 7) % 4 === 0 ? 4 : 2;
    ctx.fillRect(x, 186, w, 32);
  }
  ctx.fillRect(32, 166, 62, 6);
  ctx.fillStyle = band;
  ctx.fillRect(102, 166, 28, 6);

  // "This side up" handling box print
  ctx.strokeStyle = 'rgba(42, 30, 18, 0.45)';
  ctx.lineWidth = 3;
  ctx.strokeRect(172, 168, 52, 52);
  ctx.beginPath();
  ctx.moveTo(198, 210);
  ctx.lineTo(198, 178);
  ctx.lineTo(188, 188);
  ctx.moveTo(198, 178);
  ctx.lineTo(208, 188);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  return tex;
}

/** Procedural natural timber slat wooden pallet texture */
export function createWoodPalletTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#ba905e';
  ctx.fillRect(0, 0, 256, 256);

  for (let y = 0; y < 256; y += 32) {
    ctx.fillStyle = y % 64 === 0 ? '#c39a67' : '#ae8453';
    ctx.fillRect(0, y, 256, 28);
    ctx.fillStyle = 'rgba(54, 34, 15, 0.48)';
    ctx.fillRect(0, y + 28, 256, 4);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  return tex;
}

export function createIndustrialMaterials(renderer: THREE.WebGLRenderer, _isSoftwareGl: boolean): IndustrialMaterialKit {
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const floorTex = createFloorGridTexture(maxAniso);
  const beltTexture = createConveyorBeltTexture(maxAniso);
  const cartonKraftTex = createCartonTexture('kraft', maxAniso);
  const cartonStaplesTex = createCartonTexture('staples', maxAniso);
  const cartonAlertTex = createCartonTexture('alert', maxAniso);
  const woodTex = createWoodPalletTexture(maxAniso);

  return {
    steelDark: new THREE.MeshStandardMaterial({ color: PALETTE.charcoal, metalness: 0.55, roughness: 0.45 }),
    steelGreen: new THREE.MeshStandardMaterial({ color: PALETTE.industrialGreen, metalness: 0.48, roughness: 0.42 }),
    beamOrange: new THREE.MeshStandardMaterial({ color: PALETTE.safetyOrange, metalness: 0.35, roughness: 0.46 }),
    brushedMetal: new THREE.MeshStandardMaterial({ color: 0x9aa09b, metalness: 0.72, roughness: 0.32 }),
    palletWood: new THREE.MeshStandardMaterial({ map: woodTex, metalness: 0.04, roughness: 0.86 }),
    safetyOrangeMat: new THREE.MeshStandardMaterial({
      color: PALETTE.safetyOrange,
      emissive: PALETTE.safetyOrange,
      emissiveIntensity: 0.18,
      roughness: 0.48,
      metalness: 0.2,
    }),
    warmLightDiffuser: new THREE.MeshStandardMaterial({
      color: 0xfff8ea,
      emissive: 0xfff3d9,
      emissiveIntensity: 1.35,
      roughness: 0.25,
      metalness: 0.05,
    }),
    statusGreenMat: new THREE.MeshStandardMaterial({
      color: PALETTE.mutedTeal,
      emissive: PALETTE.mutedTeal,
      emissiveIntensity: 0.35,
      roughness: 0.35,
      metalness: 0.2,
    }),
    statusAlertMat: new THREE.MeshStandardMaterial({
      color: PALETTE.safetyOrange,
      emissive: PALETTE.safetyOrange,
      emissiveIntensity: 0.55,
      roughness: 0.32,
      metalness: 0.2,
    }),
    beltMat: new THREE.MeshStandardMaterial({ map: beltTexture, metalness: 0.12, roughness: 0.82 }),
    cartonKraftMat: new THREE.MeshStandardMaterial({ map: cartonKraftTex, metalness: 0.04, roughness: 0.84 }),
    cartonStaplesMat: new THREE.MeshStandardMaterial({ map: cartonStaplesTex, metalness: 0.04, roughness: 0.82 }),
    cartonAlertMat: new THREE.MeshStandardMaterial({ map: cartonAlertTex, metalness: 0.04, roughness: 0.82 }),
    floorMat: new THREE.MeshStandardMaterial({ map: floorTex, metalness: 0.14, roughness: 0.62 }),
    beltTexture,
  };
}

/**
 * Multi-part procedural packing & dispatch conveyor assembly (grounded at y = 0):
 * steel support legs, galvanized side rails, rubber slat belt, end rollers, and overhead barcode check arch.
 */
export function buildConveyorAssembly(
  length: number,
  width: number,
  mats: IndustrialMaterialKit,
  options: { withScanGate?: boolean; scanGateX?: number } = {},
): THREE.Group {
  const group = new THREE.Group();
  const deckY = 0.72;

  const belt = new THREE.Mesh(new THREE.BoxGeometry(length, 0.12, width), mats.beltMat);
  belt.position.set(0, deckY, 0);
  belt.receiveShadow = true;
  group.add(belt);

  const railGeo = new THREE.BoxGeometry(length + 0.16, 0.22, 0.1);
  for (const side of [-1, 1]) {
    const rail = new THREE.Mesh(railGeo, mats.steelGreen);
    rail.position.set(0, deckY + 0.04, side * (width / 2 + 0.06));
    rail.castShadow = true;
    rail.receiveShadow = true;
    group.add(rail);

    const trim = new THREE.Mesh(new THREE.BoxGeometry(length, 0.035, 0.02), mats.beamOrange);
    trim.position.set(0, deckY + 0.06, side * (width / 2 + 0.115));
    group.add(trim);
  }

  const rollerGeo = new THREE.CylinderGeometry(0.11, 0.11, width + 0.12, 16);
  rollerGeo.rotateX(Math.PI / 2);
  for (const end of [-1, 1]) {
    const roller = new THREE.Mesh(rollerGeo, mats.brushedMetal);
    roller.position.set(end * (length / 2), deckY - 0.02, 0);
    group.add(roller);
  }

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

  // Realistic Overhead Barcode Check Arch (powder-coated green steel + orange safety trim + camera housing)
  if (options.withScanGate) {
    const gx = options.scanGateX ?? 0;
    const arch = new THREE.Group();
    arch.position.set(gx, 0, 0);
    const pillarH = 2.35;
    for (const side of [-1, 1]) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.24, pillarH, 0.22), mats.steelDark);
      pillar.position.set(0, pillarH / 2, side * (width / 2 + 0.24));
      pillar.castShadow = true;
      arch.add(pillar);

      const bumper = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.36, 0.26), mats.beamOrange);
      bumper.position.set(0, 0.2, side * (width / 2 + 0.24));
      arch.add(bumper);
    }
    const header = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.28, width + 0.7), mats.steelGreen);
    header.position.set(0, pillarH + 0.1, 0);
    header.castShadow = true;
    arch.add(header);

    const cameraLens = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.14, 0.45), mats.brushedMetal);
    cameraLens.position.set(0, pillarH - 0.08, 0);
    arch.add(cameraLens);

    const indicator = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, 0.32), mats.statusAlertMat);
    indicator.position.set(0, pillarH + 0.26, 0);
    arch.add(indicator);

    group.add(arch);
  }

  return group;
}

/**
 * Multi-part overhead steel warehouse roof truss & warm daylight high-bay industrial fixtures.
 */
export function buildOverheadGantryTruss(span: number, height: number, mats: IndustrialMaterialKit): THREE.Group {
  const group = new THREE.Group();

  const colGeo = new THREE.BoxGeometry(0.4, height, 0.4);
  const plinthGeo = new THREE.BoxGeometry(0.7, 0.26, 0.7);
  for (const side of [-1, 1]) {
    const x = side * (span / 2);
    const col = new THREE.Mesh(colGeo, mats.steelDark);
    col.position.set(x, height / 2, 0);
    col.castShadow = true;
    group.add(col);

    const plinth = new THREE.Mesh(plinthGeo, mats.beamOrange);
    plinth.position.set(x, 0.13, 0);
    group.add(plinth);
  }

  const topBeam = new THREE.Mesh(new THREE.BoxGeometry(span + 0.4, 0.22, 0.26), mats.steelDark);
  topBeam.position.set(0, height, 0);
  group.add(topBeam);

  const botBeam = new THREE.Mesh(new THREE.BoxGeometry(span, 0.16, 0.22), mats.steelGreen);
  botBeam.position.set(0, height - 0.72, 0);
  group.add(botBeam);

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

  // Warm daylight high-bay industrial LED fixtures
  for (const lx of [-span * 0.24, span * 0.24]) {
    const housing = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.14, 0.38), mats.steelDark);
    housing.position.set(lx, height - 0.92, 0);
    group.add(housing);

    const diffuser = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.05, 0.28), mats.warmLightDiffuser);
    diffuser.position.set(lx, height - 0.99, 0);
    group.add(diffuser);
  }

  return group;
}

/**
 * Realistic heavy-duty pallet racking bay:
 * Industrial Green upright posts, Safety Orange load beams, wooden pallets,
 * and brown corrugated FMCG cartons reflecting real SKU stock & reorder status.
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

  const postGeo = new THREE.BoxGeometry(0.11, height, 0.11);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const post = new THREE.Mesh(postGeo, mats.steelGreen);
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

    // Real-world Safety Orange horizontal rack load beams
    for (const sz of [-1, 1]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(width, 0.1, 0.07), mats.beamOrange);
      beam.position.set(0, y, sz * (depth / 2 - 0.06));
      group.add(beam);
    }

    // Galvanized steel wire/deck plate
    const deck = new THREE.Mesh(new THREE.BoxGeometry(width - 0.16, 0.04, depth - 0.14), mats.brushedMetal);
    deck.position.set(0, y + 0.03, 0);
    deck.receiveShadow = true;
    group.add(deck);

    // 2 wooden pallet slots per shelf level
    for (const side of [-0.26, 0.26]) {
      if (slotIndex < filledSlots) {
        const pallet = new THREE.Mesh(new THREE.BoxGeometry(width * 0.42, 0.1, depth * 0.78), mats.palletWood);
        pallet.position.set(side * width, y + 0.1, 0);
        pallet.castShadow = true;
        pallet.receiveShadow = true;
        group.add(pallet);

        const boxH = 0.56 + ((slotIndex * 17) % 10) * 0.022;
        const cartonMat = isLowStock
          ? mats.cartonAlertMat
          : slotIndex % 3 === 0
            ? mats.cartonStaplesMat
            : mats.cartonKraftMat;
        const carton = new THREE.Mesh(new THREE.BoxGeometry(width * 0.39, boxH, depth * 0.72), cartonMat);
        carton.position.set(side * width, y + 0.15 + boxH / 2, 0);
        carton.castShadow = true;
        carton.receiveShadow = true;
        if (userData) carton.userData = userData;
        group.add(carton);
      }
      slotIndex++;
    }
  }

  // Subtle bay status signboard bar at top (Muted Teal = healthy, Safety Orange = low/reorder)
  const statusBar = new THREE.Mesh(
    new THREE.BoxGeometry(width - 0.14, 0.08, 0.08),
    isLowStock ? mats.statusAlertMat : mats.statusGreenMat,
  );
  statusBar.position.set(0, height - 0.05, depth / 2 - 0.03);
  group.add(statusBar);

  return group;
}
