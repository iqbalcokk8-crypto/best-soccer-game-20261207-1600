// Team shape and AI: where each player wants to be, who presses the ball, and
// how the keeper reads a shot. No drawing and no input here — pure positions,
// so the world can step it in fixed time and the shots staging can reuse it.
import { PITCH, GOAL_LEFT, GOAL_RIGHT } from './config.js';

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
function dist(ax, ay, bx, by) { return Math.hypot(ax - bx, ay - by); }

// Home spot for a player, shifted toward the ball so the shape breathes.
export function homeSpot(player, ball, attackingRight) {
  const fx = player.homeX; const fy = player.homeY;
  const pull = player.role === 'GK' ? 0.02 : 0.16;
  const bx = clamp(ball.x, PITCH.x, PITCH.x + PITCH.w);
  const by = clamp(ball.y, PITCH.y, PITCH.y + PITCH.h);
  return {
    x: clamp(fx + (bx - fx) * pull, PITCH.x + 26, PITCH.x + PITCH.w - 26),
    y: clamp(fy + (by - fy) * pull, PITCH.y + 26, PITCH.y + PITCH.h - 26),
  };
}

// A teammate's run: when our side has the ball and FLOW is high, the nearest
// free teammate sprints into the space ahead of the carrier instead of standing.
export function runTarget(player, carrier, ball, attackingRight) {
  const ahead = attackingRight ? 1 : -1;
  const laneY = clamp(ball.y + (player.homeY - ball.y) * 0.4, PITCH.y + 60, PITCH.y + PITCH.h - 60);
  return {
    x: clamp(ball.x + ahead * 190, PITCH.x + 40, PITCH.x + PITCH.w - 40),
    y: laneY,
  };
}

// Pick the defender who should press the carrier: nearest outfield player.
export function presser(defenders, ball) {
  let best = null; let bestD = Infinity;
  for (const d of defenders) {
    if (d.role === 'GK') continue;
    const d0 = dist(d.x, d.y, ball.x, ball.y);
    if (d0 < bestD) { bestD = d0; best = d; }
  }
  return best;
}

// Keeper positioning: stand on the line between the ball and the keeper's OWN
// goal centre, a step out when the ball is close. Ember defends the left goal,
// Azure the right one — never the other way round.
export function keeperSpot(keeper, ball) {
  const leftGoal = keeper.team === 'ember';
  const goal = leftGoal ? GOAL_LEFT : GOAL_RIGHT;
  const gx = leftGoal ? goal.x + goal.w : goal.x;
  const gy = goal.y + goal.h / 2;
  const t = clamp(1 - dist(ball.x, ball.y, gx, gy) / 900, 0.25, 1);
  const out = leftGoal ? gx + 26 * t : gx - 26 * t;
  const y = clamp(gy + (ball.y - gy) * 0.32, goal.y + 18, goal.y + goal.h - 18);
  return { x: out, y };
}

// Where a shot will cross the keeper's line, for the dive decision.
export function shotCrossing(ball, vx, vy, goalX) {
  if (vx === 0) return null;
  const t = (goalX - ball.x) / vx;
  if (t <= 0 || t > 1.2) return null;
  return { y: ball.y + vy * t, t };
}

export function clampToPitch(p, margin) {
  p.x = clamp(p.x, PITCH.x + (margin || 24), PITCH.x + PITCH.w - (margin || 24));
  p.y = clamp(p.y, PITCH.y + (margin || 24), PITCH.y + PITCH.h - (margin || 24));
}
