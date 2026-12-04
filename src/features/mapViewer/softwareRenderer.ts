/** True for a WebGL renderer name that rasterises on the CPU (SwiftShader, llvmpipe, WARP). */
export function isSoftwareRendererName(name: string): boolean {
  return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
}

let detected: boolean | undefined;

/**
 * Whether WebGL runs without a GPU here. Antialiasing is fixed when a context is created, so this
 * asks throwaway contexts first; the answer is kept for the page's life. The browser says so
 * itself by refusing a context that must not have a major performance caveat. The renderer name
 * is the second opinion: privacy shields replace it (Brave reports "Brave"), but it still catches
 * a software renderer the browser does not count as a caveat.
 */
export function isSoftwareRenderer(): boolean {
  if (detected !== undefined) return detected;
  detected = false;
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    if (gl) {
      const info = gl.getExtension("WEBGL_debug_renderer_info");
      const name: unknown = gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      const fast = document
        .createElement("canvas")
        .getContext("webgl2", { failIfMajorPerformanceCaveat: true });
      fast?.getExtension("WEBGL_lose_context")?.loseContext();
      detected = !fast || (typeof name === "string" && isSoftwareRendererName(name));
    }
  } catch {
    // No WebGL at all: the viewer reports that itself.
  }
  return detected;
}
