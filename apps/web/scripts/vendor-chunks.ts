import type { Plugin } from "vite";

const NODE_MODULES = "/node_modules/";

const RUNTIME_CHUNK = "runtime";

const RUNTIME_MODULES: ReadonlySet<string> = new Set([
  "\0vite/preload-helper.js",
  "\0commonjsHelpers.js",
]);

const BOOT_PACKAGES: ReadonlySet<string> = new Set([
  "@base-ui/react",
  "@base-ui/utils",
  "@better-fetch/fetch",
  "@floating-ui/core",
  "@floating-ui/dom",
  "@noble/hashes",
  "@orpc/client",
  "@orpc/openapi",
  "@orpc/server",
  "@orpc/shared",
  "@standard-server/peer",
  "@tanstack/db",
  "@tanstack/db-ivm",
  "@tanstack/query-core",
  "@tanstack/react-query",
  "@tanstack/router-core",
  "@tanstack/virtual-core",
  "diff",
  "effect",
  "hast-util-sanitize",
  "ignore",
  "mdast-util-from-markdown",
  "mdast-util-to-hast",
  "mdast-util-to-markdown",
  "micromark",
  "micromark-core-commonmark",
  "micromark-extension-gfm-autolink-literal",
  "micromark-extension-gfm-table",
  "property-information",
  "react",
  "react-dom",
  "react-kawaii",
  "scheduler",
  "streamdown",
  "tailwind-merge",
  "unified",
  "vfile",
]);

function packageOf(id: string): string | undefined {
  const at = id.lastIndexOf(NODE_MODULES);

  if (at === -1) return undefined;
  const [first = "", second = ""] = id.slice(at + NODE_MODULES.length).split("/");

  return first.startsWith("@") ? `${first}/${second}` : first;
}

function chunkOf(id: string): string | undefined {
  if (RUNTIME_MODULES.has(id)) return RUNTIME_CHUNK;
  const name = packageOf(id);

  return name === undefined || !BOOT_PACKAGES.has(name)
    ? undefined
    : `vendor-${name.replace("@", "").replace("/", "-")}`;
}

export function vendorChunks(): Plugin {
  return {
    name: "vendor-chunks",
    apply: "build",
    config: (_config, { isSsrBuild }) =>
      isSsrBuild === true
        ? undefined
        : { build: { rollupOptions: { output: { manualChunks: chunkOf } } } },
  };
}
