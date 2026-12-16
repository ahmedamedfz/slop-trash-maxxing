import * as THREE from 'three';

export interface ProceduralTextureSet {
  strataAlbedo: THREE.CanvasTexture;
  strataBump: THREE.CanvasTexture;
  groundAlbedo: THREE.CanvasTexture;
  groundBump: THREE.CanvasTexture;
  asphaltAlbedo: THREE.CanvasTexture;
  corrugatedAlbedo: THREE.CanvasTexture;
  corrugatedBump: THREE.CanvasTexture;
  blueTarpAlbedo: THREE.CanvasTexture;
  blueTarpBump: THREE.CanvasTexture;
  cardboardAlbedo: THREE.CanvasTexture;
  hazardStripeAlbedo: THREE.CanvasTexture;
  hlodTrashAlbedo: THREE.CanvasTexture;
  dispose: () => void;
}

/** Deterministic PRNG (Mulberry32) so procedural textures are crisp and consistent. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Failed to acquire 2D canvas context for procedural PBR texture');
  }
  return [canvas, ctx];
}

function finishTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createStrataTextures(): { albedo: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const size = 256;
  const rand = mulberry32(101);
  const [cCol, ctxCol] = makeCanvas(size);
  const [cBump, ctxBump] = makeCanvas(size);

  // Base warm terracotta-sandstone strata
  const grad = ctxCol.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0.0, '#c89b6e');
  grad.addColorStop(0.28, '#b68356');
  grad.addColorStop(0.55, '#9d7452');
  grad.addColorStop(0.8, '#c29263');
  grad.addColorStop(1.0, '#c89b6e');
  ctxCol.fillStyle = grad;
  ctxCol.fillRect(0, 0, size, size);

  ctxBump.fillStyle = '#808080';
  ctxBump.fillRect(0, 0, size, size);

  // Horizontal sedimentary strata bands
  for (let y = 0; y < size; y += 6) {
    const shade = Math.floor(110 + rand() * 50);
    ctxCol.fillStyle = `rgba(${shade}, ${Math.floor(shade * 0.72)}, ${Math.floor(shade * 0.48)}, 0.25)`;
    ctxCol.fillRect(0, y, size, 3 + rand() * 4);

    const bVal = Math.floor(95 + rand() * 70);
    ctxBump.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
    ctxBump.fillRect(0, y, size, 3);
  }

  // Vibrant stylized compressed waste flecks (plastic blues, greens, reds, kraft, bright white)
  const fleckPalette = ['#38bdf8', '#f97316', '#52b788', '#f4a261', '#e63946', '#facc15', '#e2e8f0', '#a78bfa'];
  for (let i = 0; i < 420; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const w = 3 + rand() * 11;
    const h = 2 + rand() * 5;
    ctxCol.fillStyle = fleckPalette[Math.floor(rand() * fleckPalette.length)];
    ctxCol.globalAlpha = 0.32 + rand() * 0.4;
    ctxCol.fillRect(x, y, w, h);

    const b = Math.floor(140 + rand() * 105);
    ctxBump.fillStyle = `rgb(${b},${b},${b})`;
    ctxBump.fillRect(x, y, w, h);
  }
  ctxCol.globalAlpha = 1;

  return {
    albedo: finishTexture(cCol, true, 4, 4),
    bump: finishTexture(cBump, false, 4, 4),
  };
}

function createGroundTextures(): { albedo: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const size = 256;
  const rand = mulberry32(202);
  const [cCol, ctxCol] = makeCanvas(size);
  const [cBump, ctxBump] = makeCanvas(size);

  // Sunlit warm tropical laterite earth / dusty gravel
  ctxCol.fillStyle = '#c8a679';
  ctxCol.fillRect(0, 0, size, size);

  ctxBump.fillStyle = '#808080';
  ctxBump.fillRect(0, 0, size, size);

  for (let i = 0; i < 900; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 1 + rand() * 4.5;
    const warm = rand() > 0.5;
    ctxCol.fillStyle = warm ? 'rgba(218, 188, 144, 0.35)' : 'rgba(155, 118, 78, 0.28)';
    ctxCol.beginPath();
    ctxCol.arc(x, y, r, 0, Math.PI * 2);
    ctxCol.fill();

    const b = Math.floor(100 + rand() * 70);
    ctxBump.fillStyle = `rgb(${b},${b},${b})`;
    ctxBump.fillRect(x, y, r, r);
  }

  // Subtle sun-baked grassy tufts along yard grit
  for (let i = 0; i < 65; i++) {
    const x = rand() * size;
    const y = rand() * size;
    ctxCol.fillStyle = 'rgba(122, 168, 86, 0.22)';
    ctxCol.beginPath();
    ctxCol.arc(x, y, 3 + rand() * 6, 0, Math.PI * 2);
    ctxCol.fill();
  }

  return {
    albedo: finishTexture(cCol, true, 12, 12),
    bump: finishTexture(cBump, false, 12, 12),
  };
}

function createAsphaltTexture(): THREE.CanvasTexture {
  const size = 256;
  const rand = mulberry32(303);
  const [canvas, ctx] = makeCanvas(size);

  ctx.fillStyle = '#475569';
  ctx.fillRect(0, 0, size, size);

  // Fine aggregate speckle
  for (let i = 0; i < 1200; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const v = Math.floor(55 + rand() * 55);
    ctx.fillStyle = `rgba(${v},${v + 5},${v + 12},0.4)`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Sun-bleached center dashed yellow line
  ctx.fillStyle = '#facc15';
  ctx.fillRect(size / 2 - 4, 16, 8, 88);
  ctx.fillRect(size / 2 - 4, 144, 8, 88);

  // Subtle dusty edges
  ctx.fillStyle = 'rgba(198, 166, 121, 0.45)';
  ctx.fillRect(0, 0, 14, size);
  ctx.fillRect(size - 14, 0, 14, size);

  return finishTexture(canvas, true, 1, 6);
}

function createCorrugatedTextures(): { albedo: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const size = 256;
  const rand = mulberry32(404);
  const [cCol, ctxCol] = makeCanvas(size);
  const [cBump, ctxBump] = makeCanvas(size);

  const ribs = 16;
  const ribW = size / ribs;

  for (let i = 0; i < ribs; i++) {
    const x = i * ribW;
    const gCol = ctxCol.createLinearGradient(x, 0, x + ribW, 0);
    gCol.addColorStop(0.0, '#7c8a99');
    gCol.addColorStop(0.35, '#cbd5e1');
    gCol.addColorStop(0.65, '#94a3b8');
    gCol.addColorStop(1.0, '#64748b');
    ctxCol.fillStyle = gCol;
    ctxCol.fillRect(x, 0, ribW, size);

    const gBump = ctxBump.createLinearGradient(x, 0, x + ribW, 0);
    gBump.addColorStop(0.0, '#303030');
    gBump.addColorStop(0.45, '#f0f0f0');
    gBump.addColorStop(1.0, '#303030');
    ctxBump.fillStyle = gBump;
    ctxBump.fillRect(x, 0, ribW, size);
  }

  // Warm tropical rust streaks
  for (let i = 0; i < 40; i++) {
    const x = rand() * size;
    const y = rand() * size;
    ctxCol.fillStyle = 'rgba(180, 83, 39, 0.25)';
    ctxCol.fillRect(x, y, 4 + rand() * 14, 10 + rand() * 35);
  }

  return {
    albedo: finishTexture(cCol, true, 2, 1),
    bump: finishTexture(cBump, false, 2, 1),
  };
}

function createBlueTarpTextures(): { albedo: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const size = 256;
  const [cCol, ctxCol] = makeCanvas(size);
  const [cBump, ctxBump] = makeCanvas(size);

  ctxCol.fillStyle = '#1d7cf2';
  ctxCol.fillRect(0, 0, size, size);

  ctxBump.fillStyle = '#808080';
  ctxBump.fillRect(0, 0, size, size);

  // Woven poly tarp grid
  const step = 8;
  for (let y = 0; y < size; y += step) {
    ctxCol.fillStyle = y % 16 === 0 ? 'rgba(255,255,255,0.12)' : 'rgba(12,60,140,0.14)';
    ctxCol.fillRect(0, y, size, 3);
    ctxBump.fillStyle = y % 16 === 0 ? '#a8a8a8' : '#606060';
    ctxBump.fillRect(0, y, size, 3);
  }
  for (let x = 0; x < size; x += step) {
    ctxCol.fillStyle = x % 16 === 0 ? 'rgba(255,255,255,0.1)' : 'rgba(12,60,140,0.12)';
    ctxCol.fillRect(x, 0, 3, size);
    ctxBump.fillStyle = x % 16 === 0 ? '#b4b4b4' : '#585858';
    ctxBump.fillRect(x, 0, 3, size);
  }

  // Subtle seam stripe
  ctxCol.fillStyle = 'rgba(255, 255, 255, 0.22)';
  ctxCol.fillRect(0, size / 2 - 2, size, 4);

  return {
    albedo: finishTexture(cCol, true, 2, 2),
    bump: finishTexture(cBump, false, 2, 2),
  };
}

function createCardboardTexture(): THREE.CanvasTexture {
  const size = 128;
  const rand = mulberry32(505);
  const [canvas, ctx] = makeCanvas(size);

  ctx.fillStyle = '#d4a373';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 350; i++) {
    const x = rand() * size;
    const y = rand() * size;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(250, 237, 205, 0.28)' : 'rgba(148, 98, 52, 0.22)';
    ctx.fillRect(x, y, 6 + rand() * 14, 1.5);
  }

  // Packing tape strip across center
  ctx.fillStyle = 'rgba(222, 184, 135, 0.65)';
  ctx.fillRect(0, size / 2 - 6, size, 12);

  return finishTexture(canvas, true, 1, 1);
}

function createHazardStripeTexture(): THREE.CanvasTexture {
  const size = 128;
  const [canvas, ctx] = makeCanvas(size);

  ctx.fillStyle = '#facc15';
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = '#1e293b';
  const stripeW = 24;
  for (let i = -size; i < size * 2; i += stripeW * 2) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + stripeW, 0);
    ctx.lineTo(i + stripeW - size, size);
    ctx.lineTo(i - size, size);
    ctx.closePath();
    ctx.fill();
  }

  return finishTexture(canvas, true, 3, 1);
}

function createHlodTrashTexture(): THREE.CanvasTexture {
  const size = 512;
  const rand = mulberry32(909);
  const [canvas, ctx] = makeCanvas(size);

  // Warm compacted waste base (bright enough that colorful flecks pop at 500m-1600m)
  ctx.fillStyle = '#9c8a72';
  ctx.fillRect(0, 0, size, size);

  // Helper to draw seamlessly wrapped shapes across tile borders
  const drawWrappedRect = (
    x: number,
    y: number,
    w: number,
    h: number,
    angle: number,
    color: string,
    alpha: number,
  ): void => {
    ctx.fillStyle = color;
    ctx.globalAlpha = alpha;
    for (let ox = -size; ox <= size; ox += size) {
      for (let oy = -size; oy <= size; oy += size) {
        const px = x + ox;
        const py = y + oy;
        if (px + w < -20 || px - w > size + 20 || py + h < -20 || py - h > size + 20) continue;
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(angle);
        ctx.fillRect(-w * 0.5, -h * 0.5, w, h);
        ctx.restore();
      }
    }
  };

  // Layer 1: Large compacted clumps (cardboard cartons, plastic bags, organic heaps)
  const baseClumps = [
    '#c8a278', // cardboard tan
    '#b89268', // kraft brown
    '#5c946e', // organic green
    '#7c8a96', // metal/concrete grey
    '#8ca3b0', // weathered plastic
    '#a38970', // mixed compacted waste
  ];
  for (let i = 0; i < 650; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const w = 12 + rand() * 26;
    const h = 8 + rand() * 18;
    const angle = rand() * Math.PI;
    const color = baseClumps[Math.floor(rand() * baseClumps.length)];
    drawWrappedRect(x, y, w, h, angle, color, 0.52 + rand() * 0.34);
  }

  // Layer 2: Vibrant compressed-trash mosaic (PET blue, organic green, cardboard, red/yellow sachets, metal grey, white bags)
  const vibrantPalette = [
    '#38bdf8', // PET bottle clear/sky blue
    '#0ea5e9', // blue plastic tarp/bottle
    '#22c55e', // organic veg green
    '#65a30d', // leafy compost green
    '#d4a373', // cardboard tan
    '#e6ccb2', // light kraft carton
    '#ef4444', // red sachet / wrapper
    '#facc15', // yellow sachet / wrapper
    '#f97316', // orange plastic / crate
    '#94a3b8', // aluminum / scrap metal grey
    '#cbd5e1', // bright tin / foil
    '#f8fafc', // white plastic bag
    '#a855f7', // textile purple
    '#ec4899', // pink plastic / textile
  ];
  for (let i = 0; i < 2400; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const w = 4 + rand() * 13;
    const h = 3 + rand() * 8;
    const angle = rand() * Math.PI;
    const color = vibrantPalette[Math.floor(rand() * vibrantPalette.length)];
    drawWrappedRect(x, y, w, h, angle, color, 0.58 + rand() * 0.36);
  }

  // Layer 3: Crisp micro-crevice shadows & metallic glints for depth
  for (let i = 0; i < 1200; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const isShadow = rand() < 0.72;
    const color = isShadow ? '#3b2f26' : '#f1f5f9';
    drawWrappedRect(x, y, 2 + rand() * 6, 1.5 + rand() * 3, rand() * Math.PI, color, isShadow ? 0.34 : 0.45);
  }

  ctx.globalAlpha = 1;
  return finishTexture(canvas, true, 18, 18);
}

export function createProceduralTextures(): ProceduralTextureSet {
  const strata = createStrataTextures();
  const ground = createGroundTextures();
  const asphaltAlbedo = createAsphaltTexture();
  const corrugated = createCorrugatedTextures();
  const blueTarp = createBlueTarpTextures();
  const cardboardAlbedo = createCardboardTexture();
  const hazardStripeAlbedo = createHazardStripeTexture();
  const hlodTrashAlbedo = createHlodTrashTexture();

  const all: THREE.CanvasTexture[] = [
    strata.albedo,
    strata.bump,
    ground.albedo,
    ground.bump,
    asphaltAlbedo,
    corrugated.albedo,
    corrugated.bump,
    blueTarp.albedo,
    blueTarp.bump,
    cardboardAlbedo,
    hazardStripeAlbedo,
    hlodTrashAlbedo,
  ];

  return {
    strataAlbedo: strata.albedo,
    strataBump: strata.bump,
    groundAlbedo: ground.albedo,
    groundBump: ground.bump,
    asphaltAlbedo,
    corrugatedAlbedo: corrugated.albedo,
    corrugatedBump: corrugated.bump,
    blueTarpAlbedo: blueTarp.albedo,
    blueTarpBump: blueTarp.bump,
    cardboardAlbedo,
    hazardStripeAlbedo,
    hlodTrashAlbedo,
    dispose: () => {
      for (const tex of all) {
        tex.dispose();
      }
    },
  };
}
