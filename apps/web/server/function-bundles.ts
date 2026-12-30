import { existsSync } from "node:fs";
import { readdir, readFile, realpath } from "node:fs/promises";
import { builtinModules, createRequire } from "node:module";
import { basename, dirname, extname, join, posix, relative, sep } from "node:path";
import type { BuildOptions, Loader, Metafile, Plugin } from "esbuild";
import { ORPC_ROUTE_KEY } from "./function-dispatch.js";
import type { FunctionDefinition } from "./function-durations.js";
import {
  FUNCTION_BUNDLE_DIRECTORY,
  ORPC_ROUTE_MODULE,
  routeSourcePath,
  webFunctions,
} from "./function-layout.js";

const FUNCTION_BUNDLE_TARGET = "node24";

const CHUNK_NAMES = posix.join("chunks", "[name]-[hash]");

const BUNDLE_EXTENSION = { ".js": ".mjs" } as const;

const REQUIRE_BANNER =
  'import { createRequire as __bannerCreateRequire } from "node:module"; const require = __bannerCreateRequire(import.meta.url);';

const INLINE_EXCEPTION = {
  PG_NATIVE: "pg-native",
  BUFFERUTIL: "bufferutil",
  UTF8_VALIDATE: "utf-8-validate",
} as const;

interface NativeBinary {
  readonly file: string;
  readonly specifier: RegExp;
  readonly unshipped: string;
  readonly fromPackage?: string;
}

const NATIVE_BINARIES: readonly NativeBinary[] = [
  {
    file: "./sentry_cpu_profiler-linux-x64-glibc-137.node",
    specifier: /\/sentry_cpu_profiler[^/]*\.node$/,
    unshipped: "",
  },
  {
    file: "./sail-sdk.linux-x64-gnu.node",
    specifier: /(\/sail-sdk\.[^/]*\.(node|cjs)|^@sailresearch\/sdk-[^/]+(\/package\.json)?)$/,
    unshipped: 'throw new Error("only the linux-x64-gnu Sail binary ships beside the bundle");',
    fromPackage: "@sailresearch/sdk-linux-x64-gnu",
  },
];

const SHARP = "sharp";

const SHARP_DEPENDENCIES = [
  "detect-libc",
  "semver",
  "@img/colour",
  "@img/sharp-linux-x64",
  "@img/sharp-libvips-linux-x64",
] as const;

const NATIVE_STUB_NAMESPACE = "native-binary-stub";

const LOCAL_ONLY_MODULES = [join("server", "local-sign-in.ts")] as const;

export const FUNCTION_METAFILE = join(FUNCTION_BUNDLE_DIRECTORY, "metafile.json");

const DISPATCHER_NAMESPACE = "function-dispatcher";
const DISPATCH_MODULE = join("server", "function-dispatch.ts");

export interface BundledFile {
  readonly name: string;
  readonly contents: Uint8Array;
}

export interface BundledFunction {
  readonly handler: string;
  readonly contents: Uint8Array;
  readonly files: readonly BundledFile[];
}

export interface FunctionBundlePlan {
  readonly functions: readonly FunctionDefinition[];
  readonly externalPackages: ReadonlySet<string>;
  readonly options: BuildOptions & {
    readonly metafile: true;
    readonly entryPoints: { in: string; out: string }[];
  };
}

function packageNameOf(specifier: string): string {
  return specifier.startsWith("@")
    ? specifier.split("/").slice(0, 2).join("/")
    : (specifier.split("/")[0] ?? specifier);
}

function routeImport(web: string, route: string, index: number): string {
  if (route === ORPC_ROUTE_KEY) {
    return `import { orpcRoute as route${index} } from ${JSON.stringify(join(web, ORPC_ROUTE_MODULE))};`;
  }

  return `import route${index} from ${JSON.stringify(join(web, routeSourcePath(route)))};`;
}

function dispatcherSource(web: string, definition: FunctionDefinition): string {
  const imports = definition.routes.map((route, index) => routeImport(web, route, index));

  const entries = definition.routes.map(
    (route, index) => `[${JSON.stringify(route)}, route${index}]`,
  );

  return [
    `import { dispatchRoutes } from ${JSON.stringify(join(web, DISPATCH_MODULE))};`,
    ...imports,
    `export default dispatchRoutes(new Map([${entries.join(", ")}]));`,
    "",
  ].join("\n");
}

