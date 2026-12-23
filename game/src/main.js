'use strict';
/* Lantern Wharf Kart Cup — an original top-down kart racer.
   One moonlit harbour circuit fits the whole 1280x480 frame: eight karts,
   three laps, item crates, soap slicks, pepper-flare boosts and bubble
   shields. Canvas 2D + WebAudio synth only; no files, no network. */
const cv = document.getElementById('game');
let ctx = cv.getContext('2d');
const W = 1280, H = 480;
const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
function angDiff(a, b) { let d = (a - b) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; }
// Deterministic RNG so staged screenshot states and scenery never drift.
let seed = 20261223;
function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }

/* ---------- track: closed Catmull-Rom spline through harbour waypoints ---------- */
const WAY = [
  [205, 322], [268, 196], [452, 128], [668, 150], [842, 112], [1042, 132],
  [1148, 222], [1092, 348], [884, 398], [648, 358], [448, 402], [272, 392],
];
const TRACK_W = 98;                 // asphalt width in px
const SAMPLES = 900;
const centre = [];
for (let i = 0; i < SAMPLES; i++) {
  const t = (i / SAMPLES) * WAY.length;
  const i0 = Math.floor(t), f = t - i0;
  const p = (k) => WAY[((i0 + k) % WAY.length + WAY.length) % WAY.length];
  const [a, b, c, d] = [p(-1), p(0), p(1), p(2)];
  const cr = (u, v, w, x) => 0.5 * ((2 * v) + (-u + w) * f + (2 * u - 5 * v + 4 * w - x) * f * f + (-u + 3 * v - 3 * w + x) * f * f * f);
  centre.push({ x: cr(a[0], b[0], c[0], d[0]), y: cr(a[1], b[1], c[1], d[1]) });
}
for (let i = 0; i < SAMPLES; i++) {
  const n = centre[(i + 1) % SAMPLES], p = centre[(i - 1 + SAMPLES) % SAMPLES];
  centre[i].ang = Math.atan2(n.y - p.y, n.x - p.x);
  centre[i].nx = -Math.sin(centre[i].ang); centre[i].ny = Math.cos(centre[i].ang);
}
const START_I = 24;                  // start/finish line sample index
function at(idx, lane) {
  const s = centre[((Math.round(idx) % SAMPLES) + SAMPLES) % SAMPLES];
  return { x: s.x + s.nx * lane, y: s.y + s.ny * lane, ang: s.ang };
}
function nearest(x, y, hint) {
  let best = hint, bd = 1e12;
  for (let k = -70; k <= 70; k++) {
    const i = ((hint + k) % SAMPLES + SAMPLES) % SAMPLES;
    const dx = centre[i].x - x, dy = centre[i].y - y, d = dx * dx + dy * dy;
    if (d < bd) { bd = d; best = i; }
  }
  return { idx: best, dist: Math.sqrt(bd) };
}

/* ---------- racers ---------- */
const RACERS = [
  { name: 'YOU · Pip', body: '#e63b2e', suit: '#ffd23e', ai: 0 },
  { name: 'Momo', body: '#2e9be6', suit: '#ffffff', ai: 0.965 },
  { name: 'Skipper Moss', body: '#27b06b', suit: '#0d3b2e', ai: 0.955 },
  { name: 'Vespa', body: '#9b4de6', suit: '#ffe3f2', ai: 0.945 },
  { name: 'Old Tom', body: '#f28c28', suit: '#274156', ai: 0.935 },
  { name: 'Lulu', body: '#ef5da8', suit: '#fff3b0', ai: 0.925 },
  { name: 'Finn', body: '#17b8b0', suit: '#083b4c', ai: 0.915 },
  { name: 'Baron Coal', body: '#3a3f4a', suit: '#e63b2e', ai: 0.905 },
];
const ITEMS = [
  { id: 'flare', label: 'PEPPER FLARE', icon: '▲', colour: '#ff7a1a', blurb: 'boost!' },
  { id: 'slick', label: 'SOAP SLICK', icon: '●', colour: '#7fe3ff', blurb: 'drop behind' },
  { id: 'bubble', label: 'BUBBLE SHIELD', icon: '◎', colour: '#b8f1ff', blurb: 'blocks one soap slick' },
];
let karts = [], crates = [], slicks = [], particles = [], floaters = [];
let mode = 'title';                  // title | count | race | done
let countT = 0, raceT = 0, lastLapT = 0, bestLap = 0, msg = '', msgT = 0;
let muted = false, paused = false, finishedAt = 0, revHeld = 0;
const TOTAL_LAPS = 3;
const keys = {};
let mouse = { x: 640, y: 240, down: false };

function makeKart(i, gridPos) {
  const row = Math.floor(gridPos / 2), lane = gridPos % 2 === 0 ? -24 : 24;
  const spot = at(START_I - 36 - row * 32, lane);
  return {
    i, name: RACERS[i].name, body: RACERS[i].body, suit: RACERS[i].suit,
    x: spot.x, y: spot.y, ang: spot.ang, speed: 0, idx: START_I - 36 - row * 32,
    prog: -(36 + row * 32), lap: 1, cp: 0, item: null, boostT: 0, spinT: 0,
    shield: false, finished: 0, lanePref: (i % 3 - 1) * 22, wob: rnd() * TAU,
    aiSkill: RACERS[i].ai, drift: 0,
  };
}
function resetRace() {
  seed = 20261223;
  const order = [3, 1, 2, 0, 4, 5, 6, 7];   // player starts 4th on the grid
  karts = order.map((ri, gp) => makeKart(ri, gp));
  crates = [];
  for (const base of [150, 330, 520, 700, 845]) {
    for (const [lane, off] of [[-31, -10], [0, 0], [31, 10]]) {
      const s = at(base + off, lane);
      crates.push({ x: s.x, y: s.y, idx: base + off, lane, alive: true, respawn: 0, bob: rnd() * TAU });
    }
  }
  slicks = []; particles = []; floaters = [];
  raceT = 0; lastLapT = 0; bestLap = 0; finishedAt = 0;
  msg = ''; msgT = 0; paused = false;
}
function player() { return karts.find((k) => k.i === 0); }
function standings() {
  return [...karts].sort((a, b) =>
    (b.finished ? 1e9 - b.finished : b.prog + (b.lap - 1) * SAMPLES) -
    (a.finished ? 1e9 - a.finished : a.prog + (a.lap - 1) * SAMPLES));
}
function say(text, secs) { msg = text; msgT = secs || 2.2; }
function floater(x, y, text, colour) { floaters.push({ x, y, text, colour, t: 0 }); }

