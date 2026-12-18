import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const panelRoot = fileURLToPath(new URL("..", import.meta.url));
const panelRequire = createRequire(path.join(panelRoot, "package.json"));

const MARKDOWN_HTML_PARSER = path.join(panelRoot, "src/markdown-html-parser.ts");

const DIFF_MARKUP = path.join(panelRoot, "src/diff-view/inline-styles.ts");

const REDIRECTS = new Map([
  ["rehype-raw", MARKDOWN_HTML_PARSER],
  ["hast-util-to-html", DIFF_MARKUP],
]);

const PIERRE_MARKUP = /^\.{1,2}\/(?:utils\/)?hastToHtml\.js$/;

const PIERRE_MODULE = /[\\/]@pierre[\\/]diffs[\\/]dist[\\/]/;

export const REDIRECTED = /^(?:rehype-raw|hast-util-to-html|\.{1,2}\/(?:utils\/)?hastToHtml\.js)$/;

export function redirectOf(specifier, importer) {
  if (PIERRE_MARKUP.test(specifier)) {
    return importer !== undefined && PIERRE_MODULE.test(importer) ? DIFF_MARKUP : undefined;
  }

  const target = REDIRECTS.get(specifier);

  return target === undefined || importer === target ? undefined : target;
}

const LIVED_IN_FIXTURE = path.join(panelRoot, "src/tasks/lived-in-fixture.ts");

const LIVED_IN_FIXTURE_LEFT_OUT = path.join(panelRoot, "src/tasks/tasks-lived-in-left-out.ts");

const LIVED_IN_SPECIFIER = /(?:^|\/)lived-in-fixture\.js$/;

export function livedInFixtureLeftOut(specifier, importer) {
  if (importer === undefined || !LIVED_IN_SPECIFIER.test(specifier)) return undefined;
  const resolved = path.resolve(path.dirname(importer), specifier.replace(/\.js$/, ".ts"));

  return resolved === LIVED_IN_FIXTURE ? LIVED_IN_FIXTURE_LEFT_OUT : undefined;
}

const DEMO_FIXTURE_FILE = /(?:^|[\\/])lived-in-[^\\/]*$/;

export function assertDemoFixtureLeftOut(build, files) {
  const shipped = [...new Set(files.filter((file) => DEMO_FIXTURE_FILE.test(file)))];

  if (shipped.length === 0) return;

  throw new Error(
    `${build} ships the lived-in demo fixture, which only source builds may hold:\n${shipped.join("\n")}`,
  );
}

const DEMO_RUNS_ON = [
  /[\\/]panel[\\/]src[\\/]tasks[\\/]tasks-fixture-loader\.ts(?:\?|$)/,
  /[\\/]host[\\/]src[\\/]fixture-inbox\.ts(?:\?|$)/,
];

export function assertDemoFixtureShipped(build, files) {
  const missing = DEMO_RUNS_ON.filter((module) => !files.some((file) => module.test(file)));

  if (missing.length === 0) return;

  throw new Error(
    `${build} leaves out the fixture the public /demo runs on:\n${missing.map(String).join("\n")}`,
  );
}

export const LUCIDE_WHOLE = panelRequire.resolve("lucide-react");

export function lucideWholeModule(file) {
  return `export { icons } from ${JSON.stringify(file)};`;
}

const HIGHLIGHT_WORKER_LEFT_OUT =
  /^(?:shiki\/langs|shiki\/wasm|@pierre\/highlights\/themes\/loader|@pierre\/theming\/themes)$/;

const highlightWorkerSetsLeftOut = {
  name: "highlight-worker-sets-left-out",
  setup(build) {
    build.onResolve({ filter: HIGHLIGHT_WORKER_LEFT_OUT }, (args) => ({
      path: args.path,
      namespace: "highlight-worker-left-out",
    }));
    build.onLoad({ filter: /.*/, namespace: "highlight-worker-left-out" }, (args) => ({
      contents: `throw new Error(${JSON.stringify(`${args.path} is left out of the highlight worker, which is handed what it highlights with.`)});`,
      loader: "js",
    }));
  },
};

export const HIGHLIGHT_WORKER_BUILD = {
  entryPoints: [fileURLToPath(import.meta.resolve("@pierre/diffs/worker/worker.js"))],
  bundle: true,
  write: false,
  platform: "browser",
  format: "iife",
  target: "chrome140",
  minify: true,
  conditions: ["production"],
  plugins: [highlightWorkerSetsLeftOut],
  define: { "process.env.NODE_ENV": '"production"' },
  logLevel: "info",
};

const PDF_WORKER_FILE = createRequire(
  fileURLToPath(import.meta.resolve("@repo/ui/pdf-pages")),
).resolve("pdfjs-dist/build/pdf.worker.min.mjs");

export function panelDefines(highlightWorkerText) {
  return {
    "process.env.NODE_ENV": '"production"',
    "process.env.IS_PREACT": '"false"',
    DIFF_HIGHLIGHT_WORKER: JSON.stringify(highlightWorkerText),
    PDF_WORKER: JSON.stringify(readFileSync(PDF_WORKER_FILE, "utf8")),
  };
}

export function panelStaticDirectories() {
  return [
    { from: path.join(panelRoot, "voices"), to: "voices" },
    { from: path.join(panelRoot, "src/tips/clips"), to: "tip-clips" },
    { from: path.dirname(panelRequire.resolve("@repo/ui/boot/boot-mark.js")), to: "boot" },
  ];
}