function dispatcherPlugin(web: string, functions: readonly FunctionDefinition[]): Plugin {
  const sources = new Map(
    functions.flatMap((definition) =>
      definition.dispatches ? [[definition.file, dispatcherSource(web, definition)] as const] : [],
    ),
  );

  const filter = new RegExp(`^${DISPATCHER_NAMESPACE}:`);

  return {
    name: DISPATCHER_NAMESPACE,
    setup(build) {
      build.onResolve({ filter }, (args) => ({
        path: args.path.slice(`${DISPATCHER_NAMESPACE}:`.length),
        namespace: DISPATCHER_NAMESPACE,
      }));
      build.onLoad({ filter: /.*/, namespace: DISPATCHER_NAMESPACE }, (args) => {
        const contents = sources.get(args.path);

        if (contents === undefined) throw new Error(`no dispatcher for the function ${args.path}`);

        return { contents, loader: "ts", resolveDir: web };
      });
    },
  };
}

function nativeBinaryPlugin(): Plugin {
  return {
    name: NATIVE_STUB_NAMESPACE,
    setup(build) {
      for (const binary of NATIVE_BINARIES) {
        build.onResolve({ filter: binary.specifier }, (args) =>
          args.path === binary.file
            ? { path: args.path, external: true }
            : { path: args.path, namespace: NATIVE_STUB_NAMESPACE, pluginData: binary.unshipped },
        );
      }

      build.onLoad({ filter: /.*/, namespace: NATIVE_STUB_NAMESPACE }, (args) => ({
        contents: String(args.pluginData),
        loader: "js",
      }));
    },
  };
}

