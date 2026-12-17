// Bundles the API server into one file (dist/server.js) and copies the SQL migrations next to it.
import { build } from "esbuild";
import { cp, mkdir } from "node:fs/promises";

await mkdir("dist", { recursive: true });
await build({
  entryPoints: ["server/index.ts"],
  outfile: "dist/server.js",
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  sourcemap: false,
  legalComments: "none",
  // some CJS dependencies call require() at runtime
  banner: {
    js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);",
  },
});
await cp("server/migrations", "dist/migrations", { recursive: true });
console.log("built dist/server.js");
