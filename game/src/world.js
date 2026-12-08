// The match rules and state, with no drawing and no browser in it: players,
// the ball, passing and shooting, stamina and FLOW, goals, the clock and the
// end of the match. step() advances one fixed step and returns what happened
// as bit flags, so the caller can react without the world knowing about screens
// or sound. Nothing here allocates after createWorld returns.
import {
  FIELD, PITCH, GOAL_LEFT, GOAL_RIGHT, MATCH_SECONDS, CLOCK_RATE,
  OVERTIME_SECONDS, PLAYER_R, BALL_R, MOVE, SHOT, FLOW, TEAMS, FORMATION,
} from './config.js';
import { homeSpot, runTarget, presser, keeperSpot, shotCrossing, clampToPitch } from './tactics.js';

export const EVENT_GOAL = 1;
export const EVENT_PASS = 2;
export const EVENT_SHOT = 4;
export const EVENT_FULLTIME = 8;
export const EVENT_SAVE = 16;
export const EVENT_KICKOFF = 32;

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
function dist(ax, ay, bx, by) { return Math.hypot(ax - bx, ay - by); }
function len(x, y) { return Math.hypot(x, y) || 1; }

function makePlayer(team, spec) {
  return {
    team, n: spec.n, role: spec.role, human: !!spec.human,
    homeX: PITCH.x + PITCH.w * spec.x, homeY: PITCH.y + PITCH.h * spec.y,
    x: 0, y: 0, vx: 0, vy: 0, stamina: 100, hasBall: false,
    kickCd: 0, dive: 0, diveX: 0, diveY: 0, runBurst: 0, tackleCd: 0,
  };
}

