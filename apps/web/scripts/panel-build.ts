import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import {
  assertDemoFixtureLeftOut,
  assertDemoFixtureShipped,
  HIGHLIGHT_WORKER_BUILD,
  LUCIDE_WHOLE,
  livedInFixtureLeftOut,
  lucideWholeModule,
  panelDefines,
  panelStaticDirectories,
  redirectOf,
} from "@repo/panel/build-table";
import { build } from "esbuild";
import type { Plugin } from "vite";

const LUCIDE_WHOLE_ID = "\0lucide-whole";

const CONTENT_TYPES = new Map([
  [".png", "image/png"],
  [".m4a", "audio/mp4"],
  [".mp4", "video/mp4"],
  [".webp", "image/webp"],
  [".js", "text/javascript"],
]);

const LUCIDE_DYNAMIC_IMPORT = /\bimport\(\s*["']lucide-react["']\s*\)/;

async function filesUnder(directory: string): Promise<readonly string[]> {
  const entries = await readdir(directory, { recursive: true, withFileTypes: true });

  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(directory, path.join(entry.parentPath, entry.name)));
}

export function panelResolve(): Plugin {
  let lucideWhole = LUCIDE_WHOLE;

  return {
    name: "panel-resolve",
    enforce: "pre",
    configResolved(config) {
      if (config.command === "serve") lucideWhole = "lucide-react";
    },
    resolveId(source, importer) {
      if (source === LUCIDE_WHOLE_ID) return LUCIDE_WHOLE_ID;

      return redirectOf(source, importer);
    },
    load(id) {
      return id === LUCIDE_WHOLE_ID ? lucideWholeModule(lucideWhole) : undefined;
    },
    transform(code, id) {
      if (id.includes("/node_modules/") || !LUCIDE_DYNAMIC_IMPORT.test(code)) return undefined;
      const whole = new RegExp(LUCIDE_DYNAMIC_IMPORT.source, "g");

      return { code: code.replace(whole, `import("${LUCIDE_WHOLE_ID}")`), map: null };
    },
  };
}

function panelFixtureLeftOut(): Plugin {
  let leftOut = false;
  let client = false;

  return {
    name: "panel-fixture-left-out",
    enforce: "pre",
    configResolved(config) {
      leftOut = config.command === "build";
      client = !config.build.ssr;
    },
    resolveId(source, importer) {
      return leftOut ? livedInFixtureLeftOut(source, importer) : undefined;
    },
    generateBundle(_options, bundle) {
      if (!leftOut) return;

      const files = Object.values(bundle).flatMap((output) =>
        output.type === "chunk" ? [output.fileName, ...output.moduleIds] : [output.fileName],
      );

      assertDemoFixtureLeftOut("The web build", files);

      if (client) assertDemoFixtureShipped("The web build", files);
    },
  };
}

function panelDefine(): Plugin {
  return {
    name: "panel-define",
    async config() {
      const worker = await build(HIGHLIGHT_WORKER_BUILD);

      const { "process.env.NODE_ENV": _mode, ...define } = panelDefines(
        worker.outputFiles?.[0]?.text ?? "",
      );

      return { define };
    },
  };
}

function panelStaticFiles(assetBase: string): Plugin {
  const served = panelStaticDirectories().map(({ from, to }) => ({
    from,
    prefix: `${assetBase}${to}/`,
  }));

  let ssr = false;

  return {
    name: "panel-static-files",
    configResolved(config) {
      ssr = Boolean(config.build.ssr);
    },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const url = decodeURIComponent((request.url ?? "").split("?")[0] ?? "");
        const found = served.find(({ prefix }) => url.startsWith(prefix));

        if (found === undefined) return next();
        const file = path.join(found.from, url.slice(found.prefix.length));

        if (!file.startsWith(found.from + path.sep)) return next();
        readFile(file).then(
          (bytes) => {
            const type = CONTENT_TYPES.get(path.extname(file));

            if (type !== undefined) response.setHeader("content-type", type);
            response.end(bytes);
          },
          () => next(),
        );
      });
    },
    async generateBundle() {
      if (ssr) return;

      for (const { from, prefix } of served) {
        for (const file of await filesUnder(from)) {
          this.emitFile({
            type: "asset",
            fileName: `${prefix.slice(1)}${file.split(path.sep).join("/")}`,
            source: await readFile(path.join(from, file)),
          });
        }
      }
    },
  };
}

export function panelBuild(assetBase: string): Plugin[] {
  return [panelResolve(), panelFixtureLeftOut(), panelDefine(), panelStaticFiles(assetBase)];
}
