// "The farm crumbles away around you": every farm material discards fragments
// closer to the player than uDisR, in blocky chunks with a glowing edge. Growing
// uDisR from 0 to ~700 m reveals whatever is behind the farm (the camera feed).
import * as THREE from 'three';

export const DISSOLVE = {
  uDisR: { value: 0 },
  uDisC: { value: new THREE.Vector3(0, 1.75, 0) },
};

export const DISSOLVE_FRAG_HEAD = /* glsl */`
uniform float uDisR;
uniform vec3 uDisC;
varying vec3 vDisP;
float disHash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
// Discards dissolved fragments; returns how much edge glow this fragment gets.
// d = distance used for the dissolve (normally the real distance to the player).
float dissolveAt(float d) {
  if (uDisR <= 0.0) return 0.0;
  float edge = 0.8 + uDisR * 0.12;
  float cell = 1.5 / (1.0 + d * 0.08);          // chunks grow with distance
  float m = d + disHash(floor(vDisP * cell)) * edge - uDisR;
  if (m < 0.0) discard;
  return 1.0 - smoothstep(0.0, 0.3 + edge * 0.3, m);
}
float dissolveFrag() { return dissolveAt(distance(vDisP, uDisC)); }
`;
export const DISSOLVE_GLOW = 'vec3(1.0, 0.62, 0.18)';

// Patch a built-in material (Lambert/Basic/...) so it dissolves.
export function addDissolve(material) {
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, DISSOLVE);
    shader.vertexShader = 'varying vec3 vDisP;\n' + shader.vertexShader.replace('#include <project_vertex>',
      '#include <project_vertex>\nvDisP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = DISSOLVE_FRAG_HEAD + shader.fragmentShader
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nfloat disGlow = dissolveFrag();')
      .replace('#include <premultiplied_alpha_fragment>',
        `gl_FragColor.rgb = mix(gl_FragColor.rgb, ${DISSOLVE_GLOW}, disGlow);\n#include <premultiplied_alpha_fragment>`);
  };
  material.customProgramCacheKey = () => 'dissolve';
  material.needsUpdate = true;
  return material;
}
