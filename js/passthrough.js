// Living-room mode: the phone's back camera is shown behind the game, and the
// farm crumbles away around you over a few seconds (and comes back the same way).
import * as THREE from 'three';
import { DISSOLVE } from './dissolve.js';

// Horizontal field of view of a typical phone main camera along the long side
// of the image. Used to show the camera image at roughly true scale.
const CAM_LONG_FOV = 66;
const QUAD_DIST = 40;
const SWITCH_TIME = 2.6;      // seconds for the farm to dissolve / come back
const FEET_DWELL = 1.5;       // seconds of looking at your feet to switch

// ---------- camera feed ----------
export class CameraFeed {
  constructor(video) {
    this.video = video;
    this.stream = null;
    this.error = null;
    this.texture = null;
    this._pending = null;
  }

  get live() {
    return !!this.stream && this.stream.getVideoTracks().some(t => t.readyState === 'live');
  }

  // Ask for the back camera. Resolves to true/false, never rejects.
  request() {
    if (this.live) return Promise.resolve(true);
    if (this._pending) return this._pending;
    const md = navigator.mediaDevices;
    if (!md || !md.getUserMedia) {
      this.error = window.isSecureContext ? 'nocamera' : 'insecure';
      return Promise.resolve(false);
    }
    this._pending = md.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 960 }, frameRate: { ideal: 30 } },
    }).then(stream => {
      this.stream = stream;
      this.error = null;
      this.video.srcObject = stream;
      this.video.play().catch(() => {});
      if (!this.texture) {
        this.texture = new THREE.VideoTexture(this.video);
        this.texture.colorSpace = THREE.SRGBColorSpace;
      }
      return true;
    }).catch(err => {
      this.error = err && (err.name === 'NotAllowedError' || err.name === 'SecurityError') ? 'denied' : 'nocamera';
      console.warn('camera:', err);
      return false;
    }).finally(() => { this._pending = null; });
    return this._pending;
  }

  // Tan of half the field of view (x = horizontal, y = vertical) of the image.
  tanHalf() {
    const w = this.video.videoWidth || 4, h = this.video.videoHeight || 3;
    const t = Math.tan(CAM_LONG_FOV / 2 * THREE.MathUtils.DEG2RAD);
    return w >= h ? { x: t, y: t * h / w } : { x: t * w / h, y: t };
  }
}

// ---------- the switch between farm and living room ----------
const ease = k => k * k * k;   // slow start (stuff near you), fast at the end (sky)

export class WorldSwitch {
  constructor({ scene, camera, world, feed, effects, sfx, settings }) {
    Object.assign(this, { scene, camera, world, feed, effects, sfx, settings });
    this.k = 0;          // 0 = farm, 1 = living room
    this.target = 0;
    this.mode = 'phone';
    this.feetDwell = 0;
    this.feetArmed = true;
    this.lastToggle = -10;
    this.time = 0;
    this.fog = scene.fog ? { near: scene.fog.near, far: scene.fog.far } : null;

    // Camera image: a quad far in front of the camera, drawn before everything else.
    this.quadMat = new THREE.ShaderMaterial({
      uniforms: { map: { value: null }, edge: { value: 0.04 } },
      depthTest: false, depthWrite: false, fog: false,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform sampler2D map; uniform float edge; varying vec2 vUv; void main(){ vec4 c = texture2D(map, vUv); float e = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y)); gl_FragColor = vec4(c.rgb * smoothstep(0.0, edge, e), 1.0);\n#include <colorspace_fragment>\n}',
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.quadMat);
    this.quad.position.z = -QUAD_DIST;
    this.quad.renderOrder = -10;
    this.quad.frustumCulled = false;
    this.quad.visible = false;
    camera.add(this.quad);

    this._makeFeetDisc();
    this._ray = new THREE.Raycaster();
    this._v = new THREE.Vector3();
  }

