import type { HtmlTagDescriptor, Plugin } from "vite";
import { DEPLOYMENT_META } from "../src/app/deployment-meta";

const PRELOAD_HELPER = "\0vite/preload-helper.js";

const PRELOAD_START = "let promise = Promise.resolve();";
const PRELOAD_IMPORT = "return baseModule().catch(handlePreloadError);";

const OWN_DEPLOYMENT_IMPORT = "__vespinImportFromOwnDeployment";

const PIN_DEPLOYMENT = `const ownDeployment = () =>
  document.querySelector('meta[name="${DEPLOYMENT_META.DEPLOYMENT}"]')?.getAttribute("content");
const pinDeployment = () => {
  const deployment = ownDeployment();
  if (deployment) document.cookie = "__vdpl=" + encodeURIComponent(deployment) + "; Path=/assets; Secure; SameSite=Strict";
};
globalThis.${OWN_DEPLOYMENT_IMPORT} = (error, href) => {
  const deployment = ownDeployment();
  if (!deployment) throw error;
  pinDeployment();
  return import(/* @vite-ignore */ href + "?dpl=" + encodeURIComponent(deployment));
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

  return `${PIN_DEPLOYMENT}${pinned}`;
}

function withOwnDeploymentRetry(code: string): string {
  return code.replace(
    DYNAMIC_IMPORT,
    (call, quote: string, specifier: string) =>
      `${call}.catch((error)=>globalThis.${OWN_DEPLOYMENT_IMPORT}(error,new URL(${quote}${specifier}${quote},import.meta.url).href))`,
  );
}

export function skewProtection({ deployment, commit }: DeploymentBuild): Plugin {
  const pinned = deployment !== undefined && deployment !== "";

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
      const retried = pinned ? withOwnDeploymentRetry(code) : code;

      return retried === code ? undefined : { code: retried, map: null };
    },
  };
}
