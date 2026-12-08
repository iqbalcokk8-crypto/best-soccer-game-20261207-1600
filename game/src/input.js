// Keyboard + mouse, read every frame. WASD/arrows move, X passes to the best
// teammate ahead, Space hold-and-release shoots, Shift sprints, click a
// teammate to pass to them (or click open grass to aim a shot), P pauses,
// R restarts, M mutes, Enter/click starts. Actions are edge-triggered bits
// the loop consumes once, so a held key never double-fires.
export const ACTION_CONFIRM = 1;
export const ACTION_PAUSE = 2;
export const ACTION_PASS = 4;
export const ACTION_SHOOT_PRESS = 8;
export const ACTION_SHOOT_RELEASE = 16;
export const ACTION_RESTART = 32;
export const ACTION_MUTE = 64;

export function createInput(canvas) {
  const keys = new Set();
  let actions = 0;
  let click = null; // {x, y} in logical 1280x720 coords, consumed by the loop
  let mouse = { x: 640, y: 360 };
  let shooting = false;

  function toLogical(event) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * 1280,
      y: ((event.clientY - rect.top) / rect.height) * 720,
    };
  }
  function down(e) {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
    keys.add(e.key.length === 1 ? e.key.toLowerCase() : e.key);
    if (e.key === ' ' || e.key === 'Enter') {
      if (!e.repeat) {
        if (e.key === ' ') { actions |= ACTION_SHOOT_PRESS; shooting = true; }
        else actions |= ACTION_CONFIRM;
      }
    }
    if ((e.key === 'x' || e.key === 'X') && !e.repeat) actions |= ACTION_PASS;
    if ((e.key === 'p' || e.key === 'P') && !e.repeat) actions |= ACTION_PAUSE;
    if ((e.key === 'r' || e.key === 'R') && !e.repeat) actions |= ACTION_RESTART;
    if ((e.key === 'm' || e.key === 'M') && !e.repeat) actions |= ACTION_MUTE;
  }
  function up(e) {
    keys.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key);
    if (e.key === ' ') { actions |= ACTION_SHOOT_RELEASE; shooting = false; }
  }
  function onMouseDown(e) { click = toLogical(e); mouse = click; actions |= ACTION_CONFIRM; }
  function onMouseMove(e) { mouse = toLogical(e); }

  window.addEventListener('keydown', down);
  window.addEventListener('keyup', up);
  canvas.addEventListener('mousedown', onMouseDown);
  canvas.addEventListener('mousemove', onMouseMove);

  return {
    direction() {
      let x = 0; let y = 0;
      if (keys.has('a') || keys.has('ArrowLeft')) x -= 1;
      if (keys.has('d') || keys.has('ArrowRight')) x += 1;
      if (keys.has('w') || keys.has('ArrowUp')) y -= 1;
      if (keys.has('s') || keys.has('ArrowDown')) y += 1;
      if (x !== 0 && y !== 0) { x *= 0.7071; y *= 0.7071; }
      return { x, y };
    },
    sprinting() { return keys.has('Shift'); },
    isShooting() { return shooting; },
    takeActions() { const a = actions; actions = 0; return a; },
    takeClick() { const c = click; click = null; return c; },
    mousePos() { return mouse; },
  };
}