/* ---------- WebAudio synth (engine hum, pickups, fanfare) ---------- */
let AC = null, engineOsc = null, engineGain = null;
function audio() {
  if (AC || muted) return;
  try {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    engineOsc = AC.createOscillator(); engineOsc.type = 'sawtooth';
    engineGain = AC.createGain(); engineGain.gain.value = 0;
    const filt = AC.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 520;
    engineOsc.connect(filt).connect(engineGain).connect(AC.destination);
    engineOsc.start();
  } catch (e) { AC = null; }
}
function beep(freq, dur, type, vol, slideTo) {
  if (!AC || muted) return;
  const o = AC.createOscillator(), g = AC.createGain(), t = AC.currentTime;
  o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(vol || 0.12, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(AC.destination); o.start(t); o.stop(t + dur + 0.02);
}
const sfx = {
  pickup() { beep(880, 0.12, 'triangle', 0.14, 1320); },
  boost() { beep(220, 0.45, 'sawtooth', 0.1, 880); },
  spin() { beep(700, 0.4, 'square', 0.08, 140); },
  lap() { beep(660, 0.14, 'triangle', 0.14); setTimeout(() => beep(990, 0.2, 'triangle', 0.14), 130); },
  count(final) { beep(final ? 1046 : 523, final ? 0.5 : 0.18, 'square', 0.1); },
  win() { [523, 659, 784, 1046, 784, 1046].forEach((f, i) => setTimeout(() => beep(f, 0.28, 'triangle', 0.15), i * 150)); },
};

/* ---------- items ---------- */
function giveItem(k) {
  // Catch-up draw: trailing karts (5th or lower) get boosts 62% vs 42%.
  const pos = standings().indexOf(k);
  const roll = rnd();
  k.item = roll < (pos >= 5 ? 0.62 : 0.42) ? ITEMS[0] : roll < 0.78 ? ITEMS[1] : ITEMS[2];
  if (k.i === 0) { sfx.pickup(); floater(k.x, k.y - 34, k.item.label + '!', k.item.colour); }
}
function useItem(k) {
  if (!k.item || k.spinT > 0 || k.finished) return;
  const it = k.item; k.item = null;
  if (it.id === 'flare') {
    k.boostT = 1.6;
    if (k.i === 0) { sfx.boost(); say('PEPPER FLARE — BOOST!', 1.4); }
  } else if (it.id === 'slick') {
    slicks.push({ x: k.x - Math.cos(k.ang) * 30, y: k.y - Math.sin(k.ang) * 30, owner: k.i, t: 0 });
    if (k.i === 0) say('Soap slick dropped!', 1.4);
  } else {
    k.shield = true;
    if (k.i === 0) { beep(1174, 0.2, 'sine', 0.12); say('Bubble shield up!', 1.4); }
  }
}

/* ---------- simulation ---------- */
function stepKart(k, dt) {
  const near = nearest(k.x, k.y, k.idx);
  const prevIdx = k.idx;
  let delta = near.idx - prevIdx;
  if (delta > SAMPLES / 2) delta -= SAMPLES;
  if (delta < -SAMPLES / 2) delta += SAMPLES;
  k.idx = near.idx; k.prog += delta;
  const offTrack = near.dist > TRACK_W / 2 - 6;
  // Lap / checkpoint bookkeeping: quarters must be visited in order.
  const rel = ((k.idx - START_I) % SAMPLES + SAMPLES) % SAMPLES;
  const quarter = Math.floor(rel / (SAMPLES / 4));
  if (quarter === (k.cp + 1) % 4) k.cp = quarter;
  if (k.cp === 3 && rel < SAMPLES / 8 && !k.finished) {
    k.cp = 0; k.lap += 1;
    if (k.i === 0) {
      const lapTime = raceT - lastLapT; lastLapT = raceT;
      if (!bestLap || lapTime < bestLap) bestLap = lapTime;
      if (k.lap > TOTAL_LAPS) { /* handled below */ }
      else if (k.lap === TOTAL_LAPS) { say('FINAL LAP!', 2.4); sfx.lap(); }
      else { say('LAP ' + k.lap + ' / ' + TOTAL_LAPS, 2); sfx.lap(); }
    }
    if (k.lap > TOTAL_LAPS) {
      k.finished = raceT;
      if (k.i === 0) { finishedAt = raceT; mode = 'done'; sfx.win(); }
    }
  }

  let steer = 0, throttle = 0, braking = false;
  if (k.spinT > 0) {
    k.spinT -= dt; k.ang += 11 * dt; k.speed = Math.max(0, k.speed - 260 * dt);
  } else if (k.i === 0 && mode === 'race' && !k.finished) {
    if (keys.ArrowLeft || keys.KeyA) steer -= 1;
    if (keys.ArrowRight || keys.KeyD) steer += 1;
    if (keys.ArrowUp || keys.KeyW) throttle = 1;
    if (keys.ArrowDown || keys.KeyS) braking = true;
    if (mouse.down) {  // hold mouse: steer toward pointer, auto-accelerate
      const want = Math.atan2(mouse.y - k.y, mouse.x - k.x);
      steer = clamp(angDiff(want, k.ang) * 2.2, -1, 1);
      throttle = 1;
    }
    const wasDrifting = k.drift;
    k.drift = (keys.ShiftLeft || keys.ShiftRight) && Math.abs(steer) > 0 && k.speed > 130 ? 1 : 0;
    if (k.drift) k.driftCharge = (k.driftCharge || 0) + dt;
    if (wasDrifting && !k.drift) {  // releasing a held drift fires a mini-turbo
      if ((k.driftCharge || 0) > 0.65) { k.boostT = Math.max(k.boostT, 0.75); say('DRIFT MINI-TURBO!', 1.3); sfx.boost(); }
      k.driftCharge = 0;
    }
  } else if (!k.finished) {
    // AI: chase a point ahead on the centreline, lane wandering by sine.
    const look = 34 + k.speed * 0.16;
    const lane = k.lanePref + Math.sin(raceT * 0.35 + k.wob) * 16;
    const tgt = at(k.idx + look, lane);
    const want = Math.atan2(tgt.y - k.y, tgt.x - k.x);
    steer = clamp(angDiff(want, k.ang) * 2.4, -1, 1);
    throttle = 1;
    if (Math.abs(angDiff(want, k.ang)) > 0.85) braking = true;
    if (k.item && rnd() < dt * 0.25) useItem(k);
  } else { throttle = 0.55; const tgt = at(k.idx + 40, k.lanePref); steer = clamp(angDiff(Math.atan2(tgt.y - k.y, tgt.x - k.x), k.ang) * 2, -1, 1); }

  const p = player();
  let top = k.i === 0 ? 268 : 262 * k.aiSkill;
  if (k.i !== 0 && p) {  // gentle rubber-banding keeps the pack honest
    const gap = (p.prog + (p.lap - 1) * SAMPLES) - (k.prog + (k.lap - 1) * SAMPLES);
    top *= clamp(1 + gap * 0.00012, 0.94, 1.07);
  }
  if (offTrack) top = Math.min(top, 118);            // grass verge / wharf apron is slow
  if (k.boostT > 0) { k.boostT -= dt; top = 392; }
  const accel = k.boostT > 0 ? 330 : 205;
  if (throttle) k.speed = Math.min(top, k.speed + accel * dt);
  else k.speed = Math.max(0, k.speed - 90 * dt);
  if (braking) k.speed = Math.max(-70, k.speed - 330 * dt);
  if (k.speed > top) k.speed = Math.max(top, k.speed - 240 * dt);
  const turnRate = (k.drift ? 3.5 : 2.55) * clamp(Math.abs(k.speed) / 130, 0, 1);
  k.ang += steer * turnRate * dt * (k.speed < 0 ? -1 : 1);
  k.x += Math.cos(k.ang) * k.speed * dt;
  k.y += Math.sin(k.ang) * k.speed * dt;
  k.x = clamp(k.x, 26, W - 26); k.y = clamp(k.y, 66, H - 22);
  if (k.boostT > 0 || k.drift) {
    particles.push({ x: k.x - Math.cos(k.ang) * 20, y: k.y - Math.sin(k.ang) * 20,
      vx: -Math.cos(k.ang) * 60 + (rnd() - 0.5) * 40, vy: -Math.sin(k.ang) * 60 + (rnd() - 0.5) * 40,
      t: 0, life: 0.4, colour: k.boostT > 0 ? '#ff9a2e' : '#dfe9f2', r: k.boostT > 0 ? 6 : 4 });
  }
  // Item crates
  for (const c of crates) {
    if (c.alive && !k.item && Math.hypot(c.x - k.x, c.y - k.y) < 27) {
      c.alive = false; c.respawn = 6; giveItem(k);
    }
  }
  // Soap slicks
  for (const s of slicks) {
    if (s.owner !== k.i && s.t > 0.4 && k.spinT <= 0 && Math.hypot(s.x - k.x, s.y - k.y) < 24) {
      s.dead = true;
      if (k.shield) { k.shield = false; floater(k.x, k.y - 30, 'SHIELD POP!', '#b8f1ff'); }
      else { k.spinT = 1.15; k.speed *= 0.25; if (k.i === 0) { sfx.spin(); say('You hit a soap slick!', 1.8); } }
    }
  }
}
function step(dt) {
  if (mode === 'count') {
    const before = Math.ceil(countT);
    countT -= dt;
    if (keys.ArrowUp || keys.KeyW || mouse.down) revHeld += dt; else revHeld = 0;
    if (Math.ceil(countT) !== before && countT > 0) sfx.count(false);
    if (countT <= 0) {
      mode = 'race'; sfx.count(true); lastLapT = 0;
      if (revHeld > 1.2) {  // revving through the countdown earns a launch boost
        player().boostT = 0.9; say('GO! LAUNCH BOOST!', 1.6); sfx.boost();
      } else say('GO!', 1.2);
    }
    return;
  }
  if (mode !== 'race' && mode !== 'done') return;
  raceT += dt;
  for (const k of karts) stepKart(k, dt);
  // Kart-to-kart bumps: soft push apart, faster kart keeps momentum.
  for (let a = 0; a < karts.length; a++) for (let b = a + 1; b < karts.length; b++) {
    const A = karts[a], B = karts[b];
    const dx = B.x - A.x, dy = B.y - A.y, d = Math.hypot(dx, dy);
    if (d > 0.01 && d < 34) {
      const push = (34 - d) / 2, ux = dx / d, uy = dy / d;
      A.x -= ux * push; A.y -= uy * push; B.x += ux * push; B.y += uy * push;
      const slow = A.speed < B.speed ? A : B;
      slow.speed *= 0.94;
    }
  }
  for (const c of crates) if (!c.alive) { c.respawn -= dt; if (c.respawn <= 0) c.alive = true; }
  for (const s of slicks) s.t += dt;
  slicks = slicks.filter((s) => !s.dead && s.t < 25);
  for (const pt of particles) { pt.t += dt; pt.x += pt.vx * dt; pt.y += pt.vy * dt; }
  particles = particles.filter((pt) => pt.t < pt.life);
  for (const f of floaters) { f.t += dt; f.y -= 26 * dt; }
  floaters = floaters.filter((f) => f.t < 1.6);
  if (msgT > 0) msgT -= dt;
  const p = player();
  if (AC && engineGain) {
    engineGain.gain.value = muted || mode !== 'race' ? 0 : 0.028 + Math.abs(p.speed) / 268 * 0.03;
    engineOsc.frequency.value = 62 + Math.abs(p.speed) * 0.55 + (p.boostT > 0 ? 60 : 0);
  }
}

/* ---------- scenery (fixed, seeded) ---------- */
seed = 777;
const lanterns = [], boats = [], houses = [], trees = [], waves = [], cratesDeco = [];
for (let i = 0; i < SAMPLES; i += 45) {
  const s = centre[i], side = (i / 45) % 2 === 0 ? 1 : -1;
  lanterns.push({ x: s.x + s.nx * side * (TRACK_W / 2 + 17), y: s.y + s.ny * side * (TRACK_W / 2 + 17) });
}
for (let i = 0; i < 90; i++) waves.push({ x: rnd() * W, y: 60 + rnd() * (H - 70), r: 6 + rnd() * 16 });
boats.push({ x: 84, y: 124, a: 0.5, c: '#c94f38' }, { x: 1204, y: 196, a: -1.2, c: '#2e7fa8' },
  { x: 1188, y: 424, a: 2.6, c: '#e0a52e' }, { x: 66, y: 430, a: 1.2, c: '#3f9e6e' });
houses.push({ x: 470, y: 262, w: 92, h: 54, c: '#8a4b3a', roof: '#5d2f24' },
  { x: 600, y: 238, w: 76, h: 48, c: '#a8763e', roof: '#6e4a22' },
  { x: 724, y: 272, w: 88, h: 52, c: '#5d7a8a', roof: '#38505e' },
  { x: 352, y: 300, w: 64, h: 44, c: '#7a5d8a', roof: '#4c3860' });
for (let i = 0; i < 26; i++) trees.push({ x: 330 + rnd() * 620, y: 215 + rnd() * 110, r: 9 + rnd() * 8 });
for (let i = 0; i < 14; i++) cratesDeco.push({ x: 300 + rnd() * 680, y: 222 + rnd() * 96, a: rnd() * TAU });

function trackPath() {
  ctx.beginPath();
  centre.forEach((s, i) => i === 0 ? ctx.moveTo(s.x, s.y) : ctx.lineTo(s.x, s.y));
  ctx.closePath();
}
let sceneCache = null;
function drawScene(now) {
  // The harbour/track/scenery never changes: paint it once to an offscreen
  // canvas and blit it each frame; only slicks, crates and particles are live.
  if (!sceneCache) {
    sceneCache = document.createElement('canvas');
    sceneCache.width = W; sceneCache.height = H;
    const real = ctx;
    ctx = sceneCache.getContext('2d');
    drawStaticScene();
    ctx = real;
  }
  ctx.drawImage(sceneCache, 0, 0);
  drawDynamic(now);
}
function drawStaticScene() {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#123a52'); g.addColorStop(1, '#0d2c42');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(150,210,240,0.16)'; ctx.lineWidth = 2;
  for (const w of waves) { ctx.beginPath(); ctx.arc(w.x, w.y, w.r, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke(); }
  // moon + reflection
  ctx.fillStyle = '#f6ecd2'; ctx.beginPath(); ctx.arc(1218, 86, 21, 0, TAU); ctx.fill();
  ctx.fillStyle = 'rgba(246,236,210,0.25)';
  for (let i = 0; i < 5; i++) ctx.fillRect(1196 + (i % 2) * 12, 118 + i * 13, 34 - i * 4, 3);
  for (const b of boats) {
    ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.a);
    ctx.fillStyle = b.c; ctx.beginPath();
    ctx.moveTo(-34, -11); ctx.lineTo(26, -11); ctx.lineTo(40, 0); ctx.lineTo(26, 11); ctx.lineTo(-34, 11); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#f3e5c8'; ctx.fillRect(-16, -7, 22, 14);
    ctx.strokeStyle = '#e8dcc0'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(10, 0); ctx.lineTo(10, -26); ctx.stroke();
    ctx.fillStyle = '#fff7e0'; ctx.beginPath(); ctx.moveTo(10, -26); ctx.lineTo(10, -2); ctx.lineTo(26, -2); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  // stone wharf apron under the circuit
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  trackPath(); ctx.strokeStyle = '#6e6257'; ctx.lineWidth = TRACK_W + 44; ctx.stroke();
  trackPath(); ctx.strokeStyle = '#7d7163'; ctx.lineWidth = TRACK_W + 30; ctx.stroke();
  // infield green
  ctx.beginPath();
  centre.forEach((s, i) => { const x = s.x - s.nx * 0, y = s.y; i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); });
  ctx.closePath(); ctx.fillStyle = '#2c5f46'; ctx.fill();
  trackPath(); ctx.strokeStyle = '#7d7163'; ctx.lineWidth = TRACK_W + 30; ctx.stroke();
  // red/white kerbs, asphalt, centre dashes
  trackPath(); ctx.strokeStyle = '#d8d3c8'; ctx.lineWidth = TRACK_W + 10; ctx.stroke();
  ctx.setLineDash([26, 26]); trackPath(); ctx.strokeStyle = '#c73e33'; ctx.lineWidth = TRACK_W + 10; ctx.stroke();
  ctx.setLineDash([]);
  trackPath(); ctx.strokeStyle = '#3d4450'; ctx.lineWidth = TRACK_W; ctx.stroke();
  trackPath(); ctx.strokeStyle = 'rgba(255,255,255,0.05)'; ctx.lineWidth = TRACK_W - 26; ctx.stroke();
  ctx.setLineDash([18, 22]); trackPath(); ctx.strokeStyle = 'rgba(255,232,160,0.75)'; ctx.lineWidth = 3; ctx.stroke();
  ctx.setLineDash([]);
  // infield houses / trees / cargo
  for (const hs of houses) {
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(hs.x - hs.w / 2 + 4, hs.y - hs.h / 2 + 6, hs.w, hs.h);
    ctx.fillStyle = hs.c; ctx.fillRect(hs.x - hs.w / 2, hs.y - hs.h / 2, hs.w, hs.h);
    ctx.fillStyle = hs.roof; ctx.fillRect(hs.x - hs.w / 2 - 4, hs.y - 7, hs.w + 8, 14);
    ctx.fillStyle = '#ffd98a';
    for (let i = 0; i < 4; i++) ctx.fillRect(hs.x - hs.w / 2 + 10 + i * (hs.w / 4), hs.y - hs.h / 2 + 9, 9, 8);
  }
  for (const t of trees) {
    ctx.fillStyle = '#1e4a33'; ctx.beginPath(); ctx.arc(t.x, t.y, t.r, 0, TAU); ctx.fill();
    ctx.fillStyle = '#2f7a4e'; ctx.beginPath(); ctx.arc(t.x - 3, t.y - 3, t.r * 0.68, 0, TAU); ctx.fill();
  }
  for (const c of cratesDeco) {
    ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(c.a);
    ctx.fillStyle = '#9a713f'; ctx.fillRect(-10, -10, 20, 20);
    ctx.strokeStyle = '#6e4f28'; ctx.lineWidth = 2; ctx.strokeRect(-10, -10, 20, 20);
    ctx.beginPath(); ctx.moveTo(-10, -10); ctx.lineTo(10, 10); ctx.moveTo(10, -10); ctx.lineTo(-10, 10); ctx.stroke();
    ctx.restore();
  }
  // lanterns with warm glow
  for (const L of lanterns) {
    const glow = ctx.createRadialGradient(L.x, L.y, 1, L.x, L.y, 30);
    glow.addColorStop(0, 'rgba(255,190,90,0.5)'); glow.addColorStop(1, 'rgba(255,190,90,0)');
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(L.x, L.y, 30, 0, TAU); ctx.fill();
    ctx.fillStyle = '#ffb84d'; ctx.beginPath(); ctx.arc(L.x, L.y, 5, 0, TAU); ctx.fill();
    ctx.fillStyle = '#c73e33'; ctx.fillRect(L.x - 5, L.y - 9, 10, 4);
  }
  drawStartLine(0);
}
function drawDynamic(now) {
  // soap slicks
  for (const s of slicks) {
    ctx.fillStyle = 'rgba(140,225,255,0.8)';
    ctx.beginPath(); ctx.ellipse(s.x, s.y, 21, 15, 0.4, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    [[-8, -4, 5], [6, 3, 4], [0, -7, 3], [-2, 6, 3.5]].forEach(([dx, dy, r]) => { ctx.beginPath(); ctx.arc(s.x + dx, s.y + dy, r, 0, TAU); ctx.fill(); });
    ctx.fillStyle = '#0d4a66'; ctx.font = 'bold 8.5px Verdana'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('SOAP', s.x, s.y + 1);
  }
  // item crates: glowing gift boxes with a star
  for (const c of crates) {
    if (!c.alive) continue;
    const bob = Math.sin(now * 3 + c.bob) * 2.5;
    ctx.save(); ctx.translate(c.x, c.y + bob);
    const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, 30);
    glow.addColorStop(0, 'rgba(255,210,62,0.55)'); glow.addColorStop(1, 'rgba(255,210,62,0)');
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(0, 0, 30, 0, TAU); ctx.fill();
    ctx.rotate(Math.sin(now * 2 + c.bob) * 0.12);
    ctx.fillStyle = '#ffd23e'; ctx.fillRect(-10.5, -10.5, 21, 21);
    ctx.fillStyle = '#e63b2e'; ctx.fillRect(-10.5, -3, 21, 6); ctx.fillRect(-3, -10.5, 6, 21);
    ctx.strokeStyle = '#8a5a00'; ctx.lineWidth = 2; ctx.strokeRect(-10.5, -10.5, 21, 21);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 13px Verdana'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('★', 0, 1);
    ctx.restore();
  }
  for (const pt of particles) {
    ctx.globalAlpha = 1 - pt.t / pt.life;
    ctx.fillStyle = pt.colour; ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.r, 0, TAU); ctx.fill();
  }
  ctx.globalAlpha = 1;
}
function drawStartLine(now) {
  const s = centre[START_I];
  ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.ang);
  const sq = 12.25;
  for (let r = 0; r < 8; r++) for (let c = 0; c < 2; c++) {
    ctx.fillStyle = (r + c) % 2 ? '#14181f' : '#f4f1e8';
    ctx.fillRect(-sq + c * sq, -TRACK_W / 2 + r * sq, sq, sq);
  }
  ctx.restore();
  // gantry banner over the line
  const a = at(START_I, -TRACK_W / 2 - 16), b = at(START_I, TRACK_W / 2 + 16);
  ctx.strokeStyle = '#22303c'; ctx.lineWidth = 6;
  ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  // Banner pill sits beside the line (over the water) so it stays readable
  // and never hides the grid or the checkered squares.
  ctx.save(); ctx.translate(mx - 8, my - 88);
  ctx.fillStyle = '#c73e33'; ctx.beginPath(); ctx.roundRect(-86, -14, 172, 28, 8); ctx.fill();
  ctx.strokeStyle = '#ffd23e'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#fff7e0'; ctx.font = 'bold 14px Verdana'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('🏮 LANTERN WHARF 🏮', 0, 1);
  ctx.restore();
}
function drawKart(k, now) {
  ctx.save(); ctx.translate(k.x, k.y);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath(); ctx.ellipse(3, 5, 22, 13, k.ang, 0, TAU); ctx.fill();
  ctx.rotate(k.ang);
  if (k.boostT > 0) {  // pepper-flare flame
    const fl = 42 + Math.sin(now * 40 + k.i) * 11;
    const fg = ctx.createLinearGradient(-18, 0, -18 - fl, 0);
    fg.addColorStop(0, '#fff3b0'); fg.addColorStop(0.4, '#ff9a2e'); fg.addColorStop(1, 'rgba(230,59,46,0)');
    ctx.fillStyle = fg; ctx.beginPath();
    ctx.moveTo(-17, -7); ctx.lineTo(-18 - fl, 0); ctx.lineTo(-17, 7); ctx.closePath(); ctx.fill();
  }
  ctx.fillStyle = '#191d24';  // wheels
  [[11, -14], [11, 9], [-14, -15], [-14, 10]].forEach(([x, y]) => {
    ctx.beginPath(); ctx.roundRect(x, y, 12, 6, 3); ctx.fill();
  });
  ctx.fillStyle = k.body;     // body shell
  ctx.beginPath(); ctx.roundRect(-19, -12, 40, 24, 9); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  ctx.beginPath(); ctx.roundRect(6, -8, 13, 16, 6); ctx.fill();   // nose cone shine
  ctx.fillStyle = '#22262f'; ctx.fillRect(-21, -14, 6, 28);       // rear wing
  ctx.fillStyle = k.suit; ctx.fillRect(-21, -14, 6, 5); ctx.fillRect(-21, 9, 6, 5);
  ctx.fillStyle = '#2b2f38';  // seat + driver torso
  ctx.beginPath(); ctx.roundRect(-11, -8, 15, 16, 5); ctx.fill();
  ctx.fillStyle = k.suit; ctx.beginPath(); ctx.arc(-3, 0, 7.5, 0, TAU); ctx.fill();
  ctx.fillStyle = k.body; ctx.beginPath(); ctx.arc(-3, 0, 6, 0, TAU); ctx.fill();  // helmet
  ctx.fillStyle = '#eaf6ff'; ctx.beginPath(); ctx.roundRect(0, -4.5, 4.5, 9, 2); ctx.fill(); // visor
  ctx.strokeStyle = '#191d24'; ctx.lineWidth = 2.5;               // steering wheel
  ctx.beginPath(); ctx.arc(7, 0, 4.5, 0, TAU); ctx.stroke();
  ctx.restore();
  if (k.shield) {
    ctx.strokeStyle = 'rgba(160,230,255,0.9)'; ctx.lineWidth = 2.5;
    ctx.fillStyle = 'rgba(160,230,255,0.16)';
    ctx.beginPath(); ctx.arc(k.x, k.y, 27 + Math.sin(now * 5) * 1.5, 0, TAU); ctx.fill(); ctx.stroke();
  }
  if (k.i === 0) {  // player marker: pulsing gold ring + YOU tag
    ctx.strokeStyle = 'rgba(255,210,62,' + (0.65 + Math.sin(now * 6) * 0.3) + ')';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(k.x, k.y, 30 + Math.sin(now * 6) * 2, 0, TAU); ctx.stroke();
    const bob = Math.sin(now * 6) * 3;
    ctx.fillStyle = '#ffd23e';
    ctx.beginPath(); ctx.moveTo(k.x - 9, k.y - 40 + bob); ctx.lineTo(k.x + 9, k.y - 40 + bob); ctx.lineTo(k.x, k.y - 28 + bob); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#8a5a00'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.font = 'bold 12px Verdana'; ctx.textAlign = 'center';
    ctx.fillStyle = '#fff'; ctx.strokeStyle = 'rgba(0,0,0,0.7)'; ctx.lineWidth = 3;
    ctx.strokeText('YOU', k.x, k.y - 46 + bob); ctx.fillText('YOU', k.x, k.y - 46 + bob);
  }
  if (k.spinT > 0) {
    ctx.font = 'bold 15px Verdana'; ctx.textAlign = 'center'; ctx.fillStyle = '#ffe66e';
    ctx.fillText('✦ ✦ ✦', k.x, k.y - 26);
  }
}