  _makeFeetDisc() {
    const c = document.createElement('canvas');
    c.width = c.height = 512;
    this.discCanvas = c;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.disc = new THREE.Mesh(new THREE.CircleGeometry(0.55, 40).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, fog: false }));
    this.disc.renderOrder = 5;
    this.disc.visible = false;
    this.scene.add(this.disc);
    this._drawDisc();
  }

  _drawDisc() {
    const g = this.discCanvas.getContext('2d');
    const toRoom = this.target === 0;
    g.clearRect(0, 0, 512, 512);
    g.fillStyle = 'rgba(15,10,35,0.72)';
    g.beginPath(); g.arc(256, 256, 250, 0, Math.PI * 2); g.fill();
    g.lineWidth = 14; g.strokeStyle = toRoom ? '#4de1c1' : '#ffd23f';
    g.beginPath(); g.arc(256, 256, 236, 0, Math.PI * 2); g.stroke();
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff';
    g.font = '160px system-ui, "Apple Color Emoji", "Noto Color Emoji", sans-serif';
    g.fillText(toRoom ? '🏠' : '🐷', 256, 230);
    g.font = '800 54px system-ui, sans-serif';
    g.fillText(toRoom ? 'WOONKAMER' : 'BOERDERIJ', 256, 380);
    g.font = '600 34px system-ui, sans-serif';
    g.fillText('kijk hier', 256, 100);
    this.disc.material.map.needsUpdate = true;
  }

  get inRoom() { return this.target === 1; }
  get busy() { return this.k > 0 && this.k < 1; }

  // Returns a promise of true if the switch started.
  async toggle() {
    if (this.time - this.lastToggle < 0.8) return false;
    this.lastToggle = this.time;
    if (this.target === 0) {
      const ok = await this.feed.request();
      if (!ok) {
        this._say(this.feed.error === 'denied' ? 'Geen camera-toegang' : 'Geen camera gevonden', '#ff8fa3');
        return false;
      }
      this.quadMat.uniforms.map.value = this.feed.texture;
      this.target = 1;
    } else {
      this.target = 0;
    }
    this.sfx.warp?.(this.target === 1);
    this._say(this.target === 1 ? 'WOONKAMER' : 'BOERDERIJ', this.target === 1 ? '#4de1c1' : '#ffd23f');
    this._drawDisc();
    return true;
  }

  _say(text, color) {
    const p = new THREE.Vector3(0, 0.25, -3).applyMatrix4(this.camera.matrixWorld);
    this.effects.floatText(p, text, color);
  }

  // Instantly back to the farm (used when leaving to the menu).
  reset() {
    this.k = this.target = 0;
    this.feetDwell = 0;
    this._apply();
    this._drawDisc();
    this.disc.visible = false;
  }

  // Field of view for phone mode: zoom so the camera image fills the screen
  // at true scale (like a normal AR app).
  phoneFov(aspect, base = 70) {
    if (this.k <= 0 || !this.feed.live) return base;
    const t = this.feed.tanHalf();
    const cover = 2 * Math.atan(Math.min(t.y, t.x / aspect)) * THREE.MathUtils.RAD2DEG;
    return THREE.MathUtils.lerp(base, cover, THREE.MathUtils.smoothstep(this.k, 0, 0.6));
  }

  _apply() {
    const k = this.k;
    DISSOLVE.uDisR.value = k <= 0 ? 0 : 0.3 + 700 * ease(k);
    this.world.visible = k < 1;
    this.quad.visible = k > 0;
    if (this.fog && this.scene.fog) {
      const f = 1 / Math.max(1e-3, 1 - k) ** 2;
      this.scene.fog.near = this.fog.near * f;
      this.scene.fog.far = this.fog.far * f;
    }
  }

  // ctx.active: whether looking at your feet may switch (game running).
  // Returns the dwell progress (0..1) while looking at your feet, else -1.
  update(dt, { active }) {
    this.time += dt;
    if (this.k !== this.target) {
      const step = dt / SWITCH_TIME;
      this.k = this.target > this.k ? Math.min(this.target, this.k + step) : Math.max(this.target, this.k - step);
    }
    this.camera.getWorldPosition(DISSOLVE.uDisC.value);
    this._apply();

    if (this.quad.visible) {
      const t = this.feed.tanHalf();
      let zoom;
      if (this.mode === 'vr') {
        // True scale (times the user's zoom setting), soft black edges around it.
        zoom = this.settings.camZoom || 1;
        this.quadMat.uniforms.edge.value = 0.04;
      } else {
        // Phone: always fill the whole screen.
        const ty = Math.tan(this.camera.fov / 2 * THREE.MathUtils.DEG2RAD);
        zoom = Math.max(1, ty * this.camera.aspect / t.x, ty / t.y);
        this.quadMat.uniforms.edge.value = 0.0001;
      }
      this.quad.scale.set(2 * QUAD_DIST * t.x * zoom, 2 * QUAD_DIST * t.y * zoom, 1);
    }

    // The "look at your feet" switch.
    this.disc.visible = active;
    if (!active) { this.feetDwell = 0; return -1; }
    const cam = this.camera.getWorldPosition(this._v);
    this.disc.position.set(cam.x, 0.03, cam.z);
    const fwd = this.camera.getWorldDirection(new THREE.Vector3());
    this.disc.rotation.y = Math.atan2(-fwd.x, -fwd.z);
    let onDisc = false;
    if (fwd.y < -0.3) {
      const t = (0.03 - cam.y) / fwd.y;
      const hx = cam.x + fwd.x * t - cam.x, hz = cam.z + fwd.z * t - cam.z;
      onDisc = hx * hx + hz * hz < 0.7 * 0.7;
    }
    if (!onDisc) this.feetArmed = true;
    if (onDisc && this.feetArmed && !this.busy) {
      this.feetDwell += dt;
      if (this.feetDwell >= FEET_DWELL) { this.feetDwell = 0; this.feetArmed = false; this.toggle(); }
    } else {
      this.feetDwell = Math.max(0, this.feetDwell - dt * 2);
    }
    return onDisc ? this.feetDwell / FEET_DWELL : -1;
  }
}
