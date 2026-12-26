// Post-processing on pmndrs `postprocessing` (explorer/clouds_design.md C1: Takram's atmosphere and
// clouds are effects for this composer, not three's own). Chain: scene (half-float HDR, 4× MSAA)
// → N8AO ambient occlusion → one effect pass: Night glow (bloom) → exposure → PBR Neutral tone
// mapping → sRGB. Replaces three's GTAOPass / UnrealBloomPass / OutputPass with the same look.
// useAtmosphere(effect, k): the atmosphere's haze + sky go in front (atmosphere.js), between a
// 1/k and a k scale so its relative light units meet ours.
import * as THREE from "three";
import { EffectComposer, RenderPass, EffectPass, BloomEffect, ToneMappingEffect, ToneMappingMode,
         Effect } from "postprocessing";
import { N8AOPostPass } from "n8ao";

const BLOOM = { intensity: 1.4, threshold: 0.4, smoothing: 0.1, radius: 0.85 };   // halos, flames, lit lenses (their linear values sit under 1)
const AO = { aoRadius: 2.0, distanceFalloff: 1.0, intensity: 2.0, aoSamples: 16, denoiseSamples: 8, denoiseRadius: 8 };

/** Linear colour × exposure (three's renderer.toneMappingExposure, which the composer bypasses). */
class ExposureEffect extends Effect {
  constructor() {
    super("ExposureEffect", "uniform float exposure;\n"
      + "void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {\n"
      + "  outputColor = vec4(inputColor.rgb * exposure, inputColor.a); }",
      { uniforms: new Map([["exposure", new THREE.Uniform(1.0)]]) });
  }
  set value(v) { this.uniforms.get("exposure").value = v; }
}

/** {composer, ao, setExposure(x), setGlow(on), render(), setSize(w, h)} for renderer / scene / camera. */
export function createPost(renderer, scene, camera) {
  renderer.toneMapping = THREE.NoToneMapping;        // tone mapping is the last effect now
  const w = window.innerWidth, h = window.innerHeight;
  const msaa = new URLSearchParams(location.search).get("msaa");      // ?msaa=0|2|4 (frame-rate tests)
  const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: msaa === null ? 4 : Number(msaa) });
  composer.addPass(new RenderPass(scene, camera));
  const ao = new N8AOPostPass(scene, camera, w, h);
  Object.assign(ao.configuration, AO, { gammaCorrection: false, halfRes: true });   // more passes follow; half
                                                     // resolution: soft shading, ~4× cheaper (Matthew's 2070 Super: 25 fps)
  composer.addPass(ao);
  const bloom = new BloomEffect({ intensity: 0, luminanceThreshold: BLOOM.threshold,
                                  luminanceSmoothing: BLOOM.smoothing, mipmapBlur: true, radius: BLOOM.radius });
  const exposure = new ExposureEffect();
  const tone = new ToneMappingEffect({ mode: ToneMappingMode.NEUTRAL });
  let pass = new EffectPass(camera, bloom, exposure, tone), atmoPasses = [];
  composer.addPass(pass);
  return {
    composer, ao,
    /** effects: [clouds?, aerial perspective], in their units between a 1/k and a k scale. Call again
     *  to change them (clouds on / off). Own passes: EffectPass may reorder the effects inside one. */
    useAtmosphere(effects, k) {
      for (const p of atmoPasses) composer.removePass(p);   // not dispose(): it would dispose the effects
      const down = new ExposureEffect(), up = new ExposureEffect();
      down.value = 1 / k; up.value = k;
      atmoPasses = [new EffectPass(camera, down), new EffectPass(camera, ...effects)];
      atmoPasses.forEach((p) => composer.addPass(p));
      composer.removePass(pass);
      pass = new EffectPass(camera, up, bloom, exposure, tone);
      composer.addPass(pass);
    },
    setExposure(x) { exposure.value = x; },
    setTone(name) { tone.mode = name === "agx" ? ToneMappingMode.AGX : ToneMappingMode.NEUTRAL; },
    setGlow(on) { bloom.intensity = on ? BLOOM.intensity : 0; },
    render() { composer.render(); },
    setSize(width, height) { composer.setSize(width, height); },
  };
}
