import * as THREE from "three";

/**
 * Generates a soft glowing radial alpha texture for Three.js PointsMaterial
 * so floating dawn motes, fireflies, Lightstone sparkles & glimmer wisps
 * render as luminous organic orbs instead of harsh square pixels.
 */
export function createSoftOrbTexture(
  innerColor = "rgba(255,255,255,1)",
  midColor = "rgba(255,255,255,0.45)",
  outerColor = "rgba(255,255,255,0)",
): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext("2d");
  if (ctx) {
    const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    g.addColorStop(0, innerColor);
    g.addColorStop(0.38, midColor);
    g.addColorStop(1, outerColor);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
