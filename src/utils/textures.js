import * as THREE from 'three';
import { seededRandom } from './helpers.js';

// All textures are generated procedurally on canvases, so the game ships with
// no binary assets and loads instantly.

function canvas(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return [c, c.getContext('2d')];
}

function toTexture(c, { repeat = true, srgb = true, anisotropy = 4 } = {}) {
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

export function createTextures() {
  const T = {};

  // --- Sand ground ---
  {
    const size = 512;
    const [c, ctx] = canvas(size);
    const rnd = seededRandom(11);
    ctx.fillStyle = '#c9a874';
    ctx.fillRect(0, 0, size, size);
    blotches(ctx, size, rnd, 90, ['#b08c58', '#d8bb88', '#a98552', '#e0c696'], 30, 120, 0.12);
    speckle(ctx, size, rnd, 9000, ['#8d6c40', '#e8d3a8', '#9e7b4b', '#f1e2c0'], 0.6, 2.2);
    // wind ripples
    ctx.strokeStyle = 'rgba(120,90,50,0.08)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 40; i++) {
      const y = rnd() * size;
      ctx.beginPath();
      ctx.moveTo(0, y);
      for (let x = 0; x <= size; x += 16) ctx.lineTo(x, y + Math.sin(x * 0.03 + i) * 4);
      ctx.stroke();
    }
    T.sand = toTexture(c, { anisotropy: 8 });
  }

  // --- Plaster wall (with dirty lower band) ---
  {
    const size = 512;
    const [c, ctx] = canvas(size);
    const rnd = seededRandom(23);
    ctx.fillStyle = '#d6bf96';
    ctx.fillRect(0, 0, size, size);
    blotches(ctx, size, rnd, 70, ['#c4a979', '#e6d3ad', '#b89c6c'], 20, 110, 0.14);
    speckle(ctx, size, rnd, 5000, ['#a08458', '#efe0c0', '#8e744c'], 0.5, 1.8);
    // cracks
    ctx.strokeStyle = 'rgba(90,70,45,0.35)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 9; i++) {
      let x = rnd() * size;
      let y = rnd() * size;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let k = 0; k < 8; k++) {
        x += (rnd() - 0.5) * 30;
        y += rnd() * 18;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    // exposed bricks patches
    for (let i = 0; i < 4; i++) {
      const bx = rnd() * size;
      const by = rnd() * size;
      for (let r = 0; r < 3; r++) for (let k = 0; k < 3; k++) {
        if (rnd() < 0.35) continue;
        ctx.fillStyle = `rgba(${150 + rnd() * 30},${100 + rnd() * 20},${70},0.55)`;
        ctx.fillRect(bx + k * 26 + (r % 2) * 13, by + r * 12, 24, 10);
      }
    }
    T.plaster = toTexture(c, { anisotropy: 8 });
  }

  // --- Stone floor tiles ---
  {
    const size = 512;
    const [c, ctx] = canvas(size);
    const rnd = seededRandom(5);
    ctx.fillStyle = '#9d8e78';
    ctx.fillRect(0, 0, size, size);
    const n = 4;
    const s = size / n;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const v = 140 + rnd() * 40;
      ctx.fillStyle = `rgb(${v + 20},${v + 8},${v - 12})`;
      ctx.fillRect(x * s + 3, y * s + 3, s - 6, s - 6);
    }
    blotches(ctx, size, rnd, 40, ['#6f604c', '#cbbca0'], 20, 90, 0.12);
    speckle(ctx, size, rnd, 4000, ['#5e5140', '#d9ccb2'], 0.5, 1.6);
    T.tiles = toTexture(c, { anisotropy: 8 });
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
