import { copyFile, readdir } from "node:fs/promises";
import { build } from "esbuild";

const output = "dist/web";
await build({
  entryPoints: { compiler: "src/web/yowasp-worker.ts", runner: "src/web/runner.ts" },
  bundle: true,
  outdir: output,
  platform: "browser",
  format: "iife",
  external: ["node:*"],
  define: { "import.meta.url": '"https://likec-assets.invalid/"' },
});

const assets = "node_modules/@yowasp/clang/gen";
const files = (await readdir(assets)).filter((name) => name.endsWith(".wasm") || name.endsWith("-resources.tar"));
await Promise.all(files.map((name) => copyFile(`${assets}/${name}`, `${output}/${name}`)));
