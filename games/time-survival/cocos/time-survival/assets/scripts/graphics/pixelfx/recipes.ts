/** Deterministic procedural recipes for the 17 whitelisted pixelfx ids (docs/21 §3). No upstream code, no images, no RNG. */
import type { Ctx2D } from '../contract';
import type { ThemeTokens } from '../theme/skin01';
import type { PixelFxId } from './whitelist';

function h01(seed: number, salt: number): number {
  let h = (Math.imul(seed | 0, 0x9e3779b1) ^ Math.imul((salt | 0) + 1, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0xc2b2ae35) >>> 0; h ^= h >>> 16;
  return (h >>> 0) / 0x100000000;
}
function ring(ctx: Ctx2D, x: number, y: number, r: number, color: string, lw: number, start = 0, end = Math.PI * 2): void {
  if (r <= 0) return;
  ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.beginPath(); ctx.arc(x, y, r, start, end); ctx.stroke();
}
function dot(ctx: Ctx2D, x: number, y: number, r: number, color: string): void {
  if (r <= 0) return;
  ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
}
function rays(ctx: Ctx2D, x: number, y: number, count: number, r0: number, r1: number, color: string, lw: number, seed: number, spread = Math.PI * 2): void {
  ctx.strokeStyle = color; ctx.lineWidth = lw;
  for (let i = 0; i < count; i++) {
    const a = seed * 1.7 + (i / count) * spread + h01(seed, i) * 0.4;
    ctx.beginPath(); ctx.moveTo(Math.round(x + Math.cos(a) * r0), Math.round(y + Math.sin(a) * r0));
    ctx.lineTo(Math.round(x + Math.cos(a) * r1), Math.round(y + Math.sin(a) * r1)); ctx.stroke();
  }
}

/** Draws one pixelfx instance at age in visual ticks. alpha is the extra fade multiplier (1 normal). */
export function drawPixelFx(ctx: Ctx2D, fxId: PixelFxId, x: number, y: number, ageTicks: number, durationTicks: number, seed: number, theme: ThemeTokens, alpha = 1): void {
  const age = Math.max(0, Math.min(durationTicks, ageTicks));
  const u = durationTicks > 0 ? Math.min(1, age / durationTicks) : 1;
  const fade = Math.max(0, 1 - u) * Math.max(0, Math.min(1, alpha));
  if (fade <= 0) return;
  const px = Math.round(x); const py = Math.round(y);
  const c = theme.colors;
  ctx.save(); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = ctx.globalAlpha * fade; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  switch (fxId) {
    case 'impacts/hit-spark': {
      const r = 4 + u * 15; rays(ctx, px, py, 6, r * 0.35, r, c.white, 2, seed); dot(ctx, px, py, Math.max(1, 3 - u * 2), c.warm); break;
    }
    case 'impacts/blunt-hit': {
      const r = 6 + u * 18; ring(ctx, px, py, r, c.white, Math.max(1, 3 - u * 2), -0.4, Math.PI + 0.4);
      for (let i = 0; i < 4; i++) { const a = h01(seed, i) * Math.PI * 2; dot(ctx, px + Math.cos(a) * r * 0.8, py + Math.sin(a) * r * 0.6, 2, c.dust); } break;
    }
    case 'impacts/bullet-impact': {
      for (let i = 0; i < 3; i++) { const dy = (i - 1) * 4; ctx.strokeStyle = i === 1 ? c.white : c.warm; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(px - 4 - u * 6, py + dy); ctx.lineTo(px - 12 - u * 22, py + dy + (i - 1) * 3); ctx.stroke(); }
      dot(ctx, px, py, Math.max(1, 3 - u * 2), c.white); break;
    }
    case 'impacts/ricochet': {
      const r = 8 + u * 14; rays(ctx, px, py, 3, 2, r, c.warm, 2, seed, Math.PI * 1.3); raySides(ctx, px, py, r, c.white); break;
    }
    case 'impacts/crit-hit': {
      const r = 6 + u * 26; rays(ctx, px, py, 8, r * 0.3, r, c.white, 2, seed); rays(ctx, px, py, 4, r * 0.2, r * 0.8, c.gold ?? c.warm, 2, seed + 3); ring(ctx, px, py, r * 0.7, c.warm, 2); dot(ctx, px, py, Math.max(1, 5 - u * 3), c.white); break;
    }
    case 'impacts/ground-slam': {
      const r = 10 + u * 34; ring2(ctx, px, py, r, r * 0.45, c.warm, 3); ring2(ctx, px, py, r * 0.7, r * 0.22, c.white, 2); ctx.fillStyle = c.dust;
      for (let i = 0; i < 5; i++) { const dx = Math.round((h01(seed, i) - 0.5) * r * 2); ctx.fillRect(px + dx, py - 2, 4, 3); } break;
    }
    case 'lightning/zap-hit': {
      ctx.strokeStyle = c.white; ctx.lineWidth = 2; ctx.beginPath();
      for (let i = 0; i <= 6; i++) { const yy = py - 14 + i * 5; const xx = px + Math.round((h01(seed, i) - 0.5) * 12); if (i === 0) ctx.moveTo(xx, yy); else ctx.lineTo(xx, yy); } ctx.stroke();
      rays(ctx, px, py, 3, 4 + u * 6, 10 + u * 12, c.info, 1, seed); break;
    }
    case 'explosions/plasma-explosion': {
      const r = 12 + u * 40; ring(ctx, px, py, r, c.info, Math.max(1, 4 - u * 3)); ring(ctx, px, py, r * 0.6, c.white, 2); dot(ctx, px, py, Math.max(1, 10 - u * 9), c.info);
      rays(ctx, px, py, 8, r * 0.45, r * 0.95, c.white, 2, seed); break;
    }
    case 'explosions/implosion': {
      const r = 38 * (1 - u); ring(ctx, px, py, r + 2, c.white, 3); ring(ctx, px, py, r, c.info, 2); dot(ctx, px, py, 4 + (1 - u) * 6, c.info);
      rays(ctx, px, py, 5, r, r + 8, c.white, 1, seed); break;
    }
    case 'explosions/small-explosion': {
      for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2 + seed; const r = 4 + u * 22; dot(ctx, px + Math.cos(a) * r * 0.8, py + Math.sin(a) * r * 0.6, Math.max(1, 6 * (1 - u) + 2), i % 2 === 0 ? c.amber : c.warm); }
      ring(ctx, px, py, 5 + u * 24, c.white, 2); break;
    }
    case 'spawn/poof': {
      for (let i = 0; i < 3; i++) { const ox = (i - 1) * 8; dot(ctx, px + ox, py - 6 - u * 22 - i * 3, Math.max(2, 5 - u * 3), c.dust); }
      break;
    }
    case 'pickups/collect-burst': {
      const r = 6 + u * 24; ring(ctx, px, py, r, c.gold, 2); rays(ctx, px, py, 5, r * 0.4, r * 0.9, c.white, 2, seed); dot(ctx, px, py, Math.max(1, 4 - u * 3), c.gold); break;
    }
    case 'fire/flame-pillar': {
      for (let i = 0; i < 4; i++) { const w = Math.max(2, 8 - i * 2); const h = 10 + Math.max(0, 1 - Math.abs(u * 4 - i) / 1.5) * 14; ctx.fillStyle = i % 2 === 0 ? c.danger : c.amber; ctx.fillRect(px - (w >> 1) + Math.round((h01(seed, i) - 0.5) * 4), py - 4 - i * 12 - Math.round(h * 0.3), w, Math.round(h)); }
      break;
    }
    case 'fire/spirit-flame': {
      for (let i = 0; i < 3; i++) { const ox = Math.round((h01(seed, i) - 0.5) * 10); dot(ctx, px + ox, py - 4 - u * (16 + i * 7), Math.max(1, 4 - u * 3), i === 1 ? c.white : c.spirit); }
      break;
    }
    case 'water/ripples': {
      const r = 6 + u * 26; ring2(ctx, px, py, r, r * 0.4, c.rain, 2); ring2(ctx, px, py, r * 0.7, r * 0.28, c.info, 1); break;
    }
    case 'water/rain-splash': {
      const r = 4 + u * 12; rays(ctx, px, py, 4, r * 0.3, r, c.rain, 1, seed, Math.PI); dot(ctx, px, py, 2, c.info); break;
    }
    case 'water/drip': {
      const yy = py - 10 + u * 16; dot(ctx, px, yy, 2, c.rain); ring2(ctx, px, py + 4, 3 + u * 8, 1 + u * 3, c.info, 1); break;
    }
    default: break;
  }
  ctx.restore();
}
function raySides(ctx: Ctx2D, x: number, y: number, r: number, color: string): void {
  ctx.strokeStyle = color; ctx.lineWidth = 2;
  for (let s = -1; s <= 1; s += 2) { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(Math.round(x + s * r), Math.round(y - r * 0.5)); ctx.stroke(); }
}
function ring2(ctx: Ctx2D, x: number, y: number, rx: number, ry: number, color: string, lw: number): void {
  if (rx <= 0 || ry <= 0) return;
  ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.beginPath();
  // Small ellipse approximated with scaled arcs around the hit point.
  const ky = ry / rx;
  for (let i = 0; i <= 16; i++) { const a = (i / 16) * Math.PI * 2; const px = x + Math.cos(a) * rx; const py = y + Math.sin(a) * ry; if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); }
  ctx.closePath(); ctx.stroke();
  void ky;
}
