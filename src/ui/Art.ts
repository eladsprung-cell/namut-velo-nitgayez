// Small pictures drawn in code: player avatars (from a runner's colors) and rabbi cards.
import type { RabbiCard } from '../core/Cosmetics';

export interface AvatarColors { shirt?: string; pants?: string; skin?: string; kippah?: string; hat?: string }

const round = (c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) => {
  c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
};

/** A head-and-shoulders avatar. Returns a data URL (cached per colors). */
const cache = new Map<string, string>();
export function avatarUrl(col: AvatarColors, size = 128): string {
  const key = JSON.stringify(col) + size;
  const hit = cache.get(key);
  if (hit) return hit;
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const c = cv.getContext('2d')!;
  const s = size / 128;
  c.scale(s, s);
  // shoulders
  c.fillStyle = col.shirt ?? '#f4f4f4';
  c.beginPath(); c.ellipse(64, 128, 46, 34, 0, Math.PI, 0); c.fill();
  c.fillStyle = 'rgba(0,0,0,.12)'; c.fillRect(61, 96, 6, 32);
  // neck + head
  c.fillStyle = col.skin ?? '#e0b48c';
  c.fillRect(56, 80, 16, 16);
  c.beginPath(); c.arc(64, 58, 28, 0, Math.PI * 2); c.fill();
  // eyes + smile
  c.fillStyle = '#222';
  c.beginPath(); c.arc(54, 58, 3.2, 0, Math.PI * 2); c.arc(74, 58, 3.2, 0, Math.PI * 2); c.fill();
  c.strokeStyle = '#6b3b22'; c.lineWidth = 2.5; c.lineCap = 'round';
  c.beginPath(); c.arc(64, 66, 9, 0.2 * Math.PI, 0.8 * Math.PI); c.stroke();
  // kippah or hat
  if (col.hat) {
    c.fillStyle = col.hat;
    c.fillRect(30, 34, 68, 6);
    round(c, 40, 12, 48, 26, 6); c.fill();
  } else {
    c.fillStyle = col.kippah ?? '#1d3f8f';
    c.beginPath(); c.ellipse(64, 33, 17, 8, 0, Math.PI, 0); c.fill();
  }
  const url = cv.toDataURL();
  cache.set(key, url);
  return url;
}

const RARITY_COLOR = { common: '#9aa5b1', rare: '#4dabf7', legendary: '#ffc62e' } as const;

/** A rabbi trading card (fictional rabbis from cosmetics.json). */
export function rabbiUrl(r: RabbiCard, name: string, size = 180): string {
  const key = 'r|' + r.id + '|' + name + '|' + size + r.beard + r.hat + r.bg + r.glasses;
  const hit = cache.get(key);
  if (hit) return hit;
  const W = size, H = Math.round(size * 1.4);
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d')!;
  const s = W / 180;
  c.scale(s, s);
  const w = 180, h = 252;
  // card + rarity border
  c.fillStyle = RARITY_COLOR[r.rarity]; round(c, 0, 0, w, h, 14); c.fill();
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, r.bg); g.addColorStop(1, '#111');
  c.fillStyle = g; round(c, 6, 6, w - 12, h - 12, 10); c.fill();
  // light rays for rare / legendary
  if (r.rarity !== 'common') {
    c.save(); c.translate(90, 100); c.globalAlpha = r.rarity === 'legendary' ? 0.22 : 0.12; c.fillStyle = '#fff';
    for (let i = 0; i < 12; i++) { c.rotate(Math.PI / 6); c.beginPath(); c.moveTo(0, 0); c.lineTo(-8, -120); c.lineTo(8, -120); c.fill(); }
    c.restore();
  }
  // body (black coat, white shirt)
  c.fillStyle = '#151515'; c.beginPath(); c.ellipse(90, 200, 58, 44, 0, Math.PI, 0); c.fill();
  c.fillStyle = '#fafafa'; c.beginPath(); c.moveTo(78, 160); c.lineTo(90, 196); c.lineTo(102, 160); c.fill();
  // face
  c.fillStyle = '#e8bf98'; c.beginPath(); c.arc(90, 106, 30, 0, Math.PI * 2); c.fill();
  // beard
  c.fillStyle = r.beard;
  c.beginPath(); c.moveTo(60, 104); c.quadraticCurveTo(62, 168, 90, 172); c.quadraticCurveTo(118, 168, 120, 104);
  c.quadraticCurveTo(112, 126, 90, 128); c.quadraticCurveTo(68, 126, 60, 104); c.fill();
  // peyot
  c.fillRect(57, 96, 6, 22); c.fillRect(117, 96, 6, 22);
  // eyes / glasses
  c.fillStyle = '#222';
  c.beginPath(); c.arc(80, 102, 3, 0, Math.PI * 2); c.arc(100, 102, 3, 0, Math.PI * 2); c.fill();
  if (r.glasses) {
    c.strokeStyle = '#111'; c.lineWidth = 2.2;
    c.beginPath(); c.arc(80, 102, 8, 0, Math.PI * 2); c.stroke();
    c.beginPath(); c.arc(100, 102, 8, 0, Math.PI * 2); c.stroke();
    c.beginPath(); c.moveTo(88, 102); c.lineTo(92, 102); c.stroke();
  }
  // hat
  if (r.hat === 'fedora') {
    c.fillStyle = '#0d0d0d'; c.fillRect(50, 78, 80, 8); round(c, 64, 50, 52, 32, 8); c.fill();
    c.fillStyle = '#333'; c.fillRect(64, 72, 52, 5);
  } else if (r.hat === 'streimel') {
    c.fillStyle = '#5a3a1e'; c.beginPath(); c.ellipse(90, 78, 44, 14, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#7a5230'; round(c, 66, 50, 48, 30, 10); c.fill();
    c.fillStyle = '#111'; c.fillRect(68, 50, 44, 8);
  } else {
    c.fillStyle = '#111'; c.beginPath(); c.ellipse(90, 79, 18, 8, 0, Math.PI, 0); c.fill();
  }
  // name plate
  c.fillStyle = 'rgba(0,0,0,.65)'; round(c, 12, 210, w - 24, 30, 8); c.fill();
  c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle';
  let fs = 17;
  c.font = `bold ${fs}px system-ui, sans-serif`;
  while (c.measureText(name).width > w - 34 && fs > 10) { fs--; c.font = `bold ${fs}px system-ui, sans-serif`; }
  c.fillText(name, 90, 226);
  // rarity stars
  c.fillStyle = RARITY_COLOR[r.rarity]; c.font = 'bold 14px system-ui, sans-serif';
  c.fillText(r.rarity === 'legendary' ? '★★★' : r.rarity === 'rare' ? '★★' : '★', 90, 22);
  const url = cv.toDataURL();
  cache.set(key, url);
  return url;
}
