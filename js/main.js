// Boot: permission screen (motion, camera, sound), menu, wake lock, fullscreen, game loop.
import * as THREE from 'three';
import { LookControls } from './controls.js';
import { View } from './view.js';
import { loadAssets } from './assets.js';
import { buildFarm } from './farm.js';
import { Effects } from './effects.js';
import { Hud } from './hud.js';
import { Sfx } from './audio.js';
import { FarmGame } from './game.js';
import { CameraFeed, WorldSwitch } from './passthrough.js';
import { MagnetButton } from './magnet.js';

const $ = id => document.getElementById(id);

// ---------- settings (saved per phone) ----------
const DEFAULTS = { lensMM: 62, fov: 85, quality: 'med', music: true, magnet: true, camZoom: 1.25 };
function loadSettings() {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem('nye-vr-settings') || '{}') }; } catch { return { ...DEFAULTS }; }
}
const settings = loadSettings();
const params = new URLSearchParams(location.search);
if (params.has('lens')) settings.lensMM = +params.get('lens');
if (params.has('fov')) settings.fov = +params.get('fov');
if (params.has('quality')) settings.quality = params.get('quality');
function saveSettings() { try { localStorage.setItem('nye-vr-settings', JSON.stringify(settings)); } catch { /* ignore */ } }

function bindSettings() {
  const lens = $('lens'), fov = $('fov'), q = $('quality'), music = $('music'), mag = $('magnet'), zoom = $('zoom');
  lens.value = settings.lensMM; fov.value = settings.fov; q.value = settings.quality; music.checked = settings.music;
  mag.checked = settings.magnet; zoom.value = settings.camZoom;
  music.onchange = () => { settings.music = music.checked; saveSettings(); updateMusicButton(); };
  mag.onchange = () => { settings.magnet = mag.checked; magnet.enabled = mag.checked; saveSettings(); };
  zoom.oninput = () => { settings.camZoom = +zoom.value; show(); saveSettings(); };
  const show = () => {
    $('lens-val').textContent = `${settings.lensMM} mm`; $('fov-val').textContent = `${settings.fov}°`;
    $('zoom-val').textContent = `${Math.round(settings.camZoom * 100)}%`;
  };
  show();
  lens.oninput = () => { settings.lensMM = +lens.value; show(); saveSettings(); view.resize(); };
  fov.oninput = () => { settings.fov = +fov.value; show(); saveSettings(); };
  q.onchange = () => { settings.quality = q.value; saveSettings(); view.resize(); };
}

// ---------- three.js setup ----------
const canvas = $('c');
const view = new View(canvas, settings);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 600);
camera.position.set(0, 1.75, 0);
scene.add(camera);
const controls = new LookControls(camera, canvas);
const hud = new Hud(camera);
const effects = new Effects(scene);
const sfx = new Sfx();
const feed = new CameraFeed($('cam'));
const magnet = new MagnetButton(() => onMagnet());
magnet.enabled = settings.magnet;
let game = null;
let worldSwitch = null;
let mode = 'phone';
let running = false;

const isIOS = /iP(hone|od|ad)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.matchMedia('(display-mode: fullscreen)').matches || navigator.standalone;
if (isIOS && !isStandalone) $('ios-tip').classList.remove('hidden');

bindSettings();

const assetsReady = loadAssets(p => { $('load-status').textContent = `Boerderij laden… ${Math.round(p * 100)}%`; })
  .then(assets => {
    const world = buildFarm(scene, assets);
    game = new FarmGame({ scene, camera, controls, hud, effects, sfx, assets });
    worldSwitch = new WorldSwitch({ scene, camera, world, feed, effects, sfx, settings });
    game.isRoom = () => worldSwitch.inRoom;
    $('load-status').textContent = 'Klaar!';
    $('play-phone').disabled = $('play-vr').disabled = false;
    // Render one frame so the menu has the farm behind it once you exit.
    view.render(scene, camera);
  })
  .catch(err => {
    console.error(err);
    $('load-status').textContent = 'Het spel kon niet laden: ' + err.message;
  });

// ---------- permissions, asked once when the app opens ----------
// Everything is requested from a single tap (iPhone only shows the motion
// prompt from a tap). Nothing here can block: each step has a timeout and
// there is a "skip" button.
const PERM_LABEL = {
  wait: '⏳ wachten…', ok: '✅ ok', denied: '❌ geweigerd', timeout: '⚠️ geen antwoord',
  nosensor: '➖ geen sensor', nocamera: '➖ geen camera', insecure: '❌ geen https', fail: '❌ werkt niet',
};
function setPerm(name, state) {
  const li = $('perm-' + name);
  li.dataset.state = state;
  li.querySelector('.st').textContent = PERM_LABEL[state] || state;
}
const withTimeout = (p, ms, fallback) => Promise.race([p, new Promise(r => setTimeout(() => r(fallback), ms))]);
function probeOrientation(ms) {
  return new Promise(resolve => {
    const on = e => { if (e.alpha != null || e.beta != null) { done(true); } };
    const done = v => { window.removeEventListener('deviceorientation', on); clearTimeout(t); resolve(v); };
    const t = setTimeout(() => done(false), ms);
    window.addEventListener('deviceorientation', on);
  });
}

