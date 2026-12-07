/**
 * Fabric patterns for garments: a small array texture of greyscale masks (0 = primary colour,
 * 1 = secondary colour) sampled by the character shader in rest-pose space, so printed cloth
 * — ankara wax prints, adire, kente blocks, stripes, gingham, plaid, polka dots — wraps the body
 * and bends with it without any UV authoring. Patterns are drawn once with the 2D canvas API.
 */
import * as THREE from 'three';

export const PATTERNS = ['none', 'stripes', 'pinstripe', 'gingham', 'polka', 'plaid', 'ankara-circles', 'ankara-diamonds', 'kente', 'adire', 'chevron', 'floral', 'dashiki', 'hoops'] as const;
export type PatternId = (typeof PATTERNS)[number];
export const PATTERN_SIZE = 64;
export const patternIndex = (id: PatternId | undefined): number => (id ? Math.max(0, PATTERNS.indexOf(id)) : 0);

type Ctx = CanvasRenderingContext2D;
const S = PATTERN_SIZE;

function drawPattern(ctx: Ctx, id: PatternId) {
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, S, S); ctx.fillStyle = '#fff';
  const dot = (x: number, y: number, r: number) => { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); };
  const ring = (x: number, y: number, r: number, w: number) => { ctx.lineWidth = w; ctx.strokeStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke(); };
  switch (id) {
    case 'stripes': for (let y = 0; y < S; y += 16) ctx.fillRect(0, y, S, 8); break;
    case 'pinstripe': for (let x = 0; x < S; x += 8) ctx.fillRect(x, 0, 1.5, S); break;
    case 'gingham': ctx.globalAlpha = 0.55; for (let x = 0; x < S; x += 16) ctx.fillRect(x, 0, 8, S); for (let y = 0; y < S; y += 16) ctx.fillRect(0, y, S, 8); ctx.globalAlpha = 1; break;
    case 'polka': for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) { dot(16 + x * 32, 16 + y * 32, 5); dot(32 + x * 32, 32 + y * 32, 5); } break;
    case 'plaid': ctx.globalAlpha = 0.5; ctx.fillRect(0, 8, S, 12); ctx.fillRect(0, 40, S, 12); ctx.fillRect(8, 0, 12, S); ctx.fillRect(40, 0, 12, S); ctx.globalAlpha = 1; for (let i = 0; i < S; i += 4) { ctx.fillRect(i, 30, 2, 2); ctx.fillRect(30, i, 2, 2); } break;
    case 'ankara-circles': for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) { const cx = 16 + x * 32, cy = 16 + y * 32; ring(cx, cy, 12, 2.5); ring(cx, cy, 6, 2); dot(cx, cy, 2); dot(cx + 16, cy + 16, 3); } break;
    case 'ankara-diamonds': for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) { const cx = 16 + x * 32, cy = 16 + y * 32; ctx.beginPath(); ctx.moveTo(cx, cy - 13); ctx.lineTo(cx + 13, cy); ctx.lineTo(cx, cy + 13); ctx.lineTo(cx - 13, cy); ctx.closePath(); ctx.fill(); ctx.fillStyle = '#000'; ctx.beginPath(); ctx.moveTo(cx, cy - 7); ctx.lineTo(cx + 7, cy); ctx.lineTo(cx, cy + 7); ctx.lineTo(cx - 7, cy); ctx.closePath(); ctx.fill(); ctx.fillStyle = '#fff'; dot(cx, cy, 2.5); } break;
    case 'kente': for (let y = 0; y < S; y += 16) for (let x = 0; x < S; x += 16) { const k = ((x + y) / 16) % 2; if (k) { for (let i = 0; i < 16; i += 4) ctx.fillRect(x, y + i, 16, 2); } else { for (let i = 0; i < 16; i += 4) ctx.fillRect(x + i, y, 2, 16); } } ctx.fillRect(0, 30, S, 4); break;
    case 'adire': { let s = 7; const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; for (let i = 0; i < 26; i++) { const x = r() * S, y = r() * S, rr = 2 + r() * 5; ctx.globalAlpha = 0.6 + r() * 0.4; dot(x, y, rr); if (x < rr) dot(x + S, y, rr); if (x > S - rr) dot(x - S, y, rr); if (y < rr) dot(x, y + S, rr); if (y > S - rr) dot(x, y - S, rr); } ctx.globalAlpha = 1; break; }
    case 'chevron': ctx.lineWidth = 6; ctx.strokeStyle = '#fff'; for (let y = -16; y < S + 16; y += 16) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(16, y + 8); ctx.lineTo(32, y); ctx.lineTo(48, y + 8); ctx.lineTo(64, y); ctx.stroke(); } break;
    case 'floral': for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) { const cx = 16 + x * 32, cy = 16 + y * 32; for (let k = 0; k < 5; k++) dot(cx + Math.cos((k / 5) * Math.PI * 2) * 6, cy + Math.sin((k / 5) * Math.PI * 2) * 6, 3.5); ctx.fillStyle = '#000'; dot(cx, cy, 2); ctx.fillStyle = '#fff'; dot(cx + 16, cy + 16, 1.5); } break;
    case 'dashiki': ctx.lineWidth = 3; ctx.strokeStyle = '#fff'; for (let y = 0; y < S; y += 16) { ctx.beginPath(); ctx.moveTo(0, y + 8); ctx.lineTo(S, y + 8); ctx.stroke(); for (let x = 0; x < S; x += 16) { ctx.beginPath(); ctx.moveTo(x + 8, y); ctx.lineTo(x + 16, y + 8); ctx.lineTo(x + 8, y + 16); ctx.lineTo(x, y + 8); ctx.closePath(); ctx.stroke(); } } break;
    case 'hoops': ctx.fillRect(0, 0, S, 10); ctx.fillRect(0, 32, S, 10); break;
    default: break;
  }
}

let texture: THREE.DataArrayTexture | null = null;
/** the shared pattern array texture (built on first use; a blank fallback when no canvas is available) */
export function patternTexture(): THREE.DataArrayTexture {
  if (texture) return texture;
  const layers = PATTERNS.length; const data = new Uint8Array(S * S * 4 * layers);
  try {
    const canvas = document.createElement('canvas'); canvas.width = S; canvas.height = S;
    const ctx = canvas.getContext('2d');
    if (ctx) for (let l = 0; l < layers; l++) {
      drawPattern(ctx, PATTERNS[l]);
      const img = ctx.getImageData(0, 0, S, S);
      if (img?.data?.length === S * S * 4) data.set(img.data, l * S * S * 4);
    }
  } catch { /* headless: masks stay black (primary colour everywhere) */ }
  texture = new THREE.DataArrayTexture(data, S, S, layers);
  texture.format = THREE.RGBAFormat; texture.type = THREE.UnsignedByteType;
  texture.wrapS = THREE.RepeatWrapping; texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter; texture.magFilter = THREE.LinearFilter; texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}