const COMMON_JS_IMPORT_PLUGIN = "common-js-dynamic-import";
const SCRIPT_MODULE = /\.[cm]?[jt]sx?$/;
const DYNAMIC_IMPORT = /\bimport\(\s*(["'])([^"'`]+)\1\s*\)/g;
const ESM_SYNTAX = /^\s*(import\s*[^\s(]|export\s)/m;
const COMMON_JS_SYNTAX = /\bmodule\.exports\b|\bexports\.\w+\s*=|\b__toCommonJS\b/;
const COMMON_JS_FORMAT = "cjs";

const SCRIPT_LOADER: ReadonlyMap<string, Loader> = new Map([
  [".jsx", "jsx"],
  [".ts", "ts"],
  [".cts", "ts"],
  [".mts", "ts"],
  [".tsx", "tsx"],
]);

function scriptLoader(path: string): Loader {
  return SCRIPT_LOADER.get(extname(path)) ?? "js";
}

async function isCommonJs(path: string): Promise<boolean> {
  const extension = extname(path);

  if (extension === ".cjs" || extension === ".cts") return true;

  if (!(extension === ".js" || extension === ".jsx")) return false;

  const source = await readFile(path, "utf8");

  return !ESM_SYNTAX.test(source) && COMMON_JS_SYNTAX.test(source);
}

function commonJsRequire(quote: string, specifier: string): string {
  const literal = `${quote}${specifier}${quote}`;

  return `Promise.resolve().then(() => { const commonJs = require(${literal}); return { ...commonJs, default: commonJs }; })`;
}

function commonJsDynamicImportPlugin(): Plugin {
  return {
    name: COMMON_JS_IMPORT_PLUGIN,
    setup(build) {
      build.onLoad({ filter: SCRIPT_MODULE, namespace: "file" }, async ({ path }) => {
        const source = await readFile(path, "utf8");

        if (!source.includes("import(")) return undefined;
        const resolveDir = dirname(path);
        const commonJs = new Map<string, boolean>();

        for (const [, , specifier] of source.matchAll(DYNAMIC_IMPORT)) {
          if (specifier === undefined || commonJs.has(specifier)) continue;

          const resolved = await build.resolve(specifier, { kind: "dynamic-import", resolveDir });

          const resolvedToFile =
            resolved.errors.length === 0 && !resolved.external && resolved.namespace === "file";

          commonJs.set(specifier, resolvedToFile && (await isCommonJs(resolved.path)));
        }

        if (![...commonJs.values()].includes(true)) return undefined;

        return {
          contents: source.replace(DYNAMIC_IMPORT, (call, quote: string, specifier: string) =>
            commonJs.get(specifier) === true ? commonJsRequire(quote, specifier) : call,
          ),
          loader: scriptLoader(path),
          resolveDir,
        };
      });
    },
  };
}

const ZOD_ENTRY_MODULES = [
  "/node_modules/zod/index.js",
  "/node_modules/zod/v4/index.js",
  "/node_modules/zod/v4/classic/index.js",
];

const ZOD_ENTRY_SPECIFIER = /^(zod(\/v4)?|\.\/classic\/index\.js)$/;
const ZOD_ENTRY_PLUGIN = "zod-entry-side-effects";

function zodEntryPlugin(): Plugin {
  return {
    name: ZOD_ENTRY_PLUGIN,
    setup(build) {
      build.onResolve({ filter: ZOD_ENTRY_SPECIFIER }, async (args) => {
        if (args.pluginData === ZOD_ENTRY_PLUGIN) return undefined;

        const resolved = await build.resolve(args.path, {
          kind: args.kind,
          importer: args.importer,
          resolveDir: args.resolveDir,
          pluginData: ZOD_ENTRY_PLUGIN,
        });

        const entry = ZOD_ENTRY_MODULES.some((suffix) => resolved.path.endsWith(suffix));

        return entry && resolved.errors.length === 0
          ? { ...resolved, sideEffects: true }
          : undefined;
      });
    },
  };
}

export async function functionBundlePlan(web: string): Promise<FunctionBundlePlan> {
  const functions = await webFunctions(web);

  const entryPoints = functions.map((definition) => ({
    in: definition.dispatches
      ? `${DISPATCHER_NAMESPACE}:${definition.file}`
      : join(web, routeSourcePath(definition.file)),
    out: definition.file,
  }));

  const exceptions = Object.values(INLINE_EXCEPTION);

  const builtins = [...builtinModules, ...builtinModules.map((name) => `node:${name}`)];

  return {
    functions,
    externalPackages: new Set([
      ...exceptions,
      ...NATIVE_BINARIES.map((binary) => binary.file),
      SHARP,
      ...builtins,
    ]),
    options: {
      absWorkingDir: web,
      entryPoints,
      outdir: join(web, FUNCTION_BUNDLE_DIRECTORY),
      bundle: true,
      splitting: true,
      chunkNames: CHUNK_NAMES,
      outExtension: BUNDLE_EXTENSION,
      platform: "node",
      format: "esm",
      target: FUNCTION_BUNDLE_TARGET,
      sourcemap: false,
      metafile: true,
      logLevel: "warning",
      plugins: [
        dispatcherPlugin(web, functions),
        zodEntryPlugin(),
        nativeBinaryPlugin(),
        commonJsDynamicImportPlugin(),
      ],
      loader: { ".sh": "text", ".wasm": "binary" },
      external: [...exceptions, ...builtins, SHARP],
      banner: { js: REQUIRE_BANNER },
      define: { "process.env.NODE_ENV": JSON.stringify("production") },
    },
  };
}

function bundleKey(web: string, outputPath: string): string {
  const fromWeb = relative(join(web, FUNCTION_BUNDLE_DIRECTORY), join(web, outputPath));

  return fromWeb.split(sep).join(posix.sep);
}

function outputsReachedFrom(metafile: Metafile, entry: string): readonly string[] {
  const reached = new Set<string>();
  const pending = [entry];

  for (let output = pending.pop(); output !== undefined; output = pending.pop()) {
    if (reached.has(output)) continue;
    const imports = metafile.outputs[output]?.imports;

    if (imports === undefined) throw new Error(`esbuild wrote no output ${output}`);
    reached.add(output);
    pending.push(...imports.filter((imported) => !imported.external).map(({ path }) => path));
  }

  return [...reached];
}

function outputName(outdir: string, output: string): string {
  return relative(outdir, output).split(sep).join(posix.sep);
}

export interface FunctionBuild {
  readonly metafile: Metafile;
  readonly web: string;
  readonly outdir: string;
}

export async function bundledFunction(
  { metafile, web, outdir }: FunctionBuild,
  bundle: string,
  beside: (output: string) => readonly BundledFile[],
): Promise<BundledFunction> {
  const outputs = outputsReachedFrom(metafile, relative(web, bundle)).map((output) =>
    join(web, output),
  );

  const chunks = await Promise.all(
    outputs
      .filter((output) => output !== bundle)
      .map(async (output) => ({
        name: outputName(outdir, output),
        contents: await readFile(output),
      })),
  );

  const besideFiles = new Map(
    outputs.flatMap((output) =>
      beside(output).map((file) => {
        const name = posix.join(posix.dirname(outputName(outdir, output)), file.name);

        return [name, { name, contents: file.contents }] as const;
      }),
    ),
  );

  return {
    handler: outputName(outdir, bundle),
    contents: await readFile(bundle),
    files: [...chunks, ...besideFiles.values()],
  };
}

const ESBUILD_RUNTIME = "<runtime>";

export function undeclaredImports(
  metafile: Metafile,
  web: string,
  declared: ReadonlySet<string>,
): string[] {
  const undeclared = new Set<string>();

  for (const input of Object.values(metafile.inputs)) {
    for (const imported of input.imports) {
      if (!imported.external || imported.path === ESBUILD_RUNTIME) continue;

      if (relative(web, imported.path) in metafile.inputs) continue;

      if (declared.has(imported.path) || declared.has(packageNameOf(imported.path))) continue;
      undeclared.add(imported.path);
    }
  }

  return [...undeclared].sort();
}

function installedManifest(from: string, fromPackage: string): string | undefined {
  try {
    return createRequire(from).resolve(`${fromPackage}/package.json`);
  } catch {
    return undefined;
  }
}

function binarySource(web: string, importer: string, binary: NativeBinary): string | undefined {
  const beside = join(web, dirname(importer));

  if (binary.fromPackage === undefined) return join(beside, binary.file);
  const manifest = installedManifest(join(beside, basename(importer)), binary.fromPackage);

  return manifest === undefined ? undefined : join(dirname(manifest), binary.file);
}

export async function nativeBinaryFiles(
  metafile: Metafile,
  web: string,
): Promise<
  ReadonlyMap<string, readonly { readonly name: string; readonly contents: Uint8Array }[]>
> {
  const shipped = new Map<string, { readonly name: string; readonly contents: Uint8Array }[]>();

  for (const binary of NATIVE_BINARIES) {
    const importer = Object.entries(metafile.inputs).find(([, input]) =>
      input.imports.some((imported) => imported.external && imported.path === binary.file),
    );

    const source = importer === undefined ? undefined : binarySource(web, importer[0], binary);

    if (source === undefined) continue;
    const file = { name: basename(binary.file), contents: await readFile(source) };

    for (const [output, built] of Object.entries(metafile.outputs)) {
      if (!built.imports.some((imported) => imported.path === binary.file)) continue;
      const bundle = join(web, output);
      shipped.set(bundle, [...(shipped.get(bundle) ?? []), file]);
    }
  }

  return shipped;
}

async function installedFiles(from: string, name: string): Promise<readonly BundledFile[]> {
  const found = createRequire(from)
    .resolve.paths(name)
    ?.map((modules) => join(modules, name))
    .find((directory) => existsSync(join(directory, "package.json")));

  if (found === undefined) return [];
  const directory = await realpath(found);
  const listing = await readdir(directory, { recursive: true, withFileTypes: true });

  return Promise.all(
    listing
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name))
      .filter((file) => !relative(directory, file).split(sep).includes("node_modules"))
      .map(async (file) => ({
        name: posix.join(
          "node_modules",
          name,
          relative(directory, file).split(sep).join(posix.sep),
        ),
        contents: await readFile(file),
      })),
  );
}

export async function sharpPackageFiles(
  metafile: Metafile,
  web: string,
): Promise<(output: string) => readonly BundledFile[]> {
  const importers = new Set(
    Object.entries(metafile.outputs)
      .filter(([, built]) => built.imports.some((imported) => imported.path === SHARP))
      .map(([output]) => join(web, output)),
  );

  const importer = Object.entries(metafile.inputs).find(([, input]) =>
    input.imports.some((imported) => imported.external && imported.path === SHARP),
  );

  if (importer === undefined) return () => [];
  const from = join(web, importer[0]);
  const sharp = createRequire(from).resolve(SHARP);

  const packages = await Promise.all([
    installedFiles(from, SHARP),
    ...SHARP_DEPENDENCIES.map((name) => installedFiles(sharp, name)),
  ]);

  const files = packages.flat();

  return (output) => (importers.has(output) ? files : []);
}

export function bundlesReaching(
  metafile: Metafile,
  web: string,
  module: string,
): ReadonlySet<string> {
  const input = relative(web, module);

  return new Set(
    Object.entries(metafile.outputs)
      .filter(([, output]) => input in output.inputs)
      .map(([path]) => path),
  );
}

export function localOnlyReach(metafile: Metafile, web: string): readonly string[] {
  return LOCAL_ONLY_MODULES.flatMap((module) =>
    [...bundlesReaching(metafile, web, join(web, module))].map(
      (bundle) => `${bundleKey(web, bundle)} reaches ${module}`,
    ),
  );
}

export function commonJsDynamicImportChunks(metafile: Metafile, web: string): readonly string[] {
  return Object.entries(metafile.outputs).flatMap(([path, { entryPoint }]) =>
    entryPoint !== undefined && metafile.inputs[entryPoint]?.format === COMMON_JS_FORMAT
      ? [`${bundleKey(web, path)} holds ${entryPoint} behind import()`]
      : [],
  );
}