let permsFinished = false;
function goToMenu() {
  permsFinished = true;
  $('start').classList.add('hidden');
  $('menu').classList.remove('hidden');
}

$('btn-start').addEventListener('click', () => {
  const btn = $('btn-start');
  btn.disabled = true; btn.textContent = 'Even geduld…';
  // Synchronously inside the tap: sound unlock + motion prompt.
  sfx.musicOn = settings.music;
  sfx.unlock();
  setPerm('sound', sfx.ctx ? 'ok' : 'fail');
  const motionPrompt = LookControls.requestPermission();
  setPerm('motion', 'wait');
  setPerm('camera', 'wait');
  setTimeout(() => { if (!permsFinished) $('btn-skip').classList.remove('hidden'); }, 6000);
  runPermissions(motionPrompt);
});
$('btn-skip').addEventListener('click', goToMenu);
$('btn-continue').addEventListener('click', goToMenu);

async function runPermissions(motionPrompt) {
  const motion = await withTimeout(motionPrompt, 30000, null);
  const motionState = motion === null ? 'timeout' : !motion ? 'denied' : (await probeOrientation(1200)) ? 'ok' : 'nosensor';
  setPerm('motion', motionState);
  if (motion) magnet.start();
  // The camera is asked after the motion prompt, so two prompts never overlap.
  const cam = await withTimeout(feed.request(), 30000, null);
  const camState = cam === null ? 'timeout' : cam ? 'ok' : feed.error;
  setPerm('camera', camState);
  if (permsFinished) return;
  $('btn-start').classList.add('hidden');

  const help = [];
  if (motionState === 'denied') help.push('<b>Beweging geweigerd:</b> je kan enkel rondkijken door te slepen. Oplossen: sluit het tabblad volledig, open de link opnieuw en tik op <b>Sta toe</b>.');
  if (motionState === 'nosensor') help.push('<b>Geen bewegingssensor</b> (laptop?): rondkijken doe je door te slepen.');
  if (camState === 'denied') help.push('<b>Camera geweigerd:</b> het spel werkt, maar zonder woonkamer-modus. Oplossen: tik op het slotje / <b>aA</b> in de adresbalk → Camera → Sta toe, en herlaad de pagina.');
  if (camState === 'nocamera') help.push('<b>Geen camera gevonden:</b> het spel werkt, maar zonder woonkamer-modus.');
  if (camState === 'insecure') help.push('<b>Camera werkt enkel via https.</b> Open het spel via de officiële link.');
  if (motionState === 'timeout' || camState === 'timeout') help.push('Een vraag kreeg geen antwoord. Je kan gewoon verder; het spel vraagt het later opnieuw.');
  if (!help.length) { setTimeout(goToMenu, 700); return; }
  $('perm-help').innerHTML = help.join('<br><br>');
  $('perm-help').classList.remove('hidden');
  $('perm-help').classList.add('bad');
  $('btn-continue').classList.remove('hidden');
  $('btn-skip').classList.add('hidden');
  $('btn-continue').scrollIntoView({ block: 'nearest' });
}

// ---------- magnet button test (in the settings) ----------
let magnetPressedAt = -1e9;
function onMagnet() {
  magnetPressedAt = performance.now();
  if (running && worldSwitch && game.state !== 'idle') worldSwitch.toggle();
}
setInterval(() => {
  if ($('menu').classList.contains('hidden')) return;
  const el = $('magnet-test');
  const src = { magnetometer: 'magneetsensor', compass: 'kompas (werkt niet op elke gsm)' }[magnet.source];
  if (performance.now() - magnetPressedAt < 1500) el.textContent = '✅ Magneetknop gedetecteerd!';
  else if (!magnet.started) el.textContent = 'Magneet-test: geen toegang tot de bewegingssensor.';
  else if (!src) el.textContent = 'Magneet-test: deze gsm/browser geeft geen kompas door. Gebruik "kijk naar je voeten".';
  else el.textContent = `Magneet-test via ${src}: druk op je magneetknop…`;
  $('magnet-meter').style.width = `${Math.round(magnet.level * 100)}%`;
  magnet.level *= 0.85;
}, 120);

// ---------- wake lock & fullscreen ----------
let wakeLock = null;
async function keepAwake() {
  try { if ('wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen'); } catch { /* not allowed */ }
}
document.addEventListener('visibilitychange', () => { if (running && document.visibilityState === 'visible') { keepAwake(); sfx.resume(); } });

