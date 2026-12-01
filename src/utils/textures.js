import * as THREE from 'three';
import { seededRandom } from './helpers.js';

// All textures are generated procedurally on canvases, so the game ships with
// no binary assets and loads instantly.

function canvas(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return [c, c.getContext('2d')];
}

let MAX_ANISO = 8;

function toTexture(c, { repeat = true, srgb = true, anisotropy = MAX_ANISO } = {}) {
  const tex = new THREE.CanvasTexture(c);
  if (repeat) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  return tex;
}

function speckle(ctx, size, rnd, count, colors, minR = 0.5, maxR = 2) {
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = colors[Math.floor(rnd() * colors.length)];
    const r = minR + rnd() * (maxR - minR);
    ctx.globalAlpha = 0.15 + rnd() * 0.35;
    ctx.fillRect(rnd() * size, rnd() * size, r, r);
  }
  ctx.globalAlpha = 1;
}

/** Soft blotchy value noise painted with big translucent circles. */
function blotches(ctx, size, rnd, count, colors, minR, maxR, alpha = 0.08) {
  for (let i = 0; i < count; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const r = minR + rnd() * (maxR - minR);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const col = colors[Math.floor(rnd() * colors.length)];
    g.addColorStop(0, col);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = alpha;
    ctx.fillStyle = g;
    // draw wrapped so the texture tiles seamlessly
    for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) {
      if (x + ox + r < 0 || x + ox - r > size || y + oy + r < 0 || y + oy - r > size) continue;
      ctx.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
    }
  }
  ctx.globalAlpha = 1;
}

/**
 * Derive a tangent-space normal map from a texture's luminance (darker = lower).
 * Cracks, grout, plank gaps and sand grain then catch the sun like real relief.
 */
function normalMap(src, strength = 3, blur = 1) {
  const w = src.width, h = src.height;
  const pad = 8;
  // draw wrapped so the blur and gradients tile seamlessly
  const big = document.createElement('canvas');
  big.width = w + pad * 2;
  big.height = h + pad * 2;
  const bctx = big.getContext('2d');
  if (blur > 0) bctx.filter = `blur(${blur}px)`;
  for (const ox of [-w, 0, w]) for (const oy of [-h, 0, h]) bctx.drawImage(src, pad + ox, pad + oy);
  const data = bctx.getImageData(pad, pad, w, h).data;
  const lum = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) lum[i] = (data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114) / 255;
  const [c, ctx] = canvas(w);
  const out = ctx.createImageData(w, h);
  const o = out.data;
  for (let y = 0; y < h; y++) {
    const yu = ((y - 1 + h) % h) * w, yd = ((y + 1) % h) * w, yr = y * w;
    for (let x = 0; x < w; x++) {
      const xl = (x - 1 + w) % w, xr = (x + 1) % w;
      const dx = (lum[yr + xr] - lum[yr + xl]) * strength;
      const dy = (lum[yu + x] - lum[yd + x]) * strength; // +v is up in the image
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const i = (yr + x) * 4;
      o[i] = (-dx * inv * 0.5 + 0.5) * 255;
      o[i + 1] = (-dy * inv * 0.5 + 0.5) * 255;
      o[i + 2] = (inv * 0.5 + 0.5) * 255;
      o[i + 3] = 255;
    }
  }
  ctx.putImageData(out, 0, 0);
  return toTexture(c, { srgb: false });
}

