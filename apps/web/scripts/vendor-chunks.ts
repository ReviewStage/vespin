import type { Plugin, Rollup } from "vite";

const NODE_MODULES = "/node_modules/";

const RUNTIME_CHUNK = "runtime";

const CIRCULAR_CHUNK = "CIRCULAR_CHUNK";

const RUNTIME_MODULES: ReadonlySet<string> = new Set([
  "\0vite/preload-helper.js",
  "\0commonjsHelpers.js",
]);

const VENDOR_GROUP = {
  REACT: "vendor-react",
  EFFECT: "vendor-effect",
  UI: "vendor-ui",
  DATA: "vendor-data",
  MARKDOWN: "vendor-markdown",
  TEXT: "vendor-text",
  SHARED: "vendor-shared",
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
  ["hast-util-sanitize", VENDOR_GROUP.MARKDOWN],
  ["mdast-util-from-markdown", VENDOR_GROUP.MARKDOWN],
  ["mdast-util-to-hast", VENDOR_GROUP.MARKDOWN],
  ["mdast-util-to-markdown", VENDOR_GROUP.MARKDOWN],
  ["micromark", VENDOR_GROUP.MARKDOWN],
  ["micromark-core-commonmark", VENDOR_GROUP.MARKDOWN],
  ["micromark-extension-gfm-autolink-literal", VENDOR_GROUP.MARKDOWN],
  ["micromark-extension-gfm-table", VENDOR_GROUP.MARKDOWN],
  ["property-information", VENDOR_GROUP.MARKDOWN],
  ["streamdown", VENDOR_GROUP.MARKDOWN],
  ["unified", VENDOR_GROUP.MARKDOWN],
  ["vfile", VENDOR_GROUP.MARKDOWN],
  ["diff", VENDOR_GROUP.TEXT],
  ["ignore", VENDOR_GROUP.TEXT],
]);

function packageOf(id: string): string | undefined {
  const at = id.lastIndexOf(NODE_MODULES);

  if (at === -1) return undefined;
  const [first = "", second = ""] = id.slice(at + NODE_MODULES.length).split("/");

  return first.startsWith("@") ? `${first}/${second}` : first;
}

function listedGroups(id: string): Set<VendorGroup> {
  const listed = BOOT_PACKAGES.get(packageOf(id) ?? "");

  return new Set(listed === undefined ? [] : [listed]);
}

function spreadGroups(
  meta: Rollup.ManualChunkMeta,
  groups: ReadonlyMap<string, Set<VendorGroup>>,
): boolean {
  let grew = false;

  for (const [id, own] of groups) {
    if (BOOT_PACKAGES.has(packageOf(id) ?? "")) continue;

    for (const importer of meta.getModuleInfo(id)?.importers ?? []) {
      for (const group of groups.get(importer) ?? []) {
        grew ||= !own.has(group);
        own.add(group);
      }
    }
  }

  return grew;
}

function bootGroupsOf(meta: Rollup.ManualChunkMeta): ReadonlyMap<string, ReadonlySet<VendorGroup>> {
  const groups = new Map(
    [...meta.getModuleIds()].flatMap((id) =>
      packageOf(id) === undefined ? [] : [[id, listedGroups(id)] as const],
    ),
  );

  while (spreadGroups(meta, groups));

  return groups;
}

function vendorChunkOf(): Rollup.GetManualChunk {
  let groupsOf: ReadonlyMap<string, ReadonlySet<VendorGroup>> | undefined;

  return (id, meta) => {
    if (RUNTIME_MODULES.has(id)) return RUNTIME_CHUNK;

    groupsOf ??= bootGroupsOf(meta);

    const groups = [...(groupsOf.get(id) ?? [])];

    if (groups.length === 0) return undefined;

    return groups.length === 1 ? groups[0] : VENDOR_GROUP.SHARED;
  };
}

function failOnCircularChunk(warning: Rollup.RollupLog, warn: Rollup.LoggingFunction): void {
  if (warning.code === CIRCULAR_CHUNK) throw new Error(warning.message);
  warn(warning);
}

export function vendorChunks(): Plugin {
  return {
    name: "vendor-chunks",
    apply: "build",
    config: (_config, { isSsrBuild }) =>
      isSsrBuild === true
        ? undefined
        : {
            build: {
              rollupOptions: {
                onwarn: failOnCircularChunk,
                output: { manualChunks: vendorChunkOf() },
              },
            },
          },
  };
}
