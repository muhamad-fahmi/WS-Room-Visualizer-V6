import {
  readFile,
  writeFile,
  mkdir,
  readdir,
  rm,
  copyFile,
} from "node:fs/promises";
import path from "node:path";
let assets = {};
async function walk(dir) {
  for (let e of await readdir(dir, { withFileTypes: true })) {
    let p = path.join(dir, e.name);
    if (e.isDirectory()) await walk(p);
    else
      assets["/" + p.replace(/^web[\\/]/, "").replaceAll("\\", "/")] = (
        await readFile(p)
      ).toString("base64");
  }
}
await walk("web");
const handler = await readFile("worker/handler.mjs", "utf8");
await rm("dist", { recursive: true, force: true });
await mkdir("dist/server", { recursive: true });
await writeFile(
  "dist/server/index.js",
  "const ASSETS=" + JSON.stringify(assets) + ";\n" + handler,
);
console.log("Worker built:", Object.keys(assets).length, "assets");
