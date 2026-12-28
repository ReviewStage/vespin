import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BRAND_ASSETS_DIRECTORY } from "@repo/brand/assets-directory";
import {
  HIGHLIGHT_WORKER_BUILD,
  LUCIDE_WHOLE,
  lucideWholeModule,
  panelDefines,
  panelStaticDirectories,
  REDIRECTED,
  redirectOf,
} from "@repo/panel/build-table";
import { build } from "esbuild";
import { appFlavorDefine, resolveAppFlavor } from "./app-flavor.mjs";
import { writeDockIcons } from "./dock-icons.mjs";
import { projectKeyDefine, signingModeDefine } from "./package-config.mjs";
import { tailwindPlugin } from "./tailwind.mjs";

const NODE_BUNDLE_DEFINES = { "process.env.NODE_ENV": JSON.stringify("production") };

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(scriptDirectory, "..");
const outputRoot = path.join(appRoot, "dist");
const brandRoot = BRAND_ASSETS_DIRECTORY;

const appVersion = JSON.parse(
  await fs.readFile(path.join(appRoot, "package.json"), "utf8"),
).version;

const sentryRelease = `${resolveAppFlavor(process.env).artifactName}@${appVersion}`;

const SENTRY_PROJECT = { SENTRY_ORG: "stage-review", SENTRY_PROJECT: "vespin-desktop" };

const uploadsSourceMaps =
  Boolean(process.env.SENTRY_AUTH_TOKEN) && process.env.GITHUB_EVENT_NAME !== "workflow_dispatch";

const panelRedirects = {
  name: "panel-redirects",
  setup(build) {
    build.onResolve({ filter: REDIRECTED }, (args) => {
      const target = redirectOf(args.path, args.importer);

      return target === undefined ? undefined : { path: target };
    });
  },
};

const LUCIDE_WHOLE_FILE = "lucide-whole-file";

const lucideWholeOnDemand = {
  name: "lucide-whole-on-demand",
  setup(build) {
    build.onResolve({ filter: /^lucide-react$/ }, (args) =>
      args.kind === "dynamic-import" ? { path: "icons", namespace: "lucide-whole" } : undefined,
    );
    build.onLoad({ filter: /.*/, namespace: "lucide-whole" }, () => ({
      contents: lucideWholeModule(LUCIDE_WHOLE_FILE),
      loader: "js",
      resolveDir: appRoot,
    }));
    build.onResolve({ filter: new RegExp(`^${LUCIDE_WHOLE_FILE}$`) }, () => ({
      path: LUCIDE_WHOLE,
      namespace: LUCIDE_WHOLE_FILE,
    }));
    build.onLoad({ filter: /.*/, namespace: LUCIDE_WHOLE_FILE }, async (args) => ({
      contents: await fs.readFile(args.path, "utf8"),
      loader: "js",
      resolveDir: path.dirname(args.path),
    }));
  },
};

const TERMINAL_STYLESHEET = path.join(appRoot, "../../packages/panel/src/terminal/index.css");
const SIDE_STYLESHEETS = new Map([[TERMINAL_STYLESHEET, "terminal.css"]]);

const sideStylesheetsLinked = {
  name: "side-stylesheets-linked",
  setup(build) {
    build.onResolve({ filter: /\.css$/ }, (args) => {
      const stylesheet = path.resolve(args.resolveDir, args.path);

      return args.kind === "import-statement" && SIDE_STYLESHEETS.has(stylesheet)
        ? { path: stylesheet, namespace: "side-stylesheet" }
        : undefined;
    });
    build.onLoad({ filter: /.*/, namespace: "side-stylesheet" }, (args) => ({
      contents: [
        'const link = document.createElement("link");',
        'link.rel = "stylesheet";',
        `link.href = new URL(${JSON.stringify(SIDE_STYLESHEETS.get(args.path))}, import.meta.url).href;`,
        "document.head.append(link);",
      ].join("\n"),
      loader: "js",
    }));
  },
};