function fmtTime(t) {
  if (!t && t !== 0) return '--:--.-';
  const m = Math.floor(t / 60), s = t - m * 60;
  return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1);
}
function panel(x, y, w, h, fill) {
  ctx.fillStyle = fill || 'rgba(10,26,40,0.88)';
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 12); ctx.fill();
  ctx.strokeStyle = 'rgba(255,210,62,0.65)'; ctx.lineWidth = 2; ctx.stroke();
}
function drawHUD(now) {
  const p = player(), pos = standings().indexOf(p) + 1;
  ctx.fillStyle = 'rgba(8,22,34,0.92)'; ctx.fillRect(0, 0, W, 56);
  ctx.fillStyle = '#ffd23e'; ctx.fillRect(0, 56, W, 3);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left'; ctx.fillStyle = '#fff7e0'; ctx.font = 'bold 16px Verdana';
  ctx.fillText('🏮 LANTERN WHARF KART CUP', 14, 28);
  ctx.font = 'bold 23px Verdana'; ctx.fillStyle = '#ffffff';
  ctx.fillText('LAP ' + clamp(p.lap, 1, TOTAL_LAPS) + '/' + TOTAL_LAPS, 384, 28);
  ctx.fillStyle = pos === 1 ? '#ffd23e' : '#ffffff';
  ctx.fillText('POS ' + pos + '/8', 524, 28);
  ctx.font = 'bold 14px Verdana'; ctx.fillStyle = '#bfe3f5';
  ctx.fillText('TIME ' + fmtTime(raceT), 644, 28);
  ctx.fillText('BEST ' + (bestLap ? fmtTime(bestLap) : '--:--.-'), 764, 28);
  // item slot
  ctx.fillStyle = 'rgba(255,255,255,0.1)';
  ctx.beginPath(); ctx.roundRect(892, 7, 208, 42, 9); ctx.fill();
  ctx.strokeStyle = p.item ? p.item.colour : 'rgba(255,255,255,0.35)'; ctx.lineWidth = 2.5; ctx.stroke();
  ctx.textAlign = 'center';
  if (p.item) {
    ctx.fillStyle = p.item.colour; ctx.font = 'bold 15px Verdana';
    ctx.fillText(p.item.icon + ' ' + p.item.label, 996, 22);
    ctx.fillStyle = '#ffffff'; ctx.font = '11px Verdana';
    ctx.fillText('SPACE / click: ' + p.item.blurb, 996, 40);
  } else {
    ctx.fillStyle = '#9fc6da'; ctx.font = 'bold 12px Verdana';
    ctx.fillText('ITEM: drive over a lantern crate', 996, 28);
  }
  ctx.textAlign = 'right'; ctx.fillStyle = '#ffd23e'; ctx.font = 'bold 16px Verdana';
  ctx.fillText(Math.round(Math.abs(p.speed) * 0.62) + ' km/h', 1266, 28);
  // live standings strip, bottom-left
  const st = standings();
  ctx.fillStyle = 'rgba(8,22,34,0.78)';
  ctx.beginPath(); ctx.roundRect(10, H - 124, 196, 116, 9); ctx.fill();
  ctx.textAlign = 'left'; ctx.font = 'bold 11.5px Verdana';
  st.forEach((k, i) => {
    const y = H - 110 + i * 12.5;
    ctx.fillStyle = k.body; ctx.fillRect(18, y - 4.5, 10, 9);
    ctx.fillStyle = k.i === 0 ? '#ffd23e' : '#dceef8';
    ctx.fillText((i + 1) + '. ' + k.name + (k.finished ? '  🏁' : ''), 34, y);
  });
  // controls hint, bottom-right
  ctx.fillStyle = 'rgba(8,22,34,0.78)';
  ctx.beginPath(); ctx.roundRect(W - 492, H - 34, 482, 26, 8); ctx.fill();
  ctx.fillStyle = '#cfe8f5'; ctx.font = '11px Verdana'; ctx.textAlign = 'center';
  ctx.fillText('↑↓←→ / WASD drive · hold mouse to steer · SPACE item · SHIFT drift · P pause · M mute', W - 251, H - 21);
  if (msgT > 0 && msg) {
    ctx.font = 'bold 34px Verdana'; ctx.textAlign = 'center';
    ctx.lineWidth = 7; ctx.strokeStyle = 'rgba(0,0,0,0.65)';
    ctx.strokeText(msg, W / 2, 96); ctx.fillStyle = '#ffd23e'; ctx.fillText(msg, W / 2, 96);
  }
  for (const f of floaters) {
    ctx.globalAlpha = 1 - f.t / 1.6;
    ctx.font = 'bold 16px Verdana'; ctx.textAlign = 'center';
    ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.strokeText(f.text, f.x, f.y); ctx.fillStyle = f.colour; ctx.fillText(f.text, f.x, f.y);
  }
  ctx.globalAlpha = 1;
  if (paused) {
    panel(W / 2 - 170, H / 2 - 56, 340, 112);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 30px Verdana'; ctx.textAlign = 'center';
    ctx.fillText('PAUSED', W / 2, H / 2 - 14);
    ctx.font = '14px Verdana'; ctx.fillStyle = '#bfe3f5';
    ctx.fillText('Press P to keep racing', W / 2, H / 2 + 22);
  }
}
function drawTitle(now) {
  panel(W / 2 - 360, 92, 720, 300, 'rgba(9,28,44,0.93)');
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd23e'; ctx.font = 'bold 44px Verdana';
  ctx.fillText('🏮 LANTERN WHARF', W / 2, 152);
  ctx.fillStyle = '#ffffff'; ctx.font = 'bold 44px Verdana';
  ctx.fillText('KART CUP', W / 2, 202);
  ctx.font = '16px Verdana'; ctx.fillStyle = '#cfe8f5';
  ctx.fillText('Eight karts, three laps round the moonlit harbour. Grab lantern crates for', W / 2, 240);
  ctx.fillText('pepper-flare boosts, soap slicks and bubble shields — cross the line first!', W / 2, 264);
  ctx.font = 'bold 15px Verdana'; ctx.fillStyle = '#ffe9a8';
  ctx.fillText('↑↓←→ / WASD drive · hold mouse to steer · SPACE use item · SHIFT drift', W / 2, 300);
  const pulse = 0.75 + Math.sin(now * 4) * 0.25;
  ctx.globalAlpha = pulse;
  ctx.fillStyle = '#e63b2e'; ctx.beginPath(); ctx.roundRect(W / 2 - 150, 322, 300, 48, 12); ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#ffffff'; ctx.font = 'bold 21px Verdana';
  ctx.fillText('▶  START RACE', W / 2, 347);
}
function drawCountdown() {
  const n = Math.ceil(countT);
  ctx.textAlign = 'center';
  ctx.font = 'bold 30px Verdana'; ctx.fillStyle = '#ffffff';
  ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(0,0,0,0.6)';
  ctx.strokeText('ON THE GRID — 3 LAPS · 8 KARTS', W / 2, 96);
  ctx.fillText('ON THE GRID — 3 LAPS · 8 KARTS', W / 2, 96);
  ctx.font = 'bold 130px Verdana';
  ctx.lineWidth = 14; ctx.strokeText(String(n), W / 2, 268);
  ctx.fillStyle = '#ffd23e'; ctx.fillText(String(n), W / 2, 268);
  ctx.font = 'bold 17px Verdana'; ctx.fillStyle = '#ffffff';
  ctx.strokeText('Hold ↑ / W to rev… release on GO!', W / 2, 340);
  ctx.fillText('Hold ↑ / W to rev… release on GO!', W / 2, 340);
}
function drawResults() {
  const st = standings(), pos = st.indexOf(player()) + 1;
  panel(W / 2 - 330, 66, 660, 356, 'rgba(9,28,44,0.94)');
  ctx.textAlign = 'center';
  ctx.font = 'bold 40px Verdana';
  ctx.fillStyle = pos === 1 ? '#ffd23e' : '#ffffff';
  ctx.fillText(pos === 1 ? '🏆 YOU WIN THE CUP!' : '🏁 FINISHED ' + pos + ' OF 8', W / 2, 116);
  ctx.font = '15px Verdana'; ctx.fillStyle = '#cfe8f5';
  ctx.fillText('Your time ' + fmtTime(finishedAt) + ' · best lap ' + (bestLap ? fmtTime(bestLap) : '--:--.-') +
    (pos === 1 ? ' · first across the lantern line!' : ' · grab more lantern crates and go again'), W / 2, 146);
  // podium
  const heights = [86, 58, 40], order = [1, 0, 2], xs = [W / 2 - 150, W / 2, W / 2 + 150];
  order.forEach((rank, slot) => {
    const k = st[rank], h = heights[rank], x = xs[slot];
    ctx.fillStyle = ['#ffd23e', '#cfd8e3', '#e09a5a'][rank];
    ctx.fillRect(x - 58, 318 - h, 116, h);
    ctx.fillStyle = '#22303c'; ctx.font = 'bold 30px Verdana';
    ctx.fillText(String(rank + 1), x, 318 - h / 2 + 2);
    drawKartAt(k, x, 318 - h - 26, 0);
    ctx.fillStyle = k.i === 0 ? '#ffd23e' : '#ffffff'; ctx.font = 'bold 14px Verdana';
    ctx.fillText(k.name, x, 318 - h - 58);
  });
  ctx.font = '13px Verdana'; ctx.fillStyle = '#bfe3f5';
  ctx.fillText(st.slice(3).map((k, i) => (i + 4) + '. ' + k.name).join('   '), W / 2, 344);
  ctx.fillStyle = '#e63b2e'; ctx.beginPath(); ctx.roundRect(W / 2 - 140, 362, 280, 44, 11); ctx.fill();
  ctx.fillStyle = '#ffffff'; ctx.font = 'bold 19px Verdana';
  ctx.fillText('↻  RACE AGAIN (R)', W / 2, 385);
}
function drawKartAt(k, x, y, ang) {
  const ox = k.x, oy = k.y, oa = k.ang, ob = k.boostT, os = k.shield, osp = k.spinT;
  k.x = x; k.y = y; k.ang = ang; k.boostT = 0; k.shield = false; k.spinT = 0;
  const saveI = k.i; if (k.i === 0) k.i = 99;
  drawKart(k, 0);
  k.x = ox; k.y = oy; k.ang = oa; k.boostT = ob; k.shield = os; k.spinT = osp; k.i = saveI;
}
function draw(now) {
  drawScene(now);
  const sorted = [...karts].sort((a, b) => a.y - b.y);
  for (const k of sorted) drawKart(k, now);
  drawHUD(now);
  if (mode === 'title') drawTitle(now);
  if (mode === 'count') drawCountdown();
  if (mode === 'done') drawResults();
}

