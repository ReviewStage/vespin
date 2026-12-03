import type { Plugin } from "vite";

const DEPLOYMENT_QUERY = "dpl";

const PRELOAD_HELPER = "\0vite/preload-helper.js";
const HELPER_STYLESHEET_TEST = 'dep.endsWith(".css")';

const PATH_STYLESHEET_TEST = 'new URL(dep).pathname.endsWith(".css")';

const QUOTED = /(["'`])(\.\/[^"'`\s]+?\.js)\1/g;

function baseName(fileName: string): string {
  return fileName.slice(fileName.lastIndexOf("/") + 1);
}

function withDeploymentImports(code: string, chunks: ReadonlySet<string>, query: string): string {
  return code.replace(QUOTED, (whole, quote: string, specifier: string) =>
    chunks.has(specifier.slice(2)) ? `${quote}${specifier}${query}${quote}` : whole,
  );
}

export function skewProtection(id: string | undefined): Plugin {
  const query =
    id === undefined || id === "" ? "" : `?${DEPLOYMENT_QUERY}=${encodeURIComponent(id)}`;

  return {
    name: "skew-protection",
    apply: "build",
    config() {
      if (query === "") return undefined;

      return {
        experimental: {
          renderBuiltUrl: (fileName, { type }) =>
            type === "asset" ? `/${fileName}${query}` : undefined,
        },
      };
    },
    transform(code, id) {
      if (query === "" || id !== PRELOAD_HELPER) return undefined;

      if (!code.includes(HELPER_STYLESHEET_TEST))
        throw new Error(`Vite's preload helper no longer tests ${HELPER_STYLESHEET_TEST}`);

      return { code: code.replaceAll(HELPER_STYLESHEET_TEST, PATH_STYLESHEET_TEST), map: null };
    },
    generateBundle: {
      order: "post",
      handler(_options, bundle) {
        if (query === "") return;

        for (const output of Object.values(bundle)) {
          if (output.type !== "chunk") continue;
          const chunks = new Set([...output.imports, ...output.dynamicImports].map(baseName));

          if (chunks.size > 0) output.code = withDeploymentImports(output.code, chunks, query);
        }
      },
    },
  };
}
