// The skies the window check pages reflect: blue above, pale horizon, dark street; a dark one for the evening.
import * as THREE from "three";

const VS = "varying vec3 v; void main(){ v = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }";
const FS = `uniform vec3 z, h, g; varying vec3 v;
void main(){ float y = normalize(v).y; gl_FragColor = vec4(mix(g, mix(h, z, smoothstep(0.0, 0.5, y)), smoothstep(-0.03, 0.03, y)), 1.0); }`;

function sky(renderer, zenith, horizon, ground) {
  const s = new THREE.Scene(), c = (hex) => ({ value: new THREE.Color(hex) });
  s.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 32), new THREE.ShaderMaterial({ side: THREE.BackSide,
    uniforms: { z: c(zenith), h: c(horizon), g: c(ground) }, vertexShader: VS, fragmentShader: FS })));
  return new THREE.PMREMGenerator(renderer).fromScene(s).texture;
}

/** setSky(night): the scene's reflections, sun and background for day or evening. */
export function skies(renderer, scene) {
  const day = sky(renderer, 0x5f8fc8, 0xd5e0ea, 0x5a5a55), evening = sky(renderer, 0x05070d, 0x141a28, 0x08080a);
  const sun = new THREE.DirectionalLight(0xfff2dd); sun.position.set(30, 45, 40); scene.add(sun);
  return (night) => {
    scene.environment = night ? evening : day; scene.environmentIntensity = night ? 1 : 0.8; sun.intensity = night ? 0.1 : 2.2;
    scene.background = new THREE.Color(night ? 0x0b0d12 : 0xa9c2da);
  };
}