/* ---------- input ---------- */
function startRace() { audio(); resetRace(); mode = 'count'; countT = 3.2; sfx.count(false); }
window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  keys[e.code] = true; audio();
  if (e.code === 'Space') { if (mode === 'race') useItem(player()); else if (mode === 'title' || mode === 'done') startRace(); }
  if (e.code === 'Enter' && (mode === 'title' || mode === 'done')) startRace();
  if (e.code === 'KeyR' && mode !== 'title') startRace();
  if (e.code === 'KeyP' && (mode === 'race' || mode === 'count')) paused = !paused;
  if (e.code === 'KeyM') { muted = !muted; if (engineGain) engineGain.gain.value = 0; }
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });
function canvasPos(e) {
  const r = cv.getBoundingClientRect();
  return { x: (e.clientX - r.left) * W / r.width, y: (e.clientY - r.top) * H / r.height };
}
cv.addEventListener('pointermove', (e) => { const p = canvasPos(e); mouse.x = p.x; mouse.y = p.y; });
cv.addEventListener('pointerdown', (e) => {
  const p = canvasPos(e); mouse.x = p.x; mouse.y = p.y; audio();
  if (mode === 'title' || mode === 'done') { startRace(); return; }
  mouse.down = true;
  if (e.shiftKey || e.button === 2) useItem(player());
});
window.addEventListener('pointerup', () => { mouse.down = false; });
cv.addEventListener('contextmenu', (e) => e.preventDefault());
cv.addEventListener('dblclick', () => { if (mode === 'race') useItem(player()); });

