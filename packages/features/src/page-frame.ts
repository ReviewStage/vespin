import { navigationPath } from "./contract/base.js";
import { hostedContract } from "./contract/index.js";

export const PAGE_SCHEME = "app-page";

export const PAGE_SANDBOX_ORIGIN = "https://vespin.page";

export const PAGE_IN_MAC_APP_PATH = "/page-in-mac-app";

const PAGE_HOST = "page";

const AGENT_STEP = "agent";

export type FramedPage =
  | { readonly taskId: string; readonly pageId: string; readonly version: number }
  | { readonly agentId: string; readonly pageId: string; readonly version: number };

export function pageFrameUrl(page: FramedPage): string {
  const owner = "taskId" in page ? page.taskId : `${AGENT_STEP}/${page.agentId}`;

  return `${PAGE_SCHEME}://${PAGE_HOST}/${owner}/${page.pageId}/${page.version}`;
}

export function hostedPageFramePath(page: FramedPage): string {
  const shown = { page: page.pageId, version: String(page.version) };

  return "taskId" in page
    ? navigationPath(hostedContract.taskFiles.pageFrame, { id: page.taskId, ...shown })
    : navigationPath(hostedContract.agentPages.frame, { id: page.agentId, ...shown });
}

function versionOf(spelled: string | undefined): number | undefined {
  const number = Number(spelled);

  return String(number) === spelled && number >= 1 ? number : undefined;
}

export function framedPageOf(url: string): FramedPage | undefined {
  const parsed = URL.parse(url);

  if (parsed === null || parsed.protocol !== `${PAGE_SCHEME}:` || parsed.host !== PAGE_HOST) {
    return undefined;
  }

  if (parsed.search !== "" || parsed.hash !== "") return undefined;
  const steps = parsed.pathname.slice(1).split("/");

  if (steps.some((step) => step === "")) return undefined;

  if (steps[0] === AGENT_STEP) {
    const [, agentId, pageId, spelled, ...rest] = steps;
    const version = versionOf(spelled);

    if (agentId === undefined || pageId === undefined || version === undefined) return undefined;

    return rest.length > 0 ? undefined : { agentId, pageId, version };
  }

  const [taskId, pageId, spelled, ...rest] = steps;
  const version = versionOf(spelled);

  if (taskId === undefined || pageId === undefined || version === undefined) return undefined;

  return rest.length > 0 ? undefined : { taskId, pageId, version };
}
