// Lists everything the rig needs in ../sw.js, so it can be saved for offline. build.sh runs this last.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const root = join(import.meta.dirname, ".."), dir = (d) => readdirSync(join(root, d)).filter((f) => !f.startsWith(".")).map((f) => `${d}/${f}`), sum = (b) => createHash("sha256").update(b).digest("hex");
const files = ["index.html", "manifest.webmanifest", "rig/app.js", "rig/style.css", "rig/bike.bin", "rig/rider.bin", "rig/plants.bin", ...dir("rig/fonts"), ...dir("rig/icons"), ...dir("rig/textures")].sort().map((f) => [f, sum(readFileSync(join(root, f)))]);
const sw = readFileSync(join(root, "sw.js"), "utf8"), version = sum(JSON.stringify(files) + sw.replace(/^const (VERSION|FILES).*$/gm, "")).slice(0, 10);
writeFileSync(join(root, "sw.js"), sw.replace(/^const VERSION = .*$/m, `const VERSION = "${version}";`).replace(/^const FILES = .*$/m, `const FILES = ${JSON.stringify(files)}; // [path, sha-256]`));
console.log("offline copy", version, files.length, "files", (files.reduce((t, [f]) => t + readFileSync(join(root, f)).length, 0) / 1e6).toFixed(1), "MB");
