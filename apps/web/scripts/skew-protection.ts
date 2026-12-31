import type { HtmlTagDescriptor, Plugin } from "vite";
import { DEPLOYMENT_META } from "../src/app/deployment-meta";

const PRELOAD_HELPER = "\0vite/preload-helper.js";

const PRELOAD_START = "let promise = Promise.resolve();";
const PRELOAD_IMPORT = "return baseModule().catch(handlePreloadError);";
const PRELOAD_STYLESHEET_SETTLE = "const handleSettle = (e) => {";

const PIN_SECONDS = 30;

const OWN_DEPLOYMENT_IMPORT = "__vespinImportFromOwnDeployment";

const PIN_DEPLOYMENT = `const ownDeployment = () =>
  document.querySelector('meta[name="${DEPLOYMENT_META.DEPLOYMENT}"]')?.getAttribute("content");
const pinDeployment = () => {
  const deployment = ownDeployment();
  if (deployment) document.cookie = "__vdpl=" + encodeURIComponent(deployment) + "; Path=/assets; Max-Age=${PIN_SECONDS}; Secure; SameSite=Strict";
};
const fromOwnDeployment = (href) => {
  const deployment = ownDeployment();
  return deployment && !href.includes("?dpl=") ? href + "?dpl=" + encodeURIComponent(deployment) : undefined;
};
const restyleFromOwnDeployment = (link) => {
  const href = fromOwnDeployment(link.href);
  if (href) link.href = href;
  return href !== undefined;
};
globalThis.${OWN_DEPLOYMENT_IMPORT} = (error, href) => {
  pinDeployment();
  return import(/* @vite-ignore */ href).catch((again) => {
    const own = fromOwnDeployment(href);
    if (again === error || own === undefined) throw error;
    return import(/* @vite-ignore */ own);
  });
};
pinDeployment();
`;

const DYNAMIC_IMPORT = /\bimport\((["'])(\.\/[^"'`\s]+?\.js)\1\)/g;

interface DeploymentBuild {
  readonly deployment: string | undefined;
  readonly commit: string | undefined;
}

function metaTag(name: string, content: string | undefined): readonly HtmlTagDescriptor[] {
  return content === undefined || content === ""
    ? []
    : [{ tag: "meta", attrs: { name, content }, injectTo: "head-prepend" }];
}

function replacedOnce(code: string, search: string, replacement: string): string {
  if (!code.includes(search)) throw new Error(`Vite's preload helper no longer holds ${search}`);

  return code.replace(search, replacement);
}

function withPinnedPreload(code: string): string {
  const pinned = replacedOnce(
    replacedOnce(code, PRELOAD_START, `pinDeployment();${PRELOAD_START}`),
    PRELOAD_IMPORT,
    `pinDeployment();${PRELOAD_IMPORT}`,
  );

  const restyled = replacedOnce(
    pinned,
    PRELOAD_STYLESHEET_SETTLE,
    `${PRELOAD_STYLESHEET_SETTLE}if (e.type === "error" && restyleFromOwnDeployment(link)) return;`,
  );

  return `${PIN_DEPLOYMENT}${restyled}`;
}

function withOwnDeploymentRetry(code: string): string {
  return code.replace(
    DYNAMIC_IMPORT,
    (call, quote: string, specifier: string) =>
      `${call}.catch((error)=>globalThis.${OWN_DEPLOYMENT_IMPORT}(error,new URL(${quote}${specifier}${quote},import.meta.url).href))`,
  );
}

function workerImportFrom(deployment: string): string {
  return `globalThis.${OWN_DEPLOYMENT_IMPORT}??=(error,href)=>import(/* @vite-ignore */href+${JSON.stringify(`?dpl=${encodeURIComponent(deployment)}`)}).catch(()=>{throw error});`;
}

export function workerSkewProtection(deployment: string | undefined): Plugin {
  return {
    name: "worker-skew-protection",
    apply: "build",
    renderChunk(code, chunk) {
      if (deployment === undefined || deployment === "") return undefined;
      const retried = withOwnDeploymentRetry(code);

      return {
        code: chunk.isEntry ? `${workerImportFrom(deployment)}${retried}` : retried,
        map: null,
      };
    },
  };
}

export function skewProtection({ deployment, commit }: DeploymentBuild): Plugin {
  const pinned = deployment !== undefined && deployment !== "";
  let retriedImports = 0;

  return {
    name: "skew-protection",
    apply: "build",
    transformIndexHtml: () => [
      ...metaTag(DEPLOYMENT_META.DEPLOYMENT, pinned ? deployment : undefined),
      ...metaTag(DEPLOYMENT_META.COMMIT, commit),
    ],
    transform(code, id) {
      if (!pinned || id !== PRELOAD_HELPER) return undefined;

      return { code: withPinnedPreload(code), map: null };
    },
    renderChunk(code) {
      if (!pinned) return undefined;
      const found = code.match(DYNAMIC_IMPORT)?.length ?? 0;

      retriedImports += found;

      return found === 0 ? undefined : { code: withOwnDeploymentRetry(code), map: null };
    },
    generateBundle() {
      if (pinned && retriedImports === 0)
        throw new Error("No dynamic import matched the retry from its own deployment");
    },
  };
}
