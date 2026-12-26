// Living-room game: the farm is hidden and the phone's back camera is shown
// behind the pigs, so they charge at you through your own room.
import * as THREE from 'three';

// Horizontal field of view of a typical phone main camera along the long side
// of the image. Used to show the camera image at roughly true scale.
const CAM_LONG_FOV = 66;
const QUAD_DIST = 40;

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
  // Call it synchronously inside a tap where possible (iPhone).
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

  // Turn the camera off (saves battery when it isn't needed).
  stop() {
    if (!this.stream) return;
    this.stream.getTracks().forEach(t => t.stop());
    this.stream = null;
    this.video.srcObject = null;
  }

  // Tan of half the field of view (x = horizontal, y = vertical) of the image.
  tanHalf() {
    const w = this.video.videoWidth || 4, h = this.video.videoHeight || 3;
    const t = Math.tan(CAM_LONG_FOV / 2 * THREE.MathUtils.DEG2RAD);
    return w >= h ? { x: t, y: t * h / w } : { x: t * w / h, y: t };
  }
}

// ---------- farm <-> living room ----------
export class RoomMode {
  constructor({ scene, camera, world, feed, settings }) {
    Object.assign(this, { scene, camera, world, feed, settings });
    this.on = false;
    this.mode = 'phone';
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
  }

  // Switch to the living room. Resolves to false if there is no camera.
  async enter() {
    const ok = await this.feed.request();
    if (ok) {
      this.quadMat.uniforms.map.value = this.feed.texture;
      this._set(true);
    }
    return ok;
  }

  exit() { this._set(false); }

  _set(on) {
    this.on = on;
    this.world.visible = !on;
    this.quad.visible = on;
    // No farm fog over the pigs in your room.
    if (this.fog && this.scene.fog) {
      this.scene.fog.near = on ? 1e4 : this.fog.near;
      this.scene.fog.far = on ? 2e4 : this.fog.far;
    }
  }

  // Field of view for phone mode: zoom so the camera image fills the screen
  // at true scale (like a normal AR app).
  phoneFov(aspect, base = 70) {
    if (!this.on || !this.feed.live) return base;
    const t = this.feed.tanHalf();
    return 2 * Math.atan(Math.min(t.y, t.x / aspect)) * THREE.MathUtils.RAD2DEG;
  }

  update() {
    if (!this.quad.visible) return;
    const t = this.feed.tanHalf();
    let zoom;
    if (this.mode === 'vr') {
      // True scale (times the user's size setting), soft black edges around it.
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
}