function git(...args) {
  return execFileSync("git", args, {
    cwd: appRoot,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
}

function nearestRef() {
  try {
    const ref = git("name-rev", "--name-only", "--no-undefined", "HEAD");

    return ref.replace(/^remotes\/[^/]+\//u, "").replace(/\^0$/u, "");
  } catch {
    return undefined;
  }
}

function worktreeFolder() {
  const gitDirectory = git("rev-parse", "--absolute-git-dir");
  const commonDirectory = path.resolve(appRoot, git("rev-parse", "--git-common-dir"));

  if (gitDirectory === commonDirectory) return undefined;

  return path.basename(git("rev-parse", "--show-toplevel"));
}

function buildCommit() {
  try {
    const commit = {
      sha: git("rev-parse", "--short", "HEAD"),
      dirty: git("status", "--porcelain") !== "",
    };

    const branch = git("rev-parse", "--abbrev-ref", "HEAD");
    const named = branch === "HEAD" ? (nearestRef() ?? worktreeFolder()) : branch;

    if (named !== undefined) commit.branch = named;

    return commit;
  } catch {
    return null;
  }
}

async function assertModuleEntry(document, entry) {
  const html = await fs.readFile(path.join(outputRoot, "renderer", document), "utf8");

  if (!html.includes(`<script type="module" src="${entry}"></script>`)) {
    throw new Error(`${document} must load ${entry} with <script type="module">`);
  }
}

function assertProductionBundles(bundles) {
  execFileSync(
    path.join(appRoot, "..", "..", "scripts", "assert-production-bundles.sh"),
    bundles.map((bundle) => path.join(outputRoot, bundle)),
    { stdio: "inherit" },
  );
}

function sentryCli(...args) {
  const env = { ...process.env, ...SENTRY_PROJECT };

  return spawnSync("sentry-cli", args, { cwd: appRoot, env, stdio: "inherit" }).status === 0;
}

function uploadSourceMaps() {
  const released = sentryCli("releases", "new", sentryRelease);

  if (released) sentryCli("releases", "set-commits", sentryRelease, "--auto", "--ignore-missing");

  const uploaded =
    released &&
    sentryCli("sourcemaps", "inject", outputRoot) &&
    sentryCli("sourcemaps", "upload", "--release", sentryRelease, outputRoot) &&
    sentryCli("releases", "finalize", sentryRelease);

  if (!uploaded) {
    console.warn("warning: Sentry source-map upload failed, so the build goes on without it");
  }
}

await fs.rm(outputRoot, { recursive: true, force: true });

await fs.mkdir(path.join(outputRoot, "renderer"), { recursive: true });

await fs.mkdir(path.join(outputRoot, "icon"), { recursive: true });

const WINDOW_ENTRIES = {
  panel: { source: "src/renderer/index.tsx", document: "index.html" },
  introduction: { source: "src/renderer/introduction/index.tsx", document: "introduction.html" },
  call: { source: "src/renderer/call/index.tsx", document: "call.html" },
  "permission-guide": {
    source: "src/renderer/permission-guide/index.tsx",
    document: "permission-guide.html",
  },
  "permission-coach": {
    source: "src/renderer/permission-coach/index.tsx",
    document: "permission-coach.html",
  },
};

const SIDE_BUNDLE_ENTRIES = {
  "description-editor": "../../packages/panel/src/description-editor/index.ts",
  "file-tree": "../../packages/panel/src/file-tree/index.ts",
  terminal: "../../packages/panel/src/terminal/index.ts",
  diagram: "../../packages/panel/src/diagram/index.ts",
  "diff-view": "../../packages/panel/src/diff-view/index.ts",
  pdf: "../../packages/panel/src/pdf/index.ts",
  "session-recorder": "src/renderer/session-recorder/index.ts",
};

const highlightWorker = await build(HIGHLIGHT_WORKER_BUILD);
const highlightWorkerText = highlightWorker.outputFiles[0]?.text ?? "";

const stallWatchWorker = await build({
  entryPoints: [path.join(appRoot, "src/utility/stall-watch.ts")],
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  define: NODE_BUNDLE_DEFINES,
  write: false,
  logLevel: "warning",
});

const stallWatchWorkerText = stallWatchWorker.outputFiles[0]?.text ?? "";

const rendererBuild = build({
  entryPoints: Object.fromEntries([
    ...Object.entries(WINDOW_ENTRIES).map(([name, { source }]) => [
      name,
      path.join(appRoot, source),
    ]),
    ...Object.entries(SIDE_BUNDLE_ENTRIES).map(([name, source]) => [
      name,
      path.join(appRoot, source),
    ]),
  ]),
  outdir: path.join(outputRoot, "renderer"),
  bundle: true,
  platform: "browser",
  format: "esm",
  splitting: true,
  target: "chrome140",
  jsx: "automatic",
  minify: true,
  conditions: ["production"],
  plugins: [panelRedirects, lucideWholeOnDemand, sideStylesheetsLinked],
  sourcemap: "external",
  logLevel: "info",
  define: {
    ...panelDefines(highlightWorkerText),
    ...signingModeDefine(process.env),
    ...projectKeyDefine(process.env),
  },
});

const SQLITE_PACKAGE = path.join(
  appRoot,
  "../../packages/host/node_modules/@tanstack/browser-db-sqlite-persistence/dist",
);

const SQLITE_FILES = [
  { module: /esm[\\/]opfs-worker\.js$/, from: "assets/opfs-worker.js", to: "opfs-worker.js" },
  { module: /_tanstack-wa-sqlite-wasm-url\.js$/, from: "wa-sqlite.wasm", to: "wa-sqlite.wasm" },
];

const sqliteFilesBeside = {
  name: "sqlite-files-beside",
  setup(build) {
    for (const { module, to } of SQLITE_FILES) {
      build.onLoad({ filter: module }, () => ({
        contents: `export default new URL(${JSON.stringify(to)}, import.meta.url).href;`,
        loader: "js",
      }));
    }
  },
};

const rendererClientWorkerBuild = build({
  entryPoints: {
    "renderer-client-worker": path.join(appRoot, "src/renderer/renderer-client/worker.ts"),
  },
  outdir: path.join(outputRoot, "renderer"),
  bundle: true,
  platform: "browser",
  format: "esm",
  target: "chrome140",
  minify: true,
  conditions: ["production"],
  plugins: [panelRedirects, sqliteFilesBeside],
  sourcemap: "external",
  logLevel: "info",
  define: panelDefines(highlightWorkerText),
});

await Promise.all([
  rendererBuild,
  rendererClientWorkerBuild,
  build({
    entryPoints: [path.join(appRoot, "src/main/index.ts")],
    outfile: path.join(outputRoot, "main.js"),
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node22",
    external: ["electron"],
    minify: true,
    define: {
      ...NODE_BUNDLE_DEFINES,
      PACKAGED_SENTRY_DSN: JSON.stringify(process.env.SENTRY_DSN ?? ""),
      PACKAGED_SENTRY_RELEASE: JSON.stringify(sentryRelease),
      STALL_WATCH_WORKER: JSON.stringify(stallWatchWorkerText),
      PACKAGED_BUILD_COMMIT: JSON.stringify(buildCommit()),
      ...signingModeDefine(process.env),
      ...projectKeyDefine(process.env),
      ...appFlavorDefine(process.env),
    },
    sourcemap: "external",
    logLevel: "info",
  }),
  build({
    entryPoints: [path.join(appRoot, "src/utility/mirror-match.ts")],
    outfile: path.join(outputRoot, "mirror-match.js"),
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node22",
    external: ["electron"],
    define: NODE_BUNDLE_DEFINES,
    sourcemap: "external",
    logLevel: "info",
  }),
  build({
    entryPoints: [path.join(appRoot, "src/utility/kept-collections.ts")],
    outfile: path.join(outputRoot, "kept-collections.js"),
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node22",
    external: ["electron"],
    define: NODE_BUNDLE_DEFINES,
    sourcemap: "external",
    logLevel: "info",
  }),
  build({
    entryPoints: { "task-code": path.join(appRoot, "src/utility/task-code.ts") },
    outdir: outputRoot,
    outExtension: { ".js": ".mjs" },
    chunkNames: "task-code/[name]-[hash]",
    bundle: true,
    platform: "node",
    format: "esm",
    splitting: true,
    target: "node22",
    external: ["electron"],
    define: NODE_BUNDLE_DEFINES,
    sourcemap: "external",
    logLevel: "info",
  }),
  build({
    entryPoints: {
      preload: path.join(appRoot, "src/preload/index.ts"),
      "introduction-preload": path.join(appRoot, "src/preload/introduction.ts"),
    },
    outdir: outputRoot,
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node22",
    external: ["electron"],
    define: NODE_BUNDLE_DEFINES,
    sourcemap: "external",
    logLevel: "info",
  }),
  build({
    entryPoints: [path.join(appRoot, "src/renderer/styles/index.css")],
    outfile: path.join(outputRoot, "renderer/styles.css"),
    bundle: true,
    target: "chrome140",
    plugins: [tailwindPlugin()],
    loader: { ".woff2": "file", ".png": "dataurl" },
    assetNames: "fonts/[name]-[hash]",
    minify: true,
    sourcemap: "external",
    logLevel: "info",
  }),
  build({
    entryPoints: [TERMINAL_STYLESHEET],
    outfile: path.join(outputRoot, "renderer", SIDE_STYLESHEETS.get(TERMINAL_STYLESHEET)),
    bundle: true,
    target: "chrome140",
    minify: true,
    logLevel: "info",
  }),
]);

await Promise.all(
  Object.values(WINDOW_ENTRIES).map(({ document }) =>
    fs.copyFile(
      path.join(appRoot, "src/renderer", document),
      path.join(outputRoot, "renderer", document),
    ),
  ),
);

await Promise.all(
  Object.entries(WINDOW_ENTRIES).map(([name, { document }]) =>
    assertModuleEntry(document, `${name}.js`),
  ),
);

const PAGE_WORKERS = "worker-src blob:";
const panelDocument = await fs.readFile(path.join(appRoot, "src/renderer/index.html"), "utf8");

if (panelDocument.split(PAGE_WORKERS).length !== 2) {
  throw new Error(`index.html must allow workers once, as ${PAGE_WORKERS}`);
}

await fs.writeFile(
  path.join(outputRoot, "renderer", "renderer-client.html"),
  panelDocument.replace(PAGE_WORKERS, "worker-src 'self' blob:"),
);

await Promise.all(
  SQLITE_FILES.map(({ from, to }) =>
    fs.copyFile(path.join(SQLITE_PACKAGE, from), path.join(outputRoot, "renderer", to)),
  ),
);

assertProductionBundles([
  "main.js",
  "kept-collections.js",
  "mirror-match.js",
  "task-code.mjs",
  "task-code",
  "preload.js",
  "introduction-preload.js",
  "renderer",
]);

await Promise.all(
  panelStaticDirectories().map(({ from, to }) =>
    fs.cp(from, path.join(outputRoot, "renderer", to), { recursive: true }),
  ),
);

writeDockIcons({ brandRoot, outputDirectory: path.join(outputRoot, "icon") });

if (uploadsSourceMaps) uploadSourceMaps();
