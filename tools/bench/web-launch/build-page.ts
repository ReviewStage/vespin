import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

interface ResolvingContext {
  resolve(
    source: string,
    importer: string,
    options: { skipSelf: boolean },
  ): Promise<{ id: string } | null>;
}

interface VitePlugin {
  readonly name: string;
  resolveId(
    this: ResolvingContext,
    source: string,
    importer: string | undefined,
  ): Promise<{ id: string } | null>;
}

interface ViteBuild {
  readonly configFile: false;
  readonly root: string;
  readonly logLevel: "error";
  readonly plugins: readonly VitePlugin[];
  readonly resolve: { readonly alias: Readonly<Record<string, string>> };
  readonly build: {
    readonly outDir: string;
    readonly emptyOutDir: boolean;
    readonly sourcemap: boolean;
    readonly minify: boolean;
    readonly reportCompressedSize: boolean;
  };
}

interface Vite {
  build(config: ViteBuild): Promise<void>;
}

function viteOf(root: string): Promise<Vite> {
  const fromWeb = createRequire(path.join(root, "apps/web/package.json"));

  return import(pathToFileURL(fromWeb.resolve("vite")).href);
}

export async function builtPage(root: string, outDir: string, bench = "web-launch"): Promise<void> {
  const rig = path.join(root, "tools/bench", bench);
  const page = path.join(rig, "page");
  const stubs = path.join(root, "tools/bench/web-launch/page");

  if (!existsSync(path.join(page, "main.ts"))) {
    throw new Error(
      `${root} has no ${bench} bench; check out a commit that has tools/bench/${bench}, or compare one build under several --housekeeping modes`,
    );
  }

  const resolvedFrom = [
    path.join(root, "apps/web/index.html"),
    path.join(root, "packages/host/src/index.ts"),
  ];

  const vite = await viteOf(root);

  await vite.build({
    configFile: false,
    root: page,
    logLevel: "error",
    plugins: [
      {
        name: "resolved-as-the-web-app",
        async resolveId(this: ResolvingContext, source: string, importer: string | undefined) {
          if (importer === undefined || !importer.startsWith(rig)) return null;

          if (/^[./\0]/.test(source)) return null;

          for (const from of resolvedFrom) {
            const resolved = await this.resolve(source, from, { skipSelf: true });

            if (resolved !== null) return resolved;
          }

          return null;
        },
      },
    ],
    resolve: {
      alias: {
        "node:assert/strict": path.join(stubs, "node-assert.ts"),
        "node:assert": path.join(stubs, "node-assert.ts"),
        "node:util": path.join(stubs, "node-util.ts"),
        "@repo/wire/testing": path.join(root, "packages/wire/src/testing/http-client-fake.ts"),
      },
    },
    build: {
      outDir,
      emptyOutDir: true,
      sourcemap: true,
      minify: false,
      reportCompressedSize: false,
    },
  });
}
