import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const lumoraRoot = path.resolve(here, "..");
const distDir = path.join(lumoraRoot, "dist");
const targetDir = path.resolve(lumoraRoot, "..", "..", "aplus_kids_web", "public", "games", "lumora");

if (!fs.existsSync(distDir)) {
  console.error(`Missing build output at ${distDir}. Run "npm run build" first.`);
  process.exit(1);
}

fs.rmSync(targetDir, { recursive: true, force: true });
fs.mkdirSync(targetDir, { recursive: true });
fs.cpSync(distDir, targetDir, { recursive: true });

console.log(`Synced Lumora production build:\n  from: ${distDir}\n    to: ${targetDir}`);
