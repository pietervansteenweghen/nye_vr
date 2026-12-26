// Cardboard magnet button detection (best effort).
// A magnet button works by disturbing the phone's compass. Websites have no
// reliable access to the raw compass, so two methods are tried:
//  1. Magnetometer API (Android Chrome, only when the flag
//     chrome://flags/#enable-generic-sensor-extra-classes is enabled).
//  2. The compass heading jumps while the gyroscope says your head did not
//     turn (Android: deviceorientationabsolute, iPhone: webkitCompassHeading).
// Many phones filter compass disturbances, so this may not work on every phone:
// there is a test in the settings, and "look at your feet" always works.
import * as THREE from 'three';

const DEG = THREE.MathUtils.DEG2RAD;
const COOLDOWN = 1.5;          // s, one press = pull and spring back
const HEADING_JUMP = 22;       // degrees the compass must jump...
const HEAD_STILL = 7;          // ...while the head turned less than this
const FIELD_JUMP = 30;         // µT change in field strength (Magnetometer API)

const _e = new THREE.Euler();
function quatFromEvent(e, q) {
  _e.set((e.beta || 0) * DEG, (e.alpha || 0) * DEG, -(e.gamma || 0) * DEG, 'YXZ');
  return q.setFromEuler(_e);
}
const angleDiff = (a, b) => { let d = (a - b) % 360; if (d > 180) d -= 360; if (d < -180) d += 360; return Math.abs(d); };

export class MagnetButton {
  constructor(onPress) {
    this.onPress = onPress;
    this.enabled = true;
    this.source = 'none';    // 'magnetometer' | 'compass' | 'none'
    this.level = 0;          // 0..1, how close the last signal came to a press (for the test meter)
    this.lastPress = -1e9;
    this.started = false;
    this._rel = new THREE.Quaternion();
    this._hasRel = false;
    this._hist = [];          // { t, heading (deg) | quat, rel quat }
    this._fieldBase = null;
  }

  now() { return performance.now() / 1000; }

  start() {
    if (this.started) return;
    this.started = true;
    this._tryMagnetometer();
    window.addEventListener('deviceorientation', e => this._onRel(e));
    window.addEventListener('deviceorientationabsolute', e => this._onAbs(e));
  }

  _tryMagnetometer() {
    if (!('Magnetometer' in window)) return;
    try {
      const s = new window.Magnetometer({ frequency: 30 });
      s.addEventListener('reading', () => this._onField(Math.hypot(s.x, s.y, s.z)));
      s.addEventListener('error', () => { if (this.source === 'magnetometer') this.source = 'none'; });
      s.start();
      this._mag = s;
    } catch { /* not allowed / not supported */ }
  }

  _press() {
    const t = this.now();
    if (t - this.lastPress < COOLDOWN) return;
    this.lastPress = t;
    this.level = 1;
    if (this.enabled) this.onPress();
  }

  // Method 1: raw magnetic field strength.
  _onField(f) {
    if (!isFinite(f) || f === 0) return;
    this.source = 'magnetometer';
    if (this._fieldBase == null) this._fieldBase = f;
    const dev = Math.abs(f - this._fieldBase);
    this.level = Math.max(this.level * 0.9, Math.min(1, dev / FIELD_JUMP));
    if (dev > FIELD_JUMP) this._press();
    else this._fieldBase += (f - this._fieldBase) * 0.03; // slow baseline (~1 s)
  }

  // Method 2: compass vs gyroscope.
  _onRel(e) {
    if (e.alpha == null) return;
    quatFromEvent(e, this._rel);
    this._hasRel = true;
    // iPhone: the compass heading rides along on the normal event.
    if (typeof e.webkitCompassHeading === 'number' && e.webkitCompassHeading >= 0) {
      this._sample({ heading: e.webkitCompassHeading });
    }
  }

  _onAbs(e) {
    if (e.alpha == null || !e.absolute) return;
    this._sample({ quat: quatFromEvent(e, new THREE.Quaternion()) });
  }

  _sample(s) {
    if (this.source === 'magnetometer' || !this._hasRel) return;
    this.source = 'compass';
    const t = this.now();
    s.t = t; s.rel = this._rel.clone();
    const h = this._hist;
    h.push(s);
    while (h.length && t - h[0].t > 1.0) h.shift();
    let best = 0;
    for (let i = 0; i < h.length - 1; i++) {
      const o = h[i];
      if (t - o.t < 0.08) break;
      const comp = s.quat ? 2 * Math.acos(Math.min(1, Math.abs(s.quat.dot(o.quat)))) / DEG : angleDiff(s.heading, o.heading);
      const head = 2 * Math.acos(Math.min(1, Math.abs(s.rel.dot(o.rel)))) / DEG;
      // How much more the compass moved than the head did.
      const excess = comp - head * 1.3;
      if (head < HEAD_STILL) best = Math.max(best, excess / HEADING_JUMP);
    }
    this.level = Math.max(this.level * 0.9, Math.min(1, best));
    if (best >= 1) { this._press(); h.length = 0; }
  }
}
