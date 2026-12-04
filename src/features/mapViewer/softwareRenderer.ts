/** True for a WebGL renderer name that rasterises on the CPU (SwiftShader, llvmpipe, WARP). */
export function isSoftwareRendererName(name: string): boolean {
  return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
}

let detected: boolean | undefined;

/**
 * Whether WebGL runs without a GPU here. Antialiasing is fixed when a context is created, so this
 * asks a throwaway context first; the answer is kept for the page's life.
 */
export function isSoftwareRenderer(): boolean {
  if (detected !== undefined) return detected;
  detected = false;
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    if (gl) {
      const info = gl.getExtension("WEBGL_debug_renderer_info");
      const name: unknown = gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
      detected = typeof name === "string" && isSoftwareRendererName(name);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    }
  } catch {
    // No WebGL at all: the viewer reports that itself.
  }
  return detected;
}
