/** Procedural CanvasTextures — the game ships zero image assets. */
import * as THREE from 'three';
import { mulberry32 } from '../../core/math';
import type { RoadStyle, SurfaceKind } from '../maps/types';

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function finish(c: HTMLCanvasElement, srgb = true, repeat = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

/** Road texture: U across the road (0..1), V along it (tiles every ~16 m). */
export function roadTexture(style: RoadStyle, kind: SurfaceKind): THREE.CanvasTexture {
  const W = 256;
  const H = 512;
  const [c, g] = canvas(W, H);
  const rng = mulberry32(42);
  g.fillStyle = style.base;
  g.fillRect(0, 0, W, H);
  // Grain / stones.
  const speck = kind === 'tarmac' || kind === 'asphalt' ? 9000 : 6000;
  for (let i = 0; i < speck; i++) {
    g.globalAlpha = 0.15 + rng() * 0.35;
    g.fillStyle = rng() > 0.5 ? style.grain : 'rgba(0,0,0,0.6)';
    const s = kind === 'gravel' || kind === 'dirt' ? 1 + rng() * 2.5 : 0.8 + rng() * 1.2;
    g.fillRect(rng() * W, rng() * H, s, s);
  }
  g.globalAlpha = 1;
  // Racing line wear / tyre tracks.
  const tracks = kind === 'tarmac' || kind === 'asphalt' ? 'rgba(0,0,0,0.18)' : kind === 'snow' ? 'rgba(90,110,140,0.35)' : 'rgba(0,0,0,0.22)';
  for (const u of [0.3, 0.38, 0.62, 0.7]) {
    const grad = g.createLinearGradient((u - 0.05) * W, 0, (u + 0.05) * W, 0);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(0.5, tracks);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect((u - 0.05) * W, 0, 0.1 * W, H);
  }
  // Loose edges blend toward the shoulder.
  if (kind !== 'tarmac' && kind !== 'asphalt') {
    for (const side of [0, 1]) {
      const grad = g.createLinearGradient(side ? W : 0, 0, side ? W * 0.85 : W * 0.15, 0);
      grad.addColorStop(0, kind === 'snow' ? 'rgba(255,255,255,0.9)' : 'rgba(80,70,50,0.6)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grad;
      g.fillRect(side ? W * 0.85 : 0, 0, W * 0.15, H);
    }
  }
  if (style.edgeLine) {
    g.fillStyle = style.edgeLine;
    g.fillRect(W * 0.04, 0, W * 0.022, H);
    g.fillRect(W * 0.938, 0, W * 0.022, H);
  }
  if (style.centerLine) {
    g.fillStyle = style.centerLine;
    if (style.dashed) {
      for (let y = 0; y < H; y += 128) g.fillRect(W * 0.49, y, W * 0.02, 64);
    } else {
      g.fillRect(W * 0.478, 0, W * 0.014, H);
      g.fillRect(W * 0.508, 0, W * 0.014, H);
    }
  }
  return finish(c);
}

/** Greyscale detail texture multiplied over terrain vertex colours. */
export function detailTexture(seed = 7): THREE.CanvasTexture {
  const S = 256;
  const [c, g] = canvas(S, S);
  const img = g.createImageData(S, S);
  const rng = mulberry32(seed);
  for (let i = 0; i < S * S; i++) {
    const v = 200 + rng() * 55;
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  // Soft blotches for macro variation.
  for (let i = 0; i < 60; i++) {
    const x = rng() * S;
    const y = rng() * S;
    const r = 8 + rng() * 30;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    const dark = rng() > 0.5;
    grad.addColorStop(0, dark ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.12)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  return finish(c, false);
}

/** Building facade with lit windows (emissive map for night city). */
export function windowsTexture(seed: number, night: boolean): { map: THREE.CanvasTexture; emissive: THREE.CanvasTexture } {
  const W = 128;
  const H = 256;
  const [c, g] = canvas(W, H);
  const [ce, ge] = canvas(W, H);
  const rng = mulberry32(seed);
  g.fillStyle = night ? '#1b1c26' : '#9aa3ad';
  g.fillRect(0, 0, W, H);
  ge.fillStyle = '#000';
  ge.fillRect(0, 0, W, H);
  const warm = ['#ffd48a', '#ffe9c2', '#9bd8ff', '#ffb2e6'];
  for (let y = 6; y < H - 6; y += 12) {
    for (let x = 6; x < W - 6; x += 10) {
      const lit = rng() < (night ? 0.42 : 0);
      g.fillStyle = night ? '#0d0e14' : '#4b5b6b';
      g.fillRect(x, y, 6, 8);
      if (lit) {
        ge.fillStyle = warm[Math.floor(rng() * warm.length)];
        ge.globalAlpha = 0.5 + rng() * 0.5;
        ge.fillRect(x, y, 6, 8);
      }
    }
  }
  return { map: finish(c), emissive: finish(ce) };
}

/** Glowing text banner (start gantry, neon signs). */
export function bannerTexture(text: string, from: string, to: string, w = 1024, h = 160): THREE.CanvasTexture {
  const [c, g] = canvas(w, h);
  const grad = g.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0, from);
  grad.addColorStop(1, to);
  g.fillStyle = '#05060a';
  g.fillRect(0, 0, w, h);
  g.fillStyle = grad;
  g.fillRect(0, h - 10, w, 10);
  g.fillRect(0, 0, w, 6);
  g.font = `italic 900 ${Math.round(h * 0.55)}px system-ui, -apple-system, "Segoe UI", sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.shadowColor = to;
  g.shadowBlur = 24;
  g.fillStyle = grad;
  g.fillText(text, w / 2, h / 2 + 2);
  return finish(c, true, false);
}

/** Soft round sprite for particles. */
export function softDot(): THREE.CanvasTexture {
  const S = 64;
  const [c, g] = canvas(S, S);
  const grad = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.4, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, S, S);
  return finish(c, true, false);
}

/** Chevron arrow sign for tight corners. */
export function chevronTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(128, 64);
  g.fillStyle = '#111';
  g.fillRect(0, 0, 128, 64);
  g.fillStyle = '#ffd400';
  for (let i = 0; i < 3; i++) {
    const x = 14 + i * 36;
    g.beginPath();
    g.moveTo(x, 8);
    g.lineTo(x + 22, 32);
    g.lineTo(x, 56);
    g.lineTo(x + 12, 56);
    g.lineTo(x + 34, 32);
    g.lineTo(x + 12, 8);
    g.closePath();
    g.fill();
  }
  return finish(c, true, false);
}
