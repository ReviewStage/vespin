import { isUuid } from "@repo/wire";
import { decodedStep } from "./link-grammar.js";
import { isLinkHome } from "./link-home.js";
import { parsedUrl } from "./parsed-url.js";

export type { ReplyButtonAction } from "@repo/wire/agents";

const BUTTON_STEP = { AGENT: "agent", BUTTON: "button" } as const;

export interface ReplyButtonLink {
  readonly workspace: string;
  readonly agentId: string;
  readonly buttonId: string;
}

export function readReplyButtonLink(target: string): ReplyButtonLink | undefined {
  const url = parsedUrl(target);

  if (url === undefined || !isLinkHome(url)) return undefined;
  const steps = url.pathname.replace(/\/$/u, "").split("/").slice(1).map(decodedStep);
  const [workspace, agentStep, agentId, buttonStep, buttonId, ...rest] = steps;

  if (workspace === undefined || workspace === "" || rest.length > 0) return undefined;

  if (agentStep !== BUTTON_STEP.AGENT || buttonStep !== BUTTON_STEP.BUTTON) return undefined;

  if (agentId === undefined || !isUuid(agentId)) return undefined;

  if (buttonId === undefined || !isUuid(buttonId)) return undefined;

  return { workspace, agentId, buttonId };
}

export const SUGGESTION_LEAD = "Suggested by";

const LEAD_END = ":\n\n";

export function suggestionWords(text: string): string {
  const end = text.indexOf(LEAD_END);

  return text.startsWith(`${SUGGESTION_LEAD} `) && end >= 0
    ? text.slice(end + LEAD_END.length)
    : text;
}
