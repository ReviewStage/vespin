import type { Plugin, Rolldown } from "vite";

const NODE_MODULES = "/node_modules/";

const RUNTIME_CHUNK = "runtime";

const PRELOAD_HELPER = "\0vite/preload-helper.js";

const VENDOR_GROUP = {
  REACT: "vendor-react",
  EFFECT: "vendor-effect",
  UI: "vendor-ui",
  DATA: "vendor-data",
  MARKDOWN: "vendor-markdown",
  TEXT: "vendor-text",
} as const;

type VendorGroup = (typeof VENDOR_GROUP)[keyof typeof VENDOR_GROUP];

const BOOT_PACKAGES: ReadonlyMap<string, VendorGroup> = new Map([
  ["react", VENDOR_GROUP.REACT],
  ["react-dom", VENDOR_GROUP.REACT],
  ["scheduler", VENDOR_GROUP.REACT],
  ["effect", VENDOR_GROUP.EFFECT],
  ["@base-ui/react", VENDOR_GROUP.UI],
  ["@base-ui/utils", VENDOR_GROUP.UI],
  ["@floating-ui/core", VENDOR_GROUP.UI],
  ["@floating-ui/dom", VENDOR_GROUP.UI],
  ["@tanstack/virtual-core", VENDOR_GROUP.UI],
  ["react-kawaii", VENDOR_GROUP.UI],
  ["tailwind-merge", VENDOR_GROUP.UI],
  ["@better-fetch/fetch", VENDOR_GROUP.DATA],
  ["@noble/hashes", VENDOR_GROUP.DATA],
  ["@orpc/client", VENDOR_GROUP.DATA],
  ["@orpc/openapi", VENDOR_GROUP.DATA],
  ["@orpc/server", VENDOR_GROUP.DATA],
  ["@orpc/shared", VENDOR_GROUP.DATA],
  ["@standard-server/peer", VENDOR_GROUP.DATA],
  ["@tanstack/db", VENDOR_GROUP.DATA],
  ["@tanstack/db-ivm", VENDOR_GROUP.DATA],
  ["@tanstack/query-core", VENDOR_GROUP.DATA],
  ["@tanstack/react-query", VENDOR_GROUP.DATA],
  ["@tanstack/router-core", VENDOR_GROUP.DATA],
  ["mdast-util-from-markdown", VENDOR_GROUP.MARKDOWN],
  ["mdast-util-to-markdown", VENDOR_GROUP.MARKDOWN],
  ["micromark", VENDOR_GROUP.MARKDOWN],
  ["micromark-core-commonmark", VENDOR_GROUP.MARKDOWN],
  ["micromark-extension-gfm-autolink-literal", VENDOR_GROUP.MARKDOWN],
  ["micromark-extension-gfm-table", VENDOR_GROUP.MARKDOWN],
  ["diff", VENDOR_GROUP.TEXT],
  ["ignore", VENDOR_GROUP.TEXT],
]);

function packageOf(id: string): string | undefined {
  const at = id.lastIndexOf(NODE_MODULES);

  if (at === -1) return undefined;
  const [first = "", second = ""] = id.slice(at + NODE_MODULES.length).split("/");

  return first.startsWith("@") ? `${first}/${second}` : first;
}

function vendorGroup(name: VendorGroup): Rolldown.CodeSplittingGroup {
  return { name, test: (id) => BOOT_PACKAGES.get(packageOf(id) ?? "") === name };
}

const CHUNK_GROUPS: readonly Rolldown.CodeSplittingGroup[] = [
  { name: RUNTIME_CHUNK, test: (id) => id === PRELOAD_HELPER },
  ...[...new Set(BOOT_PACKAGES.values())].map(vendorGroup),
];

export function vendorChunks(): Plugin {
  return {
    name: "vendor-chunks",
    apply: "build",
    config: (_config, { isSsrBuild }) =>
      isSsrBuild === true
        ? undefined
        : {
            build: {
              rolldownOptions: { output: { codeSplitting: { groups: [...CHUNK_GROUPS] } } },
            },
          },
  };
}