function enterFullscreen(landscape) {
  const el = document.documentElement;
  const req = el.requestFullscreen || el.webkitRequestFullscreen;
  if (!req || document.fullscreenElement) return Promise.resolve();
  return Promise.resolve(req.call(el, { navigationUI: 'hide' }))
    .then(() => landscape && screen.orientation?.lock ? screen.orientation.lock('landscape') : null)
    .catch(() => { /* iPhone has no fullscreen API; fine */ });
}
function exitFullscreen() {
  try { screen.orientation?.unlock?.(); } catch { /* ignore */ }
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}

function updateRotatePrompt() {
  const portrait = window.innerHeight > window.innerWidth;
  $('rotate').classList.toggle('hidden', !(running && mode === 'vr' && portrait));
}
window.addEventListener('resize', updateRotatePrompt);

function showMessage(html, ms = 4000) {
  $('msg-text').innerHTML = html;
  $('msg').classList.remove('hidden');
  setTimeout(() => $('msg').classList.add('hidden'), ms);
}

// ---------- start / stop ----------
async function play(selectedMode) {
  // These three must happen synchronously inside the tap.
  sfx.musicOn = settings.music;
  sfx.unlock();
  const permission = LookControls.requestPermission();
  const fs = enterFullscreen(selectedMode === 'vr');

  const granted = await permission;
  await fs;
  await assetsReady;
  if (!game) return;
  // Only complain if the user is on a touch device and no gyro data arrives.
  setTimeout(() => {
    if (running && !controls.hasSensor && navigator.maxTouchPoints > 0) {
      showMessage(granted
        ? 'Geen bewegingssensor gevonden. Je kan rondkijken door te slepen.'
        : 'Toegang tot beweging werd geweigerd, dus je kan enkel rondkijken door te slepen.<br><br>Oplossen: sluit dit tabblad volledig, open de link opnieuw en tik op <b>Sta toe</b>.', 6000);
    }
  }, 1500);
  keepAwake();

  mode = selectedMode;
  worldSwitch.mode = mode;
  // Camera stopped while the app was in the background? Get it back now (inside the tap).
  if (feed.stream && !feed.live) feed.request();
  document.body.classList.toggle('vr', mode === 'vr');
  view.setMode(mode);
  controls.connect();
  $('menu').classList.add('hidden');
  $('ingame-buttons').classList.remove('hidden');
  $('vr-divider').classList.toggle('hidden', mode !== 'vr');
  running = true;
  updateRotatePrompt();
  game.start();
}

function backToMenu() {
  running = false;
  game?.stop();
  worldSwitch?.reset();
  view.phoneFov = 70;
  controls.disconnect();
  try { wakeLock?.release(); } catch { /* ignore */ }
  exitFullscreen();
  view.setMode('phone');
  $('menu').classList.remove('hidden');
  $('ingame-buttons').classList.add('hidden');
  $('vr-divider').classList.add('hidden');
  updateRotatePrompt();
}

$('play-phone').addEventListener('click', () => play('phone'));
$('play-vr').addEventListener('click', () => play('vr'));
$('btn-exit').addEventListener('click', e => { e.stopPropagation(); backToMenu(); });
$('btn-recenter').addEventListener('click', e => { e.stopPropagation(); controls.recenter(); });
function updateMusicButton() { $('btn-music').classList.toggle('off', !settings.music); }
updateMusicButton();
$('btn-music').addEventListener('click', e => {
  e.stopPropagation();
  settings.music = !settings.music; $('music').checked = settings.music;
  saveSettings(); updateMusicButton(); sfx.setMusic(settings.music);
});

$('btn-world').addEventListener('click', e => { e.stopPropagation(); worldSwitch?.toggle(); });

// Screen tap. In the VR headset the Cardboard button taps the screen: during the
// game it switches between farm and living room. On the phone a tap is a laser burst
// (the 🏠 button switches). Farmer talking: next line. Game over: play again.
function onTap() {
  if (!running) return;
  sfx.resume();
  if (mode === 'vr' && (game.state === 'intro' || game.state === 'playing')) worldSwitch.toggle();
  else game.tap();
}
canvas.addEventListener('pointerdown', onTap);
window.addEventListener('keydown', e => {
  if (!running) return;
  if (e.code === 'Space') game.tap();
  if (e.code === 'KeyM') worldSwitch.toggle();
});

// ---------- loop ----------
const clock = new THREE.Clock();
view.renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  if (!running) return;
  controls.update();
  game.update(dt);
  const feet = worldSwitch.update(dt, { active: game.state !== 'idle' });
  if (feet >= 0 && !game.target) hud.setReticle(feet, feet > 0);
  view.phoneFov = worldSwitch.phoneFov(view.aspect);
  effects.update(dt);
  hud.update(dt, clock.elapsedTime);
  hud.layout(view.fov, view.aspect);
  camera.updateMatrixWorld();
  sfx.updateListener(camera);
  view.render(scene, camera);
});

// Debug hook for automated tests.
window.__nye = { get game() { return game; }, get world() { return worldSwitch; }, controls, camera, view, play, feed, magnet, sfx, hud };
