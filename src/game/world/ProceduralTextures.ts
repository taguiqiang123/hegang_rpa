import * as THREE from 'three';

export interface BuildingTextureSet {
  brickMap: THREE.CanvasTexture;
  brickBump: THREE.CanvasTexture;
  brickEmissive: THREE.CanvasTexture;
  panelMap: THREE.CanvasTexture;
  panelBump: THREE.CanvasTexture;
  panelEmissive: THREE.CanvasTexture;
  shopMap: THREE.CanvasTexture;
  snowGroundMap: THREE.CanvasTexture;
  snowGroundBump: THREE.CanvasTexture;
  roadMap: THREE.CanvasTexture;
  roadBump: THREE.CanvasTexture;
  sidewalkMap: THREE.CanvasTexture;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function configureTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  isColor = true
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = 8;
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  return tex;
}

function buildFacadeSet(
  baseRGB: [number, number, number],
  mortarColor: string,
  rows: number,
  cols: number,
  isBrick: boolean
): {
  map: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
  emissive: THREE.CanvasTexture;
} {
  const size = 512;
  const [c, ctx] = makeCanvas(size, size);
  const [bc, bctx] = makeCanvas(size, size);
  const [ec, ectx] = makeCanvas(size, size);

  ctx.fillStyle = `rgb(${baseRGB[0]}, ${baseRGB[1]}, ${baseRGB[2]})`;
  ctx.fillRect(0, 0, size, size);

  bctx.fillStyle = '#a0a0a0';
  bctx.fillRect(0, 0, size, size);

  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, size, size);

  // Subtle vertical grime / weathering gradient from roof & ground snow splash
  const topGrad = ctx.createLinearGradient(0, 0, 0, size);
  topGrad.addColorStop(0, 'rgba(20, 24, 30, 0.25)');
  topGrad.addColorStop(0.18, 'rgba(0, 0, 0, 0.0)');
  topGrad.addColorStop(0.86, 'rgba(0, 0, 0, 0.05)');
  topGrad.addColorStop(1, 'rgba(215, 228, 240, 0.22)');
  ctx.fillStyle = topGrad;
  ctx.fillRect(0, 0, size, size);

  // Fine brick or concrete panel joints + bump relief
  if (isBrick) {
    const rowH = 10;
    const brickW = 24;
    for (let y = 0; y < size; y += rowH) {
      ctx.fillStyle = mortarColor;
      ctx.fillRect(0, y, size, 1.5);
      bctx.fillStyle = '#505050';
      bctx.fillRect(0, y, size, 2);

      const offset = ((y / rowH) % 2) * (brickW / 2);
      for (let x = offset; x < size; x += brickW) {
        const shade = (((x * 13 + y * 7) % 19) - 9) * 1.4;
        ctx.fillStyle = `rgb(${Math.min(255, Math.max(0, baseRGB[0] + shade))}, ${Math.min(
          255,
          Math.max(0, baseRGB[1] + shade * 0.6)
        )}, ${Math.min(255, Math.max(0, baseRGB[2] + shade * 0.5))})`;
        ctx.fillRect(x + 1, y + 1.5, brickW - 2, rowH - 2);

        ctx.fillStyle = mortarColor;
        ctx.fillRect(x, y, 1.5, rowH);
        bctx.fillStyle = '#555555';
        bctx.fillRect(x, y, 1.5, rowH);
      }
    }
  } else {
    // Concrete Soviet panel seams with texture grain
    for (let i = 0; i < 4500; i++) {
      const px = (i * 197) % size;
      const py = (i * 311) % size;
      const v = i % 2 === 0 ? 'rgba(0,0,0,0.045)' : 'rgba(255,255,255,0.04)';
      ctx.fillStyle = v;
      ctx.fillRect(px, py, 2, 2);
      bctx.fillStyle = i % 2 === 0 ? '#929292' : '#adadad';
      bctx.fillRect(px, py, 2, 2);
    }
    const stepY = size / rows;
    const stepX = size / cols;
    ctx.strokeStyle = mortarColor;
    ctx.lineWidth = 3;
    bctx.strokeStyle = '#383838';
    bctx.lineWidth = 4;
    for (let y = 0; y <= size; y += stepY) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size, y);
      ctx.stroke();
      bctx.beginPath();
      bctx.moveTo(0, y);
      bctx.lineTo(size, y);
      bctx.stroke();
    }
    for (let x = 0; x <= size; x += stepX) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, size);
      ctx.stroke();
      bctx.beginPath();
      bctx.moveTo(x, 0);
      bctx.lineTo(x, size);
      bctx.stroke();
    }
  }

  // Realistic recessed windows with sills, blinds/curtains, snow ledges & night glow
  const cellW = size / cols;
  const cellH = size / rows;
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const wx = col * cellW + cellW * 0.20;
      const wy = r * cellH + cellH * 0.20;
      const ww = cellW * 0.60;
      const wh = cellH * 0.56;

      // Deep outer concrete window recess
      ctx.fillStyle = 'rgba(20, 24, 30, 0.72)';
      ctx.fillRect(wx - 4, wy - 4, ww + 8, wh + 8);
      bctx.fillStyle = '#252525';
      bctx.fillRect(wx - 3, wy - 3, ww + 6, wh + 6);

      // White plastic/steel window frame
      ctx.fillStyle = '#bfc8d2';
      ctx.fillRect(wx, wy, ww, wh);

      const seed = (r * 19 + col * 37) % 11;
      const isLit = seed < 5;

      // Window glass gradient
      const glassGrad = ctx.createLinearGradient(wx, wy, wx, wy + wh);
      if (isLit) {
        glassGrad.addColorStop(0, '#5a6e82');
        glassGrad.addColorStop(1, '#364654');
      } else {
        glassGrad.addColorStop(0, '#1e2b38');
        glassGrad.addColorStop(1, '#121b24');
      }
      ctx.fillStyle = glassGrad;
      ctx.fillRect(wx + 3, wy + 3, ww - 6, wh - 6);

      // Emissive warm interior lighting with curtain pattern
      if (isLit) {
        const warm = seed === 0 ? '#ffd889' : seed === 1 ? '#ffb866' : seed === 2 ? '#ffe9ba' : '#a8d8ff';
        const eg = ectx.createLinearGradient(wx, wy, wx, wy + wh);
        eg.addColorStop(0, warm);
        eg.addColorStop(1, '#7a5228');
        ectx.fillStyle = eg;
        ectx.fillRect(wx + 4, wy + 4, ww - 8, wh - 8);

        // Curtain silhouette on one side
        ectx.fillStyle = 'rgba(18, 12, 8, 0.55)';
        ectx.fillRect(wx + 4, wy + 4, (ww - 8) * 0.28, wh - 8);
      }

      // Mullion dividers
      ctx.fillStyle = '#c8d0d8';
      ctx.fillRect(wx + ww * 0.5 - 1.5, wy, 3, wh);
      ctx.fillRect(wx, wy + wh * 0.35, ww, 2.5);
      ectx.fillStyle = '#000000';
      ectx.fillRect(wx + ww * 0.5 - 1.5, wy, 3, wh);
      ectx.fillRect(wx, wy + wh * 0.35, ww, 2.5);

      // Snow-topped concrete windowsill
      ctx.fillStyle = '#9aa4ae';
      ctx.fillRect(wx - 5, wy + wh + 1, ww + 10, 6);
      ctx.fillStyle = '#e8f1f8';
      ctx.fillRect(wx - 5, wy + wh - 1, ww + 10, 3);
      bctx.fillStyle = '#f0f0f0';
      bctx.fillRect(wx - 5, wy + wh, ww + 10, 6);

      // Air-conditioner outdoor unit next to some windows
      if ((r + col) % 3 === 1 && r > 0 && r < rows - 1) {
        const acX = wx + ww + 4;
        const acY = wy + wh * 0.45;
        if (acX + 18 < (col + 1) * cellW) {
          ctx.fillStyle = '#cdd3d8';
          ctx.fillRect(acX, acY, 16, 12);
          ctx.fillStyle = '#333940';
          ctx.beginPath();
          ctx.arc(acX + 6, acY + 6, 4, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  return {
    map: configureTexture(c, 1, 1, true),
    bump: configureTexture(bc, 1, 1, false),
    emissive: configureTexture(ec, 1, 1, true),
  };
}

/** Generates the procedural facade, dry road, sidewalk, and terrain texture set. */
export function createBuildingTextures(): BuildingTextureSet {
  const brick = buildFacadeSet([136, 67, 56], 'rgba(42, 24, 20, 0.55)', 6, 4, true);
  const panel = buildFacadeSet([138, 144, 150], 'rgba(45, 50, 56, 0.65)', 6, 4, false);

  // Realistic ground-floor commercial shopfront texture (512x256)
  const [sc, sctx] = makeCanvas(512, 256);
  sctx.fillStyle = '#4f5660';
  sctx.fillRect(0, 0, 512, 256);
  // Tile cladding joints
  sctx.strokeStyle = 'rgba(20, 25, 32, 0.4)';
  sctx.lineWidth = 2;
  for (let x = 0; x < 512; x += 64) {
    sctx.beginPath();
    sctx.moveTo(x, 0);
    sctx.lineTo(x, 256);
    sctx.stroke();
  }
  for (let y = 0; y < 256; y += 48) {
    sctx.beginPath();
    sctx.moveTo(0, y);
    sctx.lineTo(512, y);
    sctx.stroke();
  }
  // Shop display windows with warm interior glow
  for (const gx of [36, 200]) {
    sctx.fillStyle = '#1d2530';
    sctx.fillRect(gx - 4, 70, 148, 140);
    const wg = sctx.createLinearGradient(gx, 74, gx, 206);
    wg.addColorStop(0, '#a3d1ea');
    wg.addColorStop(0.5, '#5b8ba8');
    wg.addColorStop(1, '#e8b976');
    sctx.fillStyle = wg;
    sctx.fillRect(gx, 74, 140, 132);
  }
  // Entrance glass door with push bar & winter plastic curtain strip (东北门帘!)
  sctx.fillStyle = '#20262e';
  sctx.fillRect(368, 64, 108, 186);
  sctx.fillStyle = '#8cc2de';
  sctx.fillRect(378, 74, 88, 166);
  sctx.fillStyle = 'rgba(235, 245, 255, 0.45)';
  for (let sx = 382; sx < 462; sx += 14) {
    sctx.fillRect(sx, 78, 11, 158);
  }
  // Snow bank along building base
  sctx.fillStyle = '#dce8f4';
  sctx.fillRect(0, 238, 512, 18);

  // High-res snow terrain texture + bump map (512x512, smooth organic snowdrifts without circle artifacts)
  const [gc, gctx] = makeCanvas(512, 512);
  const [gbc, gbctx] = makeCanvas(512, 512);
  const gImg = gctx.createImageData(512, 512);
  const gbImg = gbctx.createImageData(512, 512);
  const gData = gImg.data;
  const gbData = gbImg.data;

  // Seamless periodic multi-octave snowdrift noise
  const tau = Math.PI * 2;
  for (let y = 0; y < 512; y++) {
    const ny = (y / 512) * tau;
    for (let x = 0; x < 512; x++) {
      const nx = (x / 512) * tau;
      const drift =
        Math.sin(nx * 2 + Math.cos(ny * 2)) * 0.45 +
        Math.cos(ny * 3 - Math.sin(nx * 2)) * 0.3 +
        Math.sin(nx * 7 + ny * 5) * 0.15;
      const grain = (Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1;
      const sparkle = (grain > 0.92 ? 10 : 0) + (grain - 0.5) * 8;
      const h = 0.5 + drift * 0.35;

      const idx = (y * 512 + x) * 4;
      gData[idx + 0] = Math.min(255, Math.max(0, 212 + h * 26 + sparkle));
      gData[idx + 1] = Math.min(255, Math.max(0, 224 + h * 22 + sparkle));
      gData[idx + 2] = Math.min(255, Math.max(0, 236 + h * 16 + sparkle));
      gData[idx + 3] = 255;

      const bVal = Math.min(255, Math.max(0, 128 + drift * 55 + (grain - 0.5) * 18));
      gbData[idx + 0] = bVal;
      gbData[idx + 1] = bVal;
      gbData[idx + 2] = bVal;
      gbData[idx + 3] = 255;
    }
  }
  gctx.putImageData(gImg, 0, 0);
  gbctx.putImageData(gbImg, 0, 0);

  // Realistic winter asphalt road texture + aggregate bump (256x512)
  const [rc, rctx] = makeCanvas(256, 512);
  const [rbc, rbctx] = makeCanvas(256, 512);
  rctx.fillStyle = '#2b3038';
  rctx.fillRect(0, 0, 256, 512);
  rbctx.fillStyle = '#707070';
  rbctx.fillRect(0, 0, 256, 512);

  // Subtle darker tire-polished tracks in both lanes
  const trackGrad = rctx.createLinearGradient(0, 0, 256, 0);
  trackGrad.addColorStop(0, 'rgba(212,226,238,0.88)');
  trackGrad.addColorStop(0.06, 'rgba(42,46,54,0.2)');
  trackGrad.addColorStop(0.28, 'rgba(20,23,28,0.48)');
  trackGrad.addColorStop(0.5, 'rgba(54,60,68,0.2)');
  trackGrad.addColorStop(0.72, 'rgba(20,23,28,0.48)');
  trackGrad.addColorStop(0.94, 'rgba(42,46,54,0.2)');
  trackGrad.addColorStop(1, 'rgba(212,226,238,0.88)');
  rctx.fillStyle = trackGrad;
  rctx.fillRect(0, 0, 256, 512);

  // Organic non-repeating pseudo-random asphalt grain
  let seed = 1337;
  const rand = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 12000; i++) {
    const x = Math.floor(rand() * 256);
    const y = Math.floor(rand() * 512);
    const light = rand() > 0.5;
    rctx.fillStyle = light ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.075)';
    rctx.fillRect(x, y, 2, 2);
    rbctx.fillStyle = light ? '#9a9a9a' : '#4a4a4a';
    rbctx.fillRect(x, y, 2, 2);
  }

  // Edge white lines + double/dashed yellow center line
  rctx.fillStyle = 'rgba(224, 232, 238, 0.8)';
  rctx.fillRect(16, 0, 4, 512);
  rctx.fillRect(236, 0, 4, 512);

  rctx.fillStyle = '#e5b935';
  for (let y = 12; y < 512; y += 112) {
    rctx.fillRect(123, y, 4, 26);
    rctx.fillRect(129, y, 4, 26);
  }

  // Sidewalk brick paving texture (256x256)
  const [swc, swctx] = makeCanvas(256, 256);
  swctx.fillStyle = '#8b949e';
  swctx.fillRect(0, 0, 256, 256);
  swctx.strokeStyle = 'rgba(40, 46, 54, 0.35)';
  swctx.lineWidth = 2;
  for (let y = 0; y < 256; y += 32) {
    for (let x = ((y / 32) % 2) * 16; x < 256; x += 32) {
      swctx.strokeRect(x, y, 32, 32);
    }
  }
  for (let i = 0; i < 600; i++) {
    swctx.fillStyle = i % 2 === 0 ? 'rgba(235,245,255,0.22)' : 'rgba(0,0,0,0.05)';
    swctx.fillRect((i * 53) % 256, (i * 97) % 256, 5, 5);
  }

  return {
    brickMap: brick.map,
    brickBump: brick.bump,
    brickEmissive: brick.emissive,
    panelMap: panel.map,
    panelBump: panel.bump,
    panelEmissive: panel.emissive,
    shopMap: configureTexture(sc, 1, 1, true),
    snowGroundMap: configureTexture(gc, 42, 42, true),
    snowGroundBump: configureTexture(gbc, 42, 42, false),
    roadMap: configureTexture(rc, 1, 20, true),
    roadBump: configureTexture(rbc, 1, 20, false),
    sidewalkMap: configureTexture(swc, 2, 40, true),
  };
}

export function createSignTexture(text: string, bgColor: string, textColor = '#fff7d6'): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(768, 192);
  const grad = ctx.createLinearGradient(0, 0, 0, 192);
  grad.addColorStop(0, bgColor);
  grad.addColorStop(1, '#12151e');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 768, 192);

  ctx.strokeStyle = '#ffdf73';
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, 748, 172);

  ctx.fillStyle = textColor;
  ctx.font = 'bold 58px "Microsoft YaHei", "PingFang SC", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = '#000000';
  ctx.shadowBlur = 10;
  ctx.fillText(text, 384, 98);

  return configureTexture(c, 1, 1, true);
}
