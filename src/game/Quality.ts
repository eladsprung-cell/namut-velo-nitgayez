// Graphics quality (Low / Medium / High). The levels themselves are defined in game.json → graphics.
// The chosen level is read by the material/texture factories while the scene is built, so changing
// it in Settings reloads the game. On first launch the level is guessed from the phone's GPU, and
// during the first runs it is lowered automatically if the game runs slowly.
import type { GraphicsConfig, QualityDef, QualityLevel } from '../core/config';

export const QUALITY_LEVELS: QualityLevel[] = ['low', 'medium', 'high'];

/** Current quality settings (read everywhere while building meshes). */
export let Q: QualityDef & { level: QualityLevel } = {
  level: 'medium', pixelRatio: 1.25, shadows: true, shadowMapSize: 1024, softShadows: false, bloom: false,
  pbr: true, envMap: true, particles: 1, detail: 1, people: 1, antialias: false,
};

export function setQuality(level: QualityLevel, cfg: GraphicsConfig) {
  Q = { ...cfg.levels[level], level };
}

/** Best guess for a phone we have never measured: by GPU name, memory and CPU cores. */
export function guessQuality(): QualityLevel {
  let gpu = '';
  try {
    const c = document.createElement('canvas');
    const gl = (c.getContext('webgl2') || c.getContext('webgl')) as WebGLRenderingContext | null;
    if (gl) {
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      gpu = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch { /* no WebGL info */ }
  const mem = (navigator as any).deviceMemory as number | undefined;
  const cores = navigator.hardwareConcurrency || 4;
  let q: QualityLevel = 'medium';
  const adreno = /adreno[^\d]*(\d{3})/i.exec(gpu);
  const mali = /mali-?g(\d{2,3})/i.exec(gpu);
  if (adreno) {
    const n = +adreno[1];
    q = n >= 640 ? 'high' : n >= 600 || (n >= 530 && n < 600) ? 'medium' : 'low';
    if (n >= 700) q = 'high';
  } else if (mali) {
    const n = +mali[1];
    q = n >= 710 || (n >= 76 && n < 100) ? 'high' : n >= 57 ? 'medium' : 'low';
  } else if (/immortalis|apple|nvidia|geforce|radeon|amd|iris|xclipse/i.test(gpu)) q = 'high';
  else if (/powervr|mali-[t4]|swiftshader|llvmpipe|software/i.test(gpu)) q = 'low';
  else if (cores >= 8 && (mem ?? 4) >= 6) q = 'high';
  if (mem !== undefined && mem <= 3 && q !== 'low') q = 'medium';
  if (mem !== undefined && mem <= 2) q = 'low';
  return q;
}

/** One level down (used by the automatic slow-device check). */
export function lowerQuality(level: QualityLevel): QualityLevel {
  return level === 'high' ? 'medium' : 'low';
}
