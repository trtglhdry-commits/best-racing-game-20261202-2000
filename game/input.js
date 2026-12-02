// input.js — keyboard + mouse, unified into game actions. Keys are read
// as a live set so holding a key steers continuously; clicks are
// delivered as a queue of points the menu code tests against buttons.

export function createInput(canvas) {
  const keys = new Set();
  const clicks = [];
  let lastKey = '';

  const GAME_KEYS = new Set([
    'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ',
    'w', 'a', 's', 'd', 'W', 'A', 'S', 'D',
  ]);

  function onKeyDown(e) {
    if (GAME_KEYS.has(e.key)) e.preventDefault();
    keys.add(e.key.length === 1 ? e.key.toLowerCase() : e.key);
    lastKey = e.key;
  }
  function onKeyUp(e) {
    keys.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key);
  }
  function onPointerDown(e) {
    const r = canvas.getBoundingClientRect();
    clicks.push({
      x: (e.clientX - r.left) * (canvas.width / r.width),
      y: (e.clientY - r.top) * (canvas.height / r.height),
    });
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  canvas.addEventListener('pointerdown', onPointerDown);

  function drive() {
    return {
      up: keys.has('ArrowUp') || keys.has('w'),
      down: keys.has('ArrowDown') || keys.has('s'),
      left: keys.has('ArrowLeft') || keys.has('a'),
      right: keys.has('ArrowRight') || keys.has('d'),
      drift: keys.has(' '),
    };
  }

  return {
    keys, drive,
    pressed(key) { return keys.has(key); },
    consumeClicks() { return clicks.splice(0, clicks.length); },
    consumeKey() { const k = lastKey; lastKey = ''; return k; },
  };
}