/** Horizontal alpha ramp (opaque at u=0) used for contact shadows and wall grime. */
function ramp(color, power) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 4;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(128, 4);
  const [r, g, b] = color;
  for (let x = 0; x < 128; x++) {
    const a = Math.pow(1 - x / 127, power) * 255;
    for (let y = 0; y < 4; y++) {
      const i = (y * 128 + x) * 4;
      img.data[i] = r; img.data[i + 1] = g; img.data[i + 2] = b; img.data[i + 3] = a;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createTextures(maxAnisotropy = 8) {
  MAX_ANISO = Math.min(16, maxAnisotropy);
  const T = {};

  // --- Sand ground ---
  {
    const size = 1024;
    const [c, ctx] = canvas(size);
    const rnd = seededRandom(11);
    ctx.fillStyle = '#c9a874';
    ctx.fillRect(0, 0, size, size);
    blotches(ctx, size, rnd, 120, ['#b08c58', '#d8bb88', '#a98552', '#e0c696'], 60, 240, 0.12);
    speckle(ctx, size, rnd, 42000, ['#8d6c40', '#e8d3a8', '#9e7b4b', '#f1e2c0'], 0.8, 3);
    // pebbles
    for (let i = 0; i < 260; i++) {
      const x = rnd() * size, y = rnd() * size, r = 1.5 + rnd() * 3.5;
      ctx.fillStyle = `rgba(${90 + rnd() * 60},${75 + rnd() * 40},${50 + rnd() * 30},0.8)`;
      ctx.beginPath(); ctx.ellipse(x, y, r, r * (0.6 + rnd() * 0.4), rnd() * 3, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,240,210,0.35)';
      ctx.beginPath(); ctx.ellipse(x - r * 0.25, y - r * 0.3, r * 0.45, r * 0.3, 0, 0, Math.PI * 2); ctx.fill();
    }
    // wind ripples
    ctx.lineWidth = 3;
    for (let i = 0; i < 70; i++) {
      const y = rnd() * size;
      ctx.strokeStyle = `rgba(110,80,45,${0.05 + rnd() * 0.07})`;
      ctx.beginPath();
      ctx.moveTo(0, y);
      for (let x = 0; x <= size; x += 16) ctx.lineTo(x, y + Math.sin(x * 0.015 + i) * 8);
      ctx.stroke();
    }
    T.sand = toTexture(c);
    T.sandN = normalMap(c, 4, 1.2);
  }

  // --- Plaster wall (with dirty lower band) ---
  {
    const size = 1024;
    const [c, ctx] = canvas(size);
    const rnd = seededRandom(23);
    ctx.fillStyle = '#d6bf96';
    ctx.fillRect(0, 0, size, size);
    blotches(ctx, size, rnd, 110, ['#c9ae7f', '#e6d3ad', '#c0a474'], 40, 220, 0.08);
    blotches(ctx, size, rnd, 25, ['#a3875d'], 30, 120, 0.06);
    speckle(ctx, size, rnd, 26000, ['#a08458', '#efe0c0', '#8e744c'], 0.7, 2.6);
    // trowel strokes
    for (let i = 0; i < 160; i++) {
      ctx.fillStyle = rnd() < 0.5 ? 'rgba(255,245,225,0.06)' : 'rgba(120,95,60,0.05)';
      ctx.beginPath();
      ctx.ellipse(rnd() * size, rnd() * size, 20 + rnd() * 60, 6 + rnd() * 14, rnd() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
    // cracks
    ctx.strokeStyle = 'rgba(90,70,45,0.45)';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 16; i++) {
      let x = rnd() * size;
      let y = rnd() * size;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let k = 0; k < 8; k++) {
        x += (rnd() - 0.5) * 50;
        y += rnd() * 30;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    // exposed bricks patches
    // one spot per tile (8m of wall) where the plaster has fallen off, showing real-scale bricks
    {
      const bx = 200 + rnd() * 500;
      const by = 250 + rnd() * 400;
      const cols = 4 + Math.floor(rnd() * 3), rows = 4 + Math.floor(rnd() * 3);
      ctx.fillStyle = 'rgba(95,72,48,0.4)';
      ctx.beginPath();
      ctx.ellipse(bx + cols * 13, by + rows * 6, cols * 16, rows * 9, rnd() * 0.4, 0, Math.PI * 2);
      ctx.fill();
      for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) {
        // ragged outline: skip bricks towards the corners
        const ex = Math.abs(k - (cols - 1) / 2) / cols, ey = Math.abs(r - (rows - 1) / 2) / rows;
        if (ex + ey > 0.55 + rnd() * 0.25) continue;
        const v = rnd() * 25;
        ctx.fillStyle = `rgba(${150 + v},${108 + v * 0.6},${78 + v * 0.3},0.85)`;
        ctx.fillRect(bx + k * 26 + (r % 2) * 13, by + r * 12, 24, 10);
      }
    }
    T.plaster = toTexture(c);
    T.plasterN = normalMap(c, 5, 0.8);
  }

  // --- Stone floor tiles ---
  {
    const size = 1024;
    const [c, ctx] = canvas(size);
    const rnd = seededRandom(5);
    ctx.fillStyle = '#7d705e';
    ctx.fillRect(0, 0, size, size);
    const n = 4;
    const s = size / n;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const v = 140 + rnd() * 40;
      ctx.fillStyle = `rgb(${v + 20},${v + 8},${v - 12})`;
      ctx.fillRect(x * s + 5, y * s + 5, s - 10, s - 10);
      // worn bevel
      ctx.fillStyle = 'rgba(255,250,235,0.12)';
      ctx.fillRect(x * s + 5, y * s + 5, s - 10, 4);
      ctx.fillStyle = 'rgba(40,30,20,0.15)';
      ctx.fillRect(x * s + 5, y * s + s - 9, s - 10, 4);
      // occasional crack / chip
      if (rnd() < 0.3) {
        ctx.strokeStyle = 'rgba(60,50,40,0.6)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        let cx = x * s + rnd() * s, cy = y * s + 5;
        ctx.moveTo(cx, cy);
        for (let k = 0; k < 6; k++) { cx += (rnd() - 0.5) * 40; cy += s / 7; ctx.lineTo(cx, cy); }
        ctx.stroke();
      }
    }
    blotches(ctx, size, rnd, 60, ['#6f604c', '#cbbca0'], 40, 180, 0.12);
    speckle(ctx, size, rnd, 18000, ['#5e5140', '#d9ccb2'], 0.6, 2.2);
    T.tiles = toTexture(c);
    T.tilesN = normalMap(c, 5, 1);
  }

  // --- Wooden crate ---
  {
    const size = 256;
    const [c, ctx] = canvas(size);
    const rnd = seededRandom(7);
    ctx.fillStyle = '#8a6236';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 8; i++) {
      const y = i * 32;
      const v = 120 + rnd() * 40;
      ctx.fillStyle = `rgb(${v},${v * 0.72},${v * 0.42})`;
      ctx.fillRect(0, y + 1, size, 30);
      ctx.strokeStyle = 'rgba(60,35,15,0.35)';
      for (let k = 0; k < 6; k++) {
        ctx.beginPath();
        const yy = y + 4 + rnd() * 24;
        ctx.moveTo(0, yy);
        ctx.bezierCurveTo(size * 0.3, yy + rnd() * 4 - 2, size * 0.6, yy + rnd() * 4 - 2, size, yy);
        ctx.stroke();
      }
    }
    // frame
    ctx.fillStyle = '#6b4724';
    ctx.fillRect(0, 0, size, 22);
    ctx.fillRect(0, size - 22, size, 22);
    ctx.fillRect(0, 0, 22, size);
    ctx.fillRect(size - 22, 0, 22, size);
    ctx.save();
    ctx.translate(size / 2, size / 2);
    ctx.rotate(Math.PI / 4);
    ctx.fillRect(-size * 0.7, -11, size * 1.4, 22);
    ctx.restore();
    ctx.fillStyle = '#2d2a26';
    for (const [x, y] of [[11, 11], [size - 11, 11], [11, size - 11], [size - 11, size - 11]]) {
      ctx.beginPath();
      ctx.arc(x, y, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    speckle(ctx, size, rnd, 1500, ['#3e2a14', '#b48a5a'], 0.5, 1.5);
    T.crate = toTexture(c, { repeat: false });
    T.crateN = normalMap(c, 4, 0.6);
  }

  // --- Concrete (roofs, ledges, tunnel) ---
  {
    const size = 256;
    const [c, ctx] = canvas(size);
    const rnd = seededRandom(19);
    ctx.fillStyle = '#8c8984';
    ctx.fillRect(0, 0, size, size);
    blotches(ctx, size, rnd, 50, ['#6f6c68', '#a7a39c', '#5f5a52'], 10, 70, 0.16);
    speckle(ctx, size, rnd, 5000, ['#4c4944', '#bdb8af'], 0.5, 1.6);
    ctx.strokeStyle = 'rgba(40,40,40,0.35)';
    ctx.strokeRect(0.5, 0.5, size - 1, size - 1);
    T.concrete = toTexture(c);
    T.concreteN = normalMap(c, 3, 1);
  }

  // --- Painted metal (doors, barrels) ---
  {
    const size = 128;
    const [c, ctx] = canvas(size);
    const rnd = seededRandom(31);
    ctx.fillStyle = '#4f6b5d';
    ctx.fillRect(0, 0, size, size);
    blotches(ctx, size, rnd, 30, ['#3a4d42', '#7b8d78', '#8b6a48'], 6, 30, 0.25);
    speckle(ctx, size, rnd, 1500, ['#2a3530', '#9aa995', '#8e5d33'], 0.5, 1.8);
    T.metal = toTexture(c);
    T.metalN = normalMap(c, 2, 1);
  }

  // --- Wood planks (doors) ---
  {
    const size = 128;
    const [c, ctx] = canvas(size);
    const rnd = seededRandom(37);
    for (let i = 0; i < 6; i++) {
      const v = 95 + rnd() * 35;
      ctx.fillStyle = `rgb(${v},${v * 0.66},${v * 0.4})`;
      ctx.fillRect(i * (size / 6), 0, size / 6 - 2, size);
    }
    speckle(ctx, size, rnd, 900, ['#3a2410', '#b48a5a'], 0.5, 1.5);
    T.wood = toTexture(c);
    T.woodN = normalMap(c, 3, 0.6);
  }

  // --- Bullet hole decal ---
  {
    const size = 64;
    const [c, ctx] = canvas(size);
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 30);
    g.addColorStop(0, 'rgba(10,8,6,1)');
    g.addColorStop(0.18, 'rgba(25,20,15,0.95)');
    g.addColorStop(0.32, 'rgba(60,50,40,0.6)');
    g.addColorStop(1, 'rgba(60,50,40,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    T.bulletHole = toTexture(c, { repeat: false });
  }

  // --- Soft particle sprite ---
  {
    const size = 64;
    const [c, ctx] = canvas(size);
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.4, 'rgba(255,255,255,0.5)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    T.particle = toTexture(c, { repeat: false, srgb: false });
  }

  // --- Muzzle flash star ---
  {
    const size = 128;
    const [c, ctx] = canvas(size);
    ctx.translate(64, 64);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 60);
    g.addColorStop(0, 'rgba(255,255,230,1)');
    g.addColorStop(0.25, 'rgba(255,210,110,0.9)');
    g.addColorStop(0.6, 'rgba(255,140,40,0.35)');
    g.addColorStop(1, 'rgba(255,100,20,0)');
    ctx.fillStyle = g;
    for (let i = 0; i < 6; i++) {
      ctx.rotate(Math.PI / 3);
      ctx.beginPath();
      ctx.moveTo(-9, 0);
      ctx.lineTo(0, -62);
      ctx.lineTo(9, 0);
      ctx.closePath();
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(0, 0, 26, 0, Math.PI * 2);
    ctx.fill();
    T.flash = toTexture(c, { repeat: false });
  }

  // --- Cloth awning stripes ---
  {
    const size = 128;
    const [c, ctx] = canvas(size);
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = i % 2 ? '#b8452e' : '#e9dcc0';
      ctx.fillRect(i * 16, 0, 16, size);
    }
    const rnd = seededRandom(3);
    speckle(ctx, size, rnd, 800, ['#5a3a20', '#ffffff'], 0.5, 1.5);
    T.awning = toTexture(c);
  }

  // --- Contact shadow / grime ramps ---
  T.aoRamp = ramp([0, 0, 0], 1.8);
  T.grimeRamp = ramp([58, 42, 24], 1.4);
  {
    const size = 64;
    const [c, ctx] = canvas(size);
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(0,0,0,1)');
    g.addColorStop(0.55, 'rgba(0,0,0,0.6)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    T.aoBlob = toTexture(c, { repeat: false });
  }
  {
    const size = 128;
    const [c, ctx] = canvas(size);
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.45)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    T.lightPool = toTexture(c, { repeat: false });
  }

  // --- Site letter decals (painted on walls/floor) ---
  T.siteA = letterTexture('A');
  T.siteB = letterTexture('B');
  return T;
}

function letterTexture(letter) {
  const size = 256;
  const [c, ctx] = canvas(size);
  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = 'rgba(220, 60, 40, 0.85)';
  ctx.font = 'bold 200px Rajdhani, Impact, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(letter, size / 2, size / 2 + 10);
  // weathering
  const rnd = seededRandom(letter.charCodeAt(0));
  ctx.globalCompositeOperation = 'destination-out';
  speckle(ctx, size, rnd, 2500, ['#000'], 1, 4);
  ctx.globalCompositeOperation = 'source-over';
  return toTexture(c, { repeat: false });
}
