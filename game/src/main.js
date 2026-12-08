// Boot and the one loop: input is read every frame, the world advances in
// fixed 1/60 s steps (several in a slow frame, none in a fast one), and the
// renderer paints what is there. The game moves between four screens: title,
// play, paused and full-time. A goal freezes the world for a beat (hit-stop)
// while the shake and the crowd carry the moment, then play resumes.
//
// ?seed=N fixes the pattern. ?shot=start|pass|shot|end (with &seed=N) stages
// that scene instead of running the loop, paints it twice and sets
// window.__shotReady for a screenshot.
import { STEP } from './config.js';
import { createRandom } from './random.js';
import { createAudio } from './audio.js';
import { createWorld, EVENT_GOAL, EVENT_PASS, EVENT_SHOT, EVENT_FULLTIME, EVENT_SAVE } from './world.js';
import {
  ACTION_CONFIRM, ACTION_PAUSE, ACTION_RESTART, ACTION_MUTE, createInput,
} from './input.js';
import { createRenderer, SCREEN_OVER, SCREEN_PAUSED, SCREEN_PLAY, SCREEN_TITLE } from './render.js';
import { stageShot } from './shots.js';

const MAX_FRAME = 0.25;
const HIT_STOP_MS = 90;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const world = createWorld(createRandom(seed));
const renderer = createRenderer(canvas);
const audio = createAudio();

function bestLine() {
  const s = world.state.stats;
  return `Best FLOW so far: x${s.bestFlow} · Last result: EMBER ${world.state.score.ember} – ${world.state.score.azure} AZURE`;
}

function runShot(name) {
  const scene = stageShot(name, world);
  let painted = 0;
  function paint() {
    renderer.draw(world.state, scene.screen, scene.best || bestLine());
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  const input = createInput(canvas);
  let screen = SCREEN_TITLE;
  let accumulator = 0;
  let last = performance.now();
  let hitStopUntil = 0;

  function announce(message) { status.textContent = message; }

  function startGame() {
    audio.unlock();
    world.reset();
    screen = SCREEN_PLAY;
    announce('Kick off. You are Ember number 10. Chain passes to build FLOW.');
  }

  function endGame() {
    screen = SCREEN_OVER;
    audio.whistle(true);
    const s = world.state.score;
    announce(`Full time. Ember ${s.ember}, Azure ${s.azure}. Press R to play again.`);
  }

  function handleActions() {
    const actions = input.takeActions();
    if (actions & ACTION_MUTE) {
      const muted = audio.toggleMute();
      announce(muted ? 'Muted.' : 'Sound on.');
    }
    if (actions & ACTION_RESTART && screen !== SCREEN_TITLE) startGame();
    else if (actions & ACTION_CONFIRM && (screen === SCREEN_TITLE || screen === SCREEN_OVER)) startGame();
    else if (actions & ACTION_PAUSE && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED; announce('Paused.');
    } else if (actions & (ACTION_PAUSE | ACTION_CONFIRM) && screen === SCREEN_PAUSED) {
      screen = SCREEN_PLAY; announce('Playing.');
    }
    return actions;
  }

  function step(actions) {
    const events = world.step(STEP, input, actions);
    if (events & EVENT_GOAL) {
      const s = world.state;
      renderer.addTrauma(0.9);
      audio.goal(); audio.crowd(true);
      hitStopUntil = performance.now() + HIT_STOP_MS;
      announce(`Goal! ${s.lastScorer}. Ember ${s.score.ember}, Azure ${s.score.azure}.`);
    }
    if (events & EVENT_SHOT) {
      renderer.addTrauma(0.35);
      audio.kick(world.state.charge || 0.7);
    }
    if (events & EVENT_PASS) audio.pass();
    if (events & EVENT_SAVE) { renderer.addTrauma(0.4); announce('Saved by the keeper!'); }
    if (events & EVENT_FULLTIME) endGame();
    if (world.state.phase === 'fulltime' && screen === SCREEN_PLAY) endGame();
  }

  function frame(now) {
    requestAnimationFrame(frame);
    accumulator += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    const actions = handleActions();
    if (screen === SCREEN_PLAY) {
      if (now < hitStopUntil) { accumulator = 0; }
      else {
        while (accumulator >= STEP) {
          step(actions);
          accumulator -= STEP;
          if (screen !== SCREEN_PLAY) break;
        }
      }
    } else {
      accumulator = 0;
    }
    renderer.draw(world.state, screen, bestLine());
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED; announce('Paused.');
    }
  });

  announce('Golden Hour Derby. Press Enter or click to kick off.');
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