/* ---------- staged states for screenshots (?shot=grid|race|finish|win) ---------- */
function place(k, idx, lane, lap, extra) {
  const s = at(idx, lane);
  k.x = s.x; k.y = s.y; k.ang = s.ang; k.idx = ((idx % SAMPLES) + SAMPLES) % SAMPLES;
  k.prog = idx - START_I; k.lap = lap; k.cp = Math.floor((((idx - START_I) % SAMPLES) + SAMPLES) % SAMPLES / (SAMPLES / 4));
  k.speed = 210;
  if (extra) Object.assign(k, extra);
}
function stageShot(name) {
  resetRace();
  const byI = (i) => karts.find((k) => k.i === i);
  if (name === 'grid') {
    mode = 'count'; countT = 2.4; raceT = 0;
  } else if (name === 'race') {
    mode = 'race'; raceT = 64.3; lastLapT = 41.2; bestLap = 41.2;
    place(byI(1), 338, -18, 2); place(byI(0), 308, 14, 2, { item: ITEMS[0], boostT: 1.2, speed: 330 });
    place(byI(2), 278, -26, 2, { shield: true }); place(byI(3), 252, 20, 2);
    place(byI(4), 222, -12, 2); place(byI(5), 196, 24, 2);
    place(byI(6), 170, -20, 2); place(byI(7), 144, 10, 2);
    slicks.push({ x: at(262, 2).x, y: at(262, 2).y, owner: 3, t: 3 });
    floater(byI(0).x, byI(0).y - 52, 'PEPPER FLARE!', '#ff9a2e');
    for (let i = 0; i < 14; i++) particles.push({ x: byI(0).x - 24 - i * 5, y: byI(0).y + (rnd() - 0.5) * 16, vx: 0, vy: 0, t: i * 0.02, life: 0.5, colour: '#ff9a2e', r: 6 - i * 0.25 });
  } else if (name === 'finish') {
    mode = 'race'; raceT = 121.6; lastLapT = 82.4; bestLap = 39.2;
    place(byI(0), START_I - 26, -8, 3, { item: ITEMS[2], shield: true, boostT: 0.9, speed: 350 });
    place(byI(1), START_I - 96, 18, 3); place(byI(2), START_I - 150, -22, 3);
    place(byI(3), START_I - 205, 12, 3); place(byI(4), START_I - 262, -16, 3);
    place(byI(5), START_I - 318, 22, 3); place(byI(6), START_I - 372, -10, 3);
    place(byI(7), START_I - 428, 16, 3);
    say('LAST STRETCH — TAKE THE LINE!', 9);
    for (let i = 0; i < 14; i++) particles.push({ x: byI(0).x - 24 - i * 5, y: byI(0).y + (rnd() - 0.5) * 16, vx: 0, vy: 0, t: i * 0.02, life: 0.5, colour: '#ff9a2e', r: 6 - i * 0.25 });
  } else if (name === 'win') {
    mode = 'done'; raceT = 123.4; finishedAt = 123.4; bestLap = 39.2; lastLapT = 82.4;
    place(byI(0), START_I + 60, -6, 4, { finished: 123.4 });
    place(byI(1), START_I + 30, 16, 4, { finished: 124.1 }); place(byI(2), START_I + 4, -20, 4, { finished: 124.9 });
    place(byI(3), START_I - 180, 10, 3); place(byI(4), START_I - 240, -14, 3);
    place(byI(5), START_I - 300, 20, 3); place(byI(6), START_I - 356, -8, 3);
    place(byI(7), START_I - 412, 14, 3);
  }
}

/* ---------- boot + main loop ---------- */
resetRace();
const shot = new URLSearchParams(location.search).get('shot');
if (shot) stageShot(shot);
let last = performance.now();
function frame(nowMs) {
  // Fixed-size substeps: game speed stays real-time even if a frame is slow.
  let dt = Math.min(0.12, (nowMs - last) / 1000);
  last = nowMs;
  if (!paused && !shot) {
    while (dt > 0) { const h = Math.min(dt, 1 / 60); step(h); dt -= h; }
  }
  draw(nowMs / 1000);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
