import { navigationPath } from "./contract/base.js";
import { hostedContract } from "./contract/index.js";
import type { FramedPage } from "./page-frame.js";

export function hostedPageFramePath(page: FramedPage): string {
  const shown = { page: page.pageId, version: String(page.version) };

  return "taskId" in page
    ? navigationPath(hostedContract.taskFiles.pageFrame, { id: page.taskId, ...shown })
    : navigationPath(hostedContract.agentPages.frame, { id: page.agentId, ...shown });
}
