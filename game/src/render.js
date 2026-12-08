// Everything the eye sees, and nothing else: the pitch, the stands and crowd,
// the players and the ball, the scoreboard and clock, and the banners. The
// renderer never changes the world; it reads state and paints it. Canvas 2D,
// one fixed 1280x720 logical area scaled to the window. Juice lives here too:
// trauma shake (summed sines, decaying), goal flash, ball trail, squash on a
// kick — the camera offset only, never the bodies (game-feel skill).
import { FIELD, PITCH, GOAL_LEFT, GOAL_RIGHT, PALETTE, FONT, DISPLAY_FONT, TEAMS, PLAYER_R, BALL_R } from './config.js';

export const SCREEN_TITLE = 0;
export const SCREEN_PLAY = 1;
export const SCREEN_PAUSED = 2;
export const SCREEN_OVER = 3;

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function fmtClock(minutes, overtime) {
  const m = Math.floor(minutes); const s = Math.floor((minutes - m) * 60);
  const base = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return overtime ? `${base} +GG` : base;
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  let trauma = 0; let shakeT = 0;
  let crowdSeed = [];
  for (let i = 0; i < 260; i += 1) crowdSeed.push({ x: Math.random(), y: Math.random(), c: i % 4, p: Math.random() * 6.28 });

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = FIELD.width * dpr; canvas.height = FIELD.height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener('resize', resize);
  resize();

  function addTrauma(amount) { trauma = Math.min(1, trauma + amount); }

  function drawCrowd(state, top) {
    const y0 = top ? 66 : 630; const y1 = top ? 92 : 712;
    ctx.fillStyle = PALETTE.stand;
    ctx.fillRect(0, y0 - 4, FIELD.width, (y1 - y0) + 8);
    for (const d of crowdSeed) {
      const x = 12 + d.x * (FIELD.width - 24);
      const jump = state.crowd > 0.15 ? Math.abs(Math.sin(shakeT * 9 + d.p)) * 10 * state.crowd : 0;
      const y = y0 + 6 + d.y * (y1 - y0 - 12) - jump;
      ctx.fillStyle = d.c === 0 ? PALETTE.crowdA : d.c === 1 ? PALETTE.crowdB : d.c === 2 ? PALETTE.crowdC : PALETTE.crowdD;
      ctx.beginPath(); ctx.arc(x, y, 4.5, 0, 6.2832); ctx.fill();
    }
  }

  function drawPitch() {
    // Striped grass.
    for (let i = 0; i < 10; i += 1) {
      ctx.fillStyle = i % 2 === 0 ? PALETTE.grassA : PALETTE.grassB;
      ctx.fillRect(PITCH.x + (PITCH.w / 10) * i, PITCH.y, PITCH.w / 10, PITCH.h);
    }
    ctx.strokeStyle = PALETTE.line; ctx.lineWidth = 3;
    ctx.strokeRect(PITCH.x, PITCH.y, PITCH.w, PITCH.h);
    // Halfway line + centre circle + spot.
    ctx.beginPath(); ctx.moveTo(PITCH.x + PITCH.w / 2, PITCH.y); ctx.lineTo(PITCH.x + PITCH.w / 2, PITCH.y + PITCH.h); ctx.stroke();
    ctx.beginPath(); ctx.arc(PITCH.x + PITCH.w / 2, PITCH.y + PITCH.h / 2, 72, 0, 6.2832); ctx.stroke();
    ctx.fillStyle = PALETTE.line;
    ctx.beginPath(); ctx.arc(PITCH.x + PITCH.w / 2, PITCH.y + PITCH.h / 2, 4, 0, 6.2832); ctx.fill();
    // Boxes, penalty arcs and corner arcs, both ends.
    for (const side of [0, 1]) {
      const x0 = side === 0 ? PITCH.x : PITCH.x + PITCH.w;
      const dir = side === 0 ? 1 : -1;
      ctx.strokeRect(Math.min(x0, x0 + dir * 150), PITCH.y + 104, 150, PITCH.h - 208);
      ctx.strokeRect(Math.min(x0, x0 + dir * 62), PITCH.y + 194, 62, PITCH.h - 388);
      ctx.beginPath(); ctx.arc(x0 + dir * 150, PITCH.y + PITCH.h / 2, 62, side === 0 ? -0.9 : Math.PI - 0.9, side === 0 ? 0.9 : Math.PI + 0.9); ctx.stroke();
      ctx.fillStyle = PALETTE.line;
      ctx.beginPath(); ctx.arc(x0 + dir * 104, PITCH.y + PITCH.h / 2, 4, 0, 6.2832); ctx.fill();
      for (const cy of [PITCH.y, PITCH.y + PITCH.h]) {
        ctx.beginPath(); ctx.arc(x0, cy, 14, 0, 6.2832); ctx.stroke();
      }
    }
    // Goals: white frames + net, outside the pitch so the mouth reads.
    for (const g of [GOAL_LEFT, GOAL_RIGHT]) {
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.fillRect(g.x, g.y, g.w, g.h);
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 4;
      ctx.strokeRect(g.x, g.y, g.w, g.h);
      ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 1;
      for (let i = 1; i < 5; i += 1) {
        ctx.beginPath(); ctx.moveTo(g.x + (g.w / 5) * i, g.y); ctx.lineTo(g.x + (g.w / 5) * i, g.y + g.h); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(g.x, g.y + (g.h / 5) * i); ctx.lineTo(g.x + g.w, g.y + (g.h / 5) * i); ctx.stroke();
      }
    }
  }

  function drawPlayer(p, state) {
    const team = TEAMS[p.team];
    const isHuman = !!p.human;
    // Shadow.
    ctx.fillStyle = PALETTE.shadow;
    ctx.beginPath(); ctx.ellipse(p.x, p.y + PLAYER_R * 0.8, PLAYER_R * 0.95, PLAYER_R * 0.32, 0, 0, 6.2832); ctx.fill();
    // Kit: big circle, trim ring, number.
    const squash = p.hasBall ? 1.06 : 1;
    ctx.save();
    ctx.translate(p.x, p.y); ctx.scale(squash, 2 - squash > 1.15 ? 1 : 1);
    ctx.fillStyle = p.role === 'GK' ? team.gkColor : team.color;
    ctx.beginPath(); ctx.arc(0, 0, PLAYER_R, 0, 6.2832); ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = team.trim;
    ctx.beginPath(); ctx.arc(0, 0, PLAYER_R - 2, 0, 6.2832); ctx.stroke();
    if (isHuman) {
      ctx.lineWidth = 4; ctx.strokeStyle = PALETTE.gold;
      ctx.beginPath(); ctx.arc(0, 0, PLAYER_R + 6, 0, 6.2832); ctx.stroke();
      // Direction arrow above the captain.
      ctx.fillStyle = PALETTE.gold;
      ctx.beginPath(); ctx.moveTo(0, -PLAYER_R - 22); ctx.lineTo(-8, -PLAYER_R - 10); ctx.lineTo(8, -PLAYER_R - 10); ctx.closePath(); ctx.fill();
    }
    if (p.dive > 0) {
      ctx.rotate(p.team === 'ember' ? 0.5 : -0.5);
    }
    ctx.fillStyle = p.role === 'GK' ? '#12210f' : '#ffffff';
    ctx.font = `bold 22px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(p.n), 0, 1);
    ctx.restore();
    // Role tag + stamina ring for the human only, kept clear of the number.
    if (isHuman) {
      ctx.fillStyle = PALETTE.text; ctx.font = `bold 13px ${FONT}`; ctx.textAlign = 'center';
      ctx.fillText('YOU · #10', p.x, p.y + PLAYER_R + 16);
      const frac = p.stamina / 100;
      ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(p.x, p.y, PLAYER_R + 12, 0, 6.2832); ctx.stroke();
      ctx.strokeStyle = frac > 0.25 ? PALETTE.amber : '#ff5a3c'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(p.x, p.y, PLAYER_R + 12, -Math.PI / 2, -Math.PI / 2 + frac * 6.2832); ctx.stroke();
    }
  }

  function drawBall(state) {
    const b = state.ball;
    // Trail: the ball must read at speed.
    for (let i = 0; i < b.trail.length; i += 1) {
      const t = b.trail[i];
      ctx.fillStyle = `rgba(255,255,255,${0.05 + (i / b.trail.length) * 0.22})`;
      ctx.beginPath(); ctx.arc(t.x, t.y - (b.z || 0) * (i / b.trail.length), BALL_R * (0.4 + (i / b.trail.length) * 0.5), 0, 6.2832); ctx.fill();
    }
    const rise = b.z || 0;
    ctx.fillStyle = PALETTE.shadow;
    ctx.beginPath(); ctx.ellipse(b.x, b.y + BALL_R * 0.9, BALL_R * 1.1, BALL_R * 0.4, 0, 0, 6.2832); ctx.fill();
    const r = BALL_R + rise * 0.02;
    ctx.fillStyle = PALETTE.ball;
    ctx.beginPath(); ctx.arc(b.x, b.y - rise, r, 0, 6.2832); ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = '#222';
    ctx.beginPath(); ctx.arc(b.x, b.y - rise, r, 0, 6.2832); ctx.stroke();
    ctx.fillStyle = '#222';
    ctx.beginPath(); ctx.arc(b.x, b.y - rise, 3.5, 0, 6.2832); ctx.fill();
  }

  function drawScoreboard(state) {
    const w = 560; const x = (FIELD.width - w) / 2; const y = 8; const h = 52;
    ctx.fillStyle = PALETTE.panel;
    rr(ctx, x, y, w, h, 10); ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = PALETTE.panelEdge;
    rr(ctx, x, y, w, h, 10); ctx.stroke();
    ctx.textBaseline = 'middle';
    // Team colour chips + names + big score.
    ctx.fillStyle = TEAMS.ember.color; ctx.fillRect(x + 14, y + 14, 22, 22);
    ctx.fillStyle = PALETTE.text; ctx.font = `bold 24px ${FONT}`; ctx.textAlign = 'left';
    ctx.fillText('EMBER', x + 44, y + 26);
    ctx.textAlign = 'center';
    ctx.font = `bold 34px ${FONT}`;
    ctx.fillText(`${state.score.ember}  –  ${state.score.azure}`, FIELD.width / 2, y + 26);
    ctx.textAlign = 'right';
    ctx.font = `bold 24px ${FONT}`;
    ctx.fillText('AZURE', x + w - 44, y + 26);
    ctx.fillStyle = TEAMS.azure.color; ctx.fillRect(x + w - 36, y + 14, 22, 22);
    // Clock, centred under the score, with the half label.
    // Clock on its own dark pill so it never fights the crowd behind it.
    ctx.fillStyle = 'rgba(20,24,33,0.92)';
    rr(ctx, FIELD.width / 2 - 150, y + h + 4, 300, 26, 8); ctx.fill();
    ctx.textAlign = 'center';
    ctx.font = `bold 19px ${FONT}`; ctx.fillStyle = PALETTE.amber;
    const label = state.overtime ? 'GOLDEN GOAL' : (state.clock < 45 ? '1ST HALF' : '2ND HALF');
    ctx.fillText(`${fmtClock(state.clock, state.overtime)}   ·   ${label}`, FIELD.width / 2, y + h + 18);
  }

  function drawMeters(state) {
    // FLOW pips, bottom-left; controls hint, bottom-right. Far apart, and each
    // line is short enough for its panel — no two labels ever touch.
    const x = 24; const y = FIELD.height - 78;
    ctx.fillStyle = 'rgba(20,24,33,0.88)';
    rr(ctx, x, y, 360, 56, 10); ctx.fill();
    ctx.fillStyle = PALETTE.text; ctx.font = `bold 15px ${FONT}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText('FLOW — chain passes', x + 14, y + 15);
    for (let i = 0; i < 5; i += 1) {
      ctx.fillStyle = i < state.flow ? PALETTE.gold : 'rgba(255,255,255,0.18)';
      rr(ctx, x + 14 + i * 34, y + 28, 28, 14, 4); ctx.fill();
    }
    ctx.fillStyle = state.goldenReady ? PALETTE.gold : PALETTE.muted;
    ctx.font = `bold 13px ${FONT}`;
    ctx.fillText(state.goldenReady ? '★ GOLDEN SHOT READY' : 'x5 unlocks GOLDEN SHOT', x + 196, y + 15);
    // Shot charge bar, only while charging.
    if (state.charging) {
      ctx.fillStyle = 'rgba(20,24,33,0.88)';
      rr(ctx, FIELD.width / 2 - 160, FIELD.height - 118, 320, 22, 8); ctx.fill();
      ctx.fillStyle = state.goldenReady ? PALETTE.gold : '#ff7a3c';
      rr(ctx, FIELD.width / 2 - 156, FIELD.height - 114, 312 * state.charge, 14, 6); ctx.fill();
      ctx.fillStyle = PALETTE.text; ctx.font = `bold 14px ${FONT}`; ctx.textAlign = 'center';
      ctx.fillText(state.goldenReady ? 'GOLDEN SHOT — RELEASE!' : 'SHOT POWER — RELEASE TO SHOOT', FIELD.width / 2, FIELD.height - 128);
    }
    ctx.fillStyle = 'rgba(20,24,33,0.88)';
    rr(ctx, FIELD.width - 324, y, 300, 56, 10); ctx.fill();
    ctx.fillStyle = PALETTE.muted; ctx.font = `14px ${FONT}`; ctx.textAlign = 'left';
    ctx.fillText('WASD move · SHIFT sprint · X pass', FIELD.width - 310, y + 15);
    ctx.fillText('Click a mate to pass · SPACE shoot', FIELD.width - 310, y + 37);
  }

  function banner(text, sub, color) {
    ctx.save();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(10,12,18,0.55)';
    ctx.fillRect(0, 250, FIELD.width, 150);
    ctx.fillStyle = color || PALETTE.gold;
    ctx.font = `bold 84px ${DISPLAY_FONT}`;
    ctx.fillText(text, FIELD.width / 2, 305);
    if (sub) {
      ctx.fillStyle = PALETTE.text; ctx.font = `bold 26px ${FONT}`;
      ctx.fillText(sub, FIELD.width / 2, 362);
    }
    ctx.restore();
  }

  function drawTitle(state, best) {
    ctx.fillStyle = 'rgba(12,14,20,0.72)';
    ctx.fillRect(0, 0, FIELD.width, FIELD.height);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = PALETTE.gold; ctx.font = `bold 26px ${FONT}`;
    ctx.fillText('5 v 5  ·  GOLDEN HOUR AT THE OLD GROUND', FIELD.width / 2, 128);
    ctx.fillStyle = PALETTE.text; ctx.font = `bold 92px ${DISPLAY_FONT}`;
    ctx.fillText('GOLDEN HOUR', FIELD.width / 2, 210);
    ctx.fillText('DERBY', FIELD.width / 2, 300);
    ctx.fillStyle = 'rgba(12,14,20,0.72)';
    rr(ctx, FIELD.width / 2 - 190, 348, 380, 48, 10); ctx.fill();
    ctx.fillStyle = TEAMS.ember.color; ctx.font = `bold 34px ${FONT}`;
    ctx.fillText('EMBER  vs  AZURE', FIELD.width / 2, 372);
    ctx.fillStyle = PALETTE.text; ctx.font = `22px ${FONT}`;
    ctx.fillText('You are #10. Chain passes to build FLOW — at FLOW x5 your shot turns golden.', FIELD.width / 2, 428);
    ctx.fillText('Sprint drains stamina. Pass, press, shoot — first to lead at 90:00 wins.', FIELD.width / 2, 460);
    ctx.fillStyle = PALETTE.amber; ctx.font = `bold 26px ${FONT}`;
    ctx.fillText('Click or press Enter to kick off', FIELD.width / 2, 528);
    ctx.fillStyle = PALETTE.muted; ctx.font = `17px ${FONT}`;
    ctx.fillText('WASD move · SHIFT sprint · X pass · click a mate to pass · SPACE hold to shoot · P pause · R restart', FIELD.width / 2, 576);
    if (best) {
      ctx.fillStyle = PALETTE.muted; ctx.font = `17px ${FONT}`;
      ctx.fillText(best, FIELD.width / 2, 612);
    }
  }

  function drawOver(state) {
    ctx.fillStyle = 'rgba(12,14,20,0.78)';
    ctx.fillRect(0, 0, FIELD.width, FIELD.height);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const won = state.score.ember > state.score.azure;
    const drew = state.score.ember === state.score.azure;
    ctx.fillStyle = won ? PALETTE.gold : PALETTE.text;
    ctx.font = `bold 72px ${DISPLAY_FONT}`;
    ctx.fillText(drew ? 'HONOURS EVEN' : (won ? 'EMBER WIN!' : 'AZURE WIN'), FIELD.width / 2, 190);
    ctx.fillStyle = PALETTE.text; ctx.font = `bold 56px ${FONT}`;
    ctx.fillText(`EMBER ${state.score.ember}  –  ${state.score.azure} AZURE`, FIELD.width / 2, 268);
    ctx.fillStyle = PALETTE.muted; ctx.font = `22px ${FONT}`;
    const s = state.stats;
    ctx.fillText(`Passes  EMBER ${s.emberPasses} · AZURE ${s.azurePasses}      Shots  EMBER ${s.emberShots} · AZURE ${s.azureShots}`, FIELD.width / 2, 336);
    ctx.fillText(`Best FLOW x${s.bestFlow}      Saves ${s.saves}      Golden goal: ${state.overtime ? 'yes' : 'no'}`, FIELD.width / 2, 374);
    ctx.fillStyle = PALETTE.amber; ctx.font = `bold 26px ${FONT}`;
    ctx.fillText('Press R to play again', FIELD.width / 2, 448);
  }

  function draw(state, screen, best) {
    // Trauma shake: summed sines, decaying in real time, camera offset only.
    shakeT += 1 / 60;
    if (trauma > 0) trauma = Math.max(0, trauma - 1.1 / 60);
    const shake = trauma * trauma;
    const ox = 12 * shake * Math.sin(shakeT * 51);
    const oy = 8 * shake * Math.sin(shakeT * 69);
    ctx.clearRect(0, 0, FIELD.width, FIELD.height);
    ctx.save();
    ctx.translate(ox, oy);
    ctx.fillStyle = '#10131a';
    ctx.fillRect(-20, -20, FIELD.width + 40, FIELD.height + 40);
    drawCrowd(state, true);
    drawPitch();
    drawCrowd(state, false);
    // Players sorted by y so nearer feet overlap correctly; ball last.
    const sorted = [...state.players].sort((a, b) => a.y - b.y);
    for (const p of sorted) drawPlayer(p, state);
    drawBall(state);
    ctx.restore();
    // Goal flash washes the frame gold, fading out.
    if (state.goalFlash > 0) {
      ctx.fillStyle = `rgba(255,210,62,${state.goalFlash * 0.22})`;
      ctx.fillRect(0, 0, FIELD.width, FIELD.height);
    }
    drawScoreboard(state);
    if (screen === SCREEN_PLAY || screen === SCREEN_PAUSED) drawMeters(state);
    if (state.phase === 'celebrate' && state.lastEvent === 'GOAL') {
      banner('GOAL!', `${state.lastScorer} strike — ${state.score.ember} : ${state.score.azure}`, PALETTE.gold);
    } else if (state.phase === 'kickoff' && screen === SCREEN_PLAY) {
      ctx.textAlign = 'center'; ctx.fillStyle = PALETTE.text; ctx.font = `bold 24px ${FONT}`;
      ctx.fillText(state.message || '', FIELD.width / 2, 660);
    }
    if (screen === SCREEN_TITLE) drawTitle(state, best);
    if (screen === SCREEN_PAUSED) {
      ctx.fillStyle = 'rgba(12,14,20,0.6)'; ctx.fillRect(0, 0, FIELD.width, FIELD.height);
      banner('PAUSED', 'P to resume · R to restart', PALETTE.text);
    }
    if (screen === SCREEN_OVER) drawOver(state);
  }

  return { draw, addTrauma, resize };
}
