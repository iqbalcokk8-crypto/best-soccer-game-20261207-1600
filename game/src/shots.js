// Deterministic staging for the four screenshots: each scene sets the world
// to a fixed, readable moment and paints it twice, then sets
// window.__shotReady. The live game never uses these paths. Seeds are fixed
// so the same query always renders the same frame.
import { SCREEN_TITLE, SCREEN_PLAY, SCREEN_OVER } from './render.js';
import { PITCH } from './config.js';

function setScore(world, ember, azure, clock, flow, overtime) {
  const s = world.state;
  s.score.ember = ember; s.score.azure = azure; s.clock = clock;
  s.flow = flow; s.goldenReady = flow >= 5; s.flowTimer = 0;
  s.overtime = !!overtime; s.phase = 'play';
}

export function stageShot(name, world) {
  const s = world.state;
  const ember = s.players.filter((p) => p.team === 'ember');
  const azure = s.players.filter((p) => p.team === 'azure');
  const ball = s.ball;
  const place = (list, spots) => {
    list.forEach((p, i) => { p.x = spots[i][0]; p.y = spots[i][1]; p.vx = 0; p.vy = 0; p.hasBall = false; p.stamina = 60 + i * 8; });
  };
  if (name === 'start') {
    world.reset();
    s.clock = 0; s.flow = 0; s.goldenReady = false;
    s.message = 'EMBER to kick off — click or press Enter';
    return { screen: SCREEN_TITLE, best: 'Best FLOW so far: x5 · Best result: EMBER 3 – 2 AZURE' };
  }
  if (name === 'pass') {
    // FLOW x3: a through-ball is travelling between two Ember shirts while
    // Azure press. Score 1-0, 34:07, both goals and both teams in frame.
    world.reset();
    setScore(world, 1, 0, 34.12, 3, false);
    place(ember, [[300, 300], [210, 210], [210, 510], [470, 360], [640, 300]]);
    place(azure, [[1080, 360], [900, 240], [900, 480], [760, 360], [700, 470]]);
    const carrier = ember[3]; carrier.hasBall = false;
    ball.owner = null; ball.x = 560; ball.y = 330; ball.vx = 640; ball.vy = 60; ball.z = 0;
    ball.passTarget = ember[4]; ball.lastTouch = 'ember';
    ball.trail = [{ x: 500, y: 318 }, { x: 520, y: 322 }, { x: 540, y: 326 }];
    s.message = '';
    return { screen: SCREEN_PLAY, best: 0 };
  }
  if (name === 'shot') {
    // GOLDEN SHOT: FLOW x5, the ball rises toward the Azure goal, the keeper
    // dives, the crowd is up. Score 2-1, 78:12.
    world.reset();
    setScore(world, 2, 1, 78.2, 5, false);
    place(ember, [[420, 300], [260, 220], [260, 500], [560, 360], [860, 340]]);
    place(azure, [[1060, 360], [920, 260], [920, 460], [800, 360], [700, 300]]);
    const gk = azure[0]; gk.dive = 0.5; gk.diveX = 1060; gk.diveY = 300; gk.y = 330;
    const shooter = ember[4]; shooter.hasBall = false;
    ball.owner = null; ball.x = 980; ball.y = 330; ball.vx = 900; ball.vy = -40;
    ball.z = 34; ball.vz = 120; ball.shotTeam = 'ember'; ball.lastTouch = 'ember';
    ball.trail = [{ x: 880, y: 338 }, { x: 910, y: 335 }, { x: 940, y: 333 }, { x: 960, y: 331 }];
    s.crowd = 0.9; s.lastEvent = 'GOLDEN SHOT!';
    return { screen: SCREEN_PLAY, best: 0 };
  }
  // end: full-time, EMBER 3-2 AZURE, stats panel, crowd roaring.
  world.reset();
  setScore(world, 3, 2, 90, 5, false);
  s.stats = { emberShots: 14, azureShots: 9, emberPasses: 61, azurePasses: 47, bestFlow: 5, saves: 4 };
  s.phase = 'fulltime';
  place(ember, [[300, 300], [210, 210], [210, 510], [470, 360], [640, 300]]);
  place(azure, [[1080, 360], [900, 240], [900, 480], [760, 360], [700, 470]]);
  ball.owner = null; ball.x = 640; ball.y = 360; ball.vx = 0; ball.vy = 0; ball.z = 0;
  s.crowd = 1; s.lastEvent = 'FULL-TIME';
  return { screen: SCREEN_OVER, best: 0 };
}
