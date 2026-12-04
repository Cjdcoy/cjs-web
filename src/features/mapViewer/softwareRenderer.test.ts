import { describe, expect, it } from "vitest";
import { isSoftwareRendererName } from "./softwareRenderer";

describe("isSoftwareRendererName", () => {
  it.each([
    "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (LLVM 10.0.0) (0x0000C0DE)), SwiftShader driver)",
    "llvmpipe (LLVM 15.0.7, 256 bits)",
    "ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0)",
    "Apple Software Renderer",
  ])("treats %s as CPU rendering", (name) => {
    expect(isSoftwareRendererName(name)).toBe(true);
  });

  it.each([
    "ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)",
    "ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)",
    "Mali-G78",
    "",
  ])("treats %s as a GPU", (name) => {
    expect(isSoftwareRendererName(name)).toBe(false);
  });
});
