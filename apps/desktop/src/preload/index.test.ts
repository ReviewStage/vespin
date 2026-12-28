import path from "node:path";
import { build } from "esbuild";
import { expect, it } from "vitest";

const PRELOAD_BYTES_MOST = 16_384;

it("bundles the preload without a schema, client, or SDK runtime", async () => {
  const { outputFiles } = await build({
    entryPoints: [path.join(import.meta.dirname, "index.ts")],
    bundle: true,
    platform: "node",
    format: "cjs",
    external: ["electron"],
    write: false,
  });

  expect(outputFiles[0]?.contents.byteLength).toBeLessThan(PRELOAD_BYTES_MOST);
});