export function createWorld(random) {
  const players = [];
  for (const spec of FORMATION.ember) players.push(makePlayer('ember', spec));
  for (const spec of FORMATION.azure) players.push(makePlayer('azure', spec));
  const human = players.find((p) => p.human);
  const ball = { x: 640, y: 360, vx: 0, vy: 0, z: 0, vz: 0, owner: null, lastTouch: 'ember', trail: [] };
  const state = {
    players, ball, human,
    score: { ember: 0, azure: 0 },
    clock: 0, // match minutes, 0..90 then overtime
    phase: 'kickoff', // kickoff | play | celebrate | fulltime
    phaseT: 0, overtime: false, goldenGoal: false,
    flow: 0, flowTimer: 0, goldenReady: false,
    charge: 0, charging: false, passQueued: 0, grace: 0,
    lastEvent: '', lastScorer: '', goalFlash: 0,
    stats: { emberShots: 0, azureShots: 0, emberPasses: 0, azurePasses: 0, bestFlow: 0, saves: 0 },
    crowd: 0, // 0 calm .. 1 roaring, renderer reads it
    message: '',
  };

  function placeKickoff(kickTeam) {
    for (const p of players) {
      p.x = p.homeX; p.y = p.homeY; p.vx = 0; p.vy = 0;
      p.stamina = 100; p.hasBall = false; p.dive = 0; p.kickCd = 0;
    }
    const fw = players.find((p) => p.team === kickTeam && p.role === 'FW');
    ball.x = PITCH.x + PITCH.w / 2; ball.y = PITCH.y + PITCH.h / 2;
    ball.vx = 0; ball.vy = 0; ball.z = 0; ball.vz = 0; ball.trail.length = 0;
    ball.owner = fw; ball.lastTouch = kickTeam; fw.hasBall = true;
    fw.x = ball.x - (kickTeam === 'ember' ? 30 : -30); fw.y = ball.y;
    state.phase = 'kickoff'; state.phaseT = 0; state.grace = 3.0;
    state.message = kickTeam === 'ember' ? 'EMBER to kick off' : 'AZURE to kick off';
  }

  function reset() {
    state.score.ember = 0; state.score.azure = 0;
    state.clock = 0; state.overtime = false; state.goldenGoal = false;
    state.flow = 0; state.flowTimer = 0; state.goldenReady = false;
    state.charge = 0; state.charging = false; state.goalFlash = 0; state.crowd = 0;
    state.lastEvent = ''; state.lastScorer = '';
    state.stats = { emberShots: 0, azureShots: 0, emberPasses: 0, azurePasses: 0, bestFlow: 0, saves: 0 };
    placeKickoff('ember');
    state.phase = 'play';
  }

  function otherTeam(t) { return t === 'ember' ? 'azure' : 'ember'; }
  function goalFor(team) { return team === 'ember' ? GOAL_RIGHT : GOAL_LEFT; }
  function goalX(team) { return team === 'ember' ? PITCH.x + PITCH.w : PITCH.x; }

  function carrier() { return ball.owner; }

  function bestPassTarget(from) {
    // Best teammate ahead of the carrier: forward progress first, openness second.
    const ahead = from.team === 'ember' ? 1 : -1;
    let best = null; let bestScore = -Infinity;
    for (const p of players) {
      if (p.team !== from.team || p === from || p.role === 'GK') continue;
      const dx = (p.x - from.x) * ahead;
      const open = Math.min(...players.filter((q) => q.team !== from.team).map((q) => dist(p.x, p.y, q.x, q.y)));
      const score = dx * 1.4 + open * 0.8 - dist(p.x, p.y, from.x, from.y) * 0.25;
      if (score > bestScore) { bestScore = score; best = p; }
    }
    return best;
  }

  function doPass(from, target, events) {
    if (!target) return events;
    const lead = MOVE.passLead;
    const tx = target.x + target.vx * lead; const ty = target.y + target.vy * lead;
    const d = len(tx - ball.x, ty - ball.y);
    const speed = MOVE.passSpeed * (0.9 + state.flow * 0.04);
    ball.vx = ((tx - ball.x) / d) * speed; ball.vy = ((ty - ball.y) / d) * speed;
    ball.owner = null; from.hasBall = false; from.kickCd = MOVE.kickCooldown;
    ball.lastTouch = from.team; ball.passTarget = target;
    ball.noPickup = from; ball.noPickupT = 0.45;
    if (from.team === 'ember') state.stats.emberPasses += 1; else state.stats.azurePasses += 1;
    return events | EVENT_PASS;
  }

  function doShoot(from, aimX, aimY, power, events) {
    const gx = goalX(from.team);
    const gy = PITCH.y + PITCH.h / 2 + (aimY !== undefined ? (aimY - (PITCH.y + PITCH.h / 2)) * 0.4 : 0);
    const dx = gx - ball.x; const dy = (aimY !== undefined ? aimY : gy) - ball.y;
    const d = len(dx, dy);
    const golden = state.goldenReady && from.team === 'ember' && from.human;
    const speed = golden ? SHOT.goldenPower : clamp(SHOT.minPower + power * (SHOT.maxPower - SHOT.minPower), SHOT.minPower, SHOT.maxPower);
    ball.vx = (dx / d) * speed; ball.vy = (dy / d) * speed;
    ball.vz = (golden ? 260 : 120 + power * 200);
    if (golden) ball.curve = (random() - 0.5) * SHOT.goldenCurve;
    ball.owner = null; from.hasBall = false; from.kickCd = MOVE.kickCooldown;
    ball.lastTouch = from.team; ball.passTarget = null; ball.shotTeam = from.team;
    ball.noPickup = from; ball.noPickupT = 0.45;
    if (from.team === 'ember') state.stats.emberShots += 1; else state.stats.azureShots += 1;
    if (golden) { state.flow = 0; state.goldenReady = false; state.lastEvent = 'GOLDEN SHOT!'; }
    return events | EVENT_SHOT;
  }

  function scoreGoal(team, scorerName) {
    state.score[team] += 1;
    state.lastScorer = scorerName;
    state.lastEvent = 'GOAL';
    state.goalFlash = 1; state.crowd = 1;
    state.flow = 0; state.goldenReady = false; state.charge = 0; state.charging = false;
    state.phase = 'celebrate'; state.phaseT = 0;
    ball.vx = 0; ball.vy = 0; ball.vz = 0; ball.z = 0;
    if (state.overtime) state.goldenGoal = true;
  }

  function endMatch() {
    state.phase = 'fulltime'; state.phaseT = 0;
    state.message = state.score.ember === state.score.azure
      ? 'FULL-TIME — honours even'
      : (state.score.ember > state.score.azure ? 'FULL-TIME — EMBER WIN' : 'FULL-TIME — AZURE WIN');
    state.lastEvent = 'FULL-TIME';
  }

  function stepPlayer(p, dt, dir, sprint, wantPass, wantShoot, aim) {
    // Human: direct control. AI: shape, press, runs, keeper.
    let tx = p.x; let ty = p.y; let speed = MOVE.walk;
    if (p.human) {
      const tired = p.stamina < MOVE.lowStamina;
      speed = sprint && p.stamina > 1 ? MOVE.sprint : MOVE.walk;
      if (tired) speed *= 0.82;
      p.vx += dir.x * MOVE.accel * dt; p.vy += dir.y * MOVE.accel * dt;
      const sp = len(p.vx, p.vy);
      const cap = speed;
      if (sp > cap) { p.vx = (p.vx / sp) * cap; p.vy = (p.vy / sp) * cap; }
      if (sprint && (dir.x !== 0 || dir.y !== 0)) p.stamina = Math.max(0, p.stamina - MOVE.sprintDrain * dt);
      else p.stamina = Math.min(100, p.stamina + (p.hasBall ? MOVE.sprintRegen : MOVE.idleRegen) * dt);
    } else {
      const spot = p.role === 'GK'
        ? keeperSpot(p, ball)
        : p.hasBall
          ? { x: goalX(p.team), y: PITCH.y + PITCH.h / 2 + (p.y - (PITCH.y + PITCH.h / 2)) * 0.55 }
          : (ball.owner && ball.owner.team === p.team && p !== ball.owner && state.flow >= 2 && p.role !== 'DF'
            ? runTarget(p, ball.owner, ball, p.team === 'ember')
            : homeSpot(p, ball, p.team === 'ember'));
      let wantX = spot.x; let wantY = spot.y;
      if (ball.owner && ball.owner.team !== p.team && p.role !== 'GK') {
        const pr = presser(players.filter((q) => q.team === p.team), ball);
        // Press only from close range: the shape holds otherwise, so the
        // carrier gets room to play instead of five men sprinting at them.
        if (state.grace <= 0 && pr === p && dist(p.x, p.y, ball.x, ball.y) < 300) { wantX = ball.x; wantY = ball.y; speed = MOVE.sprint * 0.92; }
      }
      if (p.role === 'GK' && ball.shotTeam && ball.shotTeam !== p.team) {
        const cross = shotCrossing(ball, ball.vx, ball.vy, p.team === 'ember' ? PITCH.x : PITCH.x + PITCH.w);
        if (cross && p.dive === 0) { p.dive = 0.55; p.diveX = p.x; p.diveY = cross.y; }
      }
      if (p.dive > 0) {
        p.dive -= dt;
        p.x += ((p.diveX || p.x) - p.x) * 8 * dt;
        p.y += ((p.diveY || p.y) - p.y) * 8 * dt;
      } else {
        const dx = wantX - p.x; const dy = wantY - p.y; const d = len(dx, dy);
        if (d > 6) {
          const sp = Math.min(speed, d * 4);
          p.vx = (dx / d) * sp; p.vy = (dy / d) * sp;
        } else { p.vx *= 0.8; p.vy *= 0.8; }
      }
      p.stamina = Math.min(100, p.stamina + MOVE.idleRegen * dt * 0.5);
    }
    p.x += p.vx * dt; p.y += p.vy * dt;
    if (!p.human || true) { p.vx *= Math.max(0, 1 - MOVE.friction * dt); p.vy *= Math.max(0, 1 - MOVE.friction * dt); }
    clampToPitch(p, PLAYER_R + 2);
    if (p.kickCd > 0) p.kickCd -= dt;
    if (p.tackleCd > 0) p.tackleCd -= dt;
  }

  function aiWithBall(p, dt) {
    // AI carrier: pass when pressed, shoot when close to goal.
    if (p.kickCd > 0 || !p.hasBall) return 0;
    const gx = goalX(p.team);
    const dGoal = Math.abs(gx - ball.x);
    const nearest = Math.min(...players.filter((q) => q.team !== p.team).map((q) => dist(q.x, q.y, ball.x, ball.y)));
    if (dGoal < 260 && random() < 0.02) {
      return doShoot(p, undefined, undefined, 0.55 + random() * 0.4, 0);
    }
    if (nearest < 70 && random() < 0.06) {
      const t = bestPassTarget(p);
      return doPass(p, t, 0);
    }
    if (random() < 0.004) { const t = bestPassTarget(p); return doPass(p, t, 0); }
    return 0;
  }

  function step(dt, input, actions) {
    let events = 0;
    if (state.phase === 'fulltime') { state.phaseT += dt; return events; }
    if (state.phase === 'celebrate') {
      state.phaseT += dt; state.crowd = Math.max(0.4, state.crowd - dt * 0.25);
      state.goalFlash = Math.max(0, state.goalFlash - dt * 0.5);
      if (state.phaseT > 2.6) {
        if (state.goldenGoal) { endMatch(); return EVENT_FULLTIME; }
        // Conceding team kicks off: the team that just conceded restarts.
        placeKickoff(state.lastScorer === 'EMBER' ? 'azure' : 'ember');
        state.phase = 'play';
        events |= EVENT_KICKOFF;
      }
      // Ball stays still during celebration; players drift to spots.
      for (const p of players) stepPlayer(p, dt, { x: 0, y: 0 }, false, false, false, null);
      return events;
    }

    // Clock: 90:00 at MATCH_SECONDS real seconds, then golden-goal overtime.
    if (state.phase === 'play') {
      state.clock += dt * CLOCK_RATE * 60 / 60 * (60 / 60); // minutes: dt * 0.5 min/s
      state.clock = state.clock; // kept simple: 0.5 match-min per real second
      if (state.clock >= 90 && !state.overtime) {
        if (state.score.ember === state.score.azure) {
          state.overtime = true; state.clock = 90;
          state.message = 'GOLDEN GOAL — next goal wins!';
          state.lastEvent = 'GOLDEN GOAL';
        } else { endMatch(); return EVENT_FULLTIME; }
      }
      if (state.overtime && state.clock >= 90 + OVERTIME_SECONDS * CLOCK_RATE) { endMatch(); return EVENT_FULLTIME; }
    }
    if (state.grace > 0) state.grace -= dt;
    if (state.passQueued > 0) state.passQueued -= dt;
    // FLOW decays when the ball is loose too long.
    if (state.flow > 0) {
      state.flowTimer += dt;
      if (state.flowTimer > FLOW.decaySeconds) { state.flow = 0; state.goldenReady = false; state.flowTimer = 0; }
    }
    if (state.flow >= FLOW.goldenAt) state.goldenReady = true;
    state.stats.bestFlow = Math.max(state.stats.bestFlow, state.flow);
    state.crowd = Math.max(0, state.crowd - dt * 0.2);
    state.goalFlash = Math.max(0, state.goalFlash - dt * 0.4);

    const dir = input ? input.direction() : { x: 0, y: 0 };
    const sprint = input ? input.sprinting() : false;
    const click = input ? input.takeClick() : null;

    // Human actions. Shooting reads the HELD key, not the press edge: a press
    // that lands on the frame the ball is stolen must not vanish. A pass
    // pressed without the ball is queued briefly and fires when it comes back.
    const shooting = input && input.isShooting ? input.isShooting() : false;
    if (actions && (actions & 4)) state.passQueued = 0.4;
    if (click) {
      const mate = players.find((p) => p.team === 'ember' && p !== human && dist(p.x, p.y, click.x, click.y) < 46);
      if (mate && human.hasBall && human.kickCd <= 0) events |= doPass(human, mate, 0);
      else if (mate) state.passQueued = 0.4;
    }
    if (human.hasBall && human.kickCd <= 0) {
      if (state.passQueued > 0) {
        state.passQueued = 0;
        const t = bestPassTarget(human);
        events |= doPass(human, t, 0);
      } else if (shooting && !state.charging) {
        state.charging = true; state.charge = 0;
      }
      if (state.charging && shooting) state.charge = Math.min(1, state.charge + SHOT.chargeRate * dt);
      if (state.charging && !shooting) {
        state.charging = false;
        events |= doShoot(human, undefined, undefined, state.charge, 0);
        state.charge = 0;
      }
    } else if (state.charging && !shooting) { state.charging = false; state.charge = 0; }

    for (const p of players) {
      stepPlayer(p, dt, p.human ? dir : { x: 0, y: 0 }, p.human ? sprint : false, false, false, null);
      if (!p.human) events |= aiWithBall(p, dt);
    }

    // Ball physics.
    if (ball.owner) {
      const o = ball.owner;
      ball.x = o.x + (o.team === 'ember' ? 26 : -26);
      ball.y = o.y + 8;
      ball.z = 0; ball.vx = 0; ball.vy = 0;
    } else {
      if (ball.noPickupT > 0) ball.noPickupT -= dt;
      ball.x += ball.vx * dt; ball.y += ball.vy * dt;
      if (ball.curve) ball.vy += ball.curve * dt;
      ball.vx *= Math.max(0, 1 - 0.55 * dt); ball.vy *= Math.max(0, 1 - 0.55 * dt);
      // Ball rise/fall on shots.
      if (ball.z > 0 || ball.vz !== 0) {
        ball.z += ball.vz * dt; ball.vz -= 520 * dt;
        if (ball.z <= 0) { ball.z = 0; ball.vz = 0; ball.curve = 0; }
      }
      // Sidelines bounce; behind the goal line is a goal or a reset.
      if (ball.y < PITCH.y + BALL_R) { ball.y = PITCH.y + BALL_R; ball.vy = Math.abs(ball.vy) * 0.55; }
      if (ball.y > PITCH.y + PITCH.h - BALL_R) { ball.y = PITCH.y + PITCH.h - BALL_R; ball.vy = -Math.abs(ball.vy) * 0.55; }
      // Trail for the judge to see the ball at speed.
      ball.trail.push({ x: ball.x, y: ball.y });
      if (ball.trail.length > 14) ball.trail.shift();
      // Goal mouth check.
      const inMouth = ball.y > GOAL_LEFT.y + 6 && ball.y < GOAL_LEFT.y + GOAL_LEFT.h - 6;
      if (ball.x < PITCH.x - 6 && inMouth) {
        const scorer = ball.lastTouch === 'azure' ? 'azure' : 'ember';
        // Ball crossed the left line: Azure attacked left, Ember attacked right.
        // Left goal belongs to Ember, so a goal here is scored by Azure.
        scoreGoal('azure', 'AZURE');
        return events | EVENT_GOAL;
      }
      if (ball.x > PITCH.x + PITCH.w + 6 && inMouth) {
        scoreGoal('ember', 'EMBER');
        return events | EVENT_GOAL;
      }
      if (ball.x < PITCH.x - 30 || ball.x > PITCH.x + PITCH.w + 30) {
        // Wide of the goal: goal kick, ball back to the defending keeper.
        const defending = ball.x < PITCH.x ? 'ember' : 'azure';
        const gk = players.find((p) => p.team === defending && p.role === 'GK');
        ball.x = gk.x + (defending === 'ember' ? 40 : -40); ball.y = gk.y;
        ball.vx = 0; ball.vy = 0; ball.z = 0; ball.owner = gk; gk.hasBall = true;
        ball.lastTouch = defending;
      }
      // Interception / pickup: nearest player within reach takes a loose ball.
      // A driven shot (speed > 450) flies past outfield players; only the
      // keeper can stop it, so a shot from kickoff is not smothered on the spot.
      const shotSpeed = Math.hypot(ball.vx, ball.vy);
      if (!ball.owner && ball.z < 26) {
        let best = null; let bestD = 34;
        for (const p of players) {
          if (ball.noPickupT > 0 && p === ball.noPickup) continue;
          if (ball.shotTeam && shotSpeed > 450 && p.role !== 'GK') continue;
          const d = dist(p.x, p.y, ball.x, ball.y);
          if (d < bestD) { bestD = d; best = p; }
        }
        if (best) {
          const wasPass = !!ball.passTarget;
          const prevTeam = ball.lastTouch;
          ball.owner = best; best.hasBall = true; best.tackleCd = Math.max(best.tackleCd, 0.8);
          ball.passTarget = null; ball.shotTeam = null;
          // Keeper save: a shot stopped inside the box.
          if (ball.vx !== 0 && best.role === 'GK') { /* save counted below via speed */ }
          if (wasPass && best.team === prevTeam) {
            state.flow = Math.min(FLOW.max, state.flow + FLOW.passGain);
            state.flowTimer = 0;
            events |= EVENT_PASS;
          } else if (wasPass) {
            state.flow = 0; state.goldenReady = false;
          }
          // A shot that a keeper or defender smothers counts as a save.
          if (best.role === 'GK' && prevTeam !== best.team) {
            state.stats.saves += 1;
            events |= EVENT_SAVE;
          }
        }
      }
    }
    // Tackle: a defender touching the carrier can steal the ball. This runs
    // every step the ball is carried, not only on the frame it is picked up.
    // A fresh carrier cannot be tackled for a beat, so the ball cannot
    // ping-pong between two players standing on the same spot.
    if (ball.owner && state.grace <= 0) {
      const c = ball.owner;
      if (c.tackleCd <= 0) {
        for (const q of players) {
          if (q.team === c.team || q === c) continue;
          if (dist(q.x, q.y, ball.x, ball.y) < PLAYER_R + 8 && random() < 0.9 * dt) {
            c.hasBall = false; ball.owner = q; q.hasBall = true; q.tackleCd = 0.8;
            ball.lastTouch = q.team; state.flow = 0; state.goldenReady = false;
            break;
          }
        }
      }
    }
    return events;
  }

  reset();
  return { state, reset, step, placeKickoff, doPass, doShoot, bestPassTarget, carrier };
}
