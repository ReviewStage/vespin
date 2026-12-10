import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import type { Agent } from "@repo/database/models/agent-store";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { Effect } from "effect";
import { listMembers } from "../accounts/workspace-members.js";
import { deploymentOrigin } from "../deployment-origin.js";
import { managerFacePictureUrl } from "./manager-face-picture-app.js";

const SLACK_SENDER_NAME_CHARS = 80;

export interface SlackSender {
  readonly name: string;
  readonly iconUrl?: string;
}

function nameKey(name: string): string {
  return name.trim().toLowerCase().split(/\s+/u).join(" ");
}

function namesOf(fullName: string): readonly string[] {
  const full = nameKey(fullName);

  return [full, full.split(" ")[0] ?? full];
}

const PRODUCT_SUFFIX = ` (${PRODUCT_NAME})`;

export function slackShownName(
  title: string,
  memberNames: readonly string[],
  maxChars: number,
): string {
  const taken = new Set(memberNames.flatMap(namesOf));
  const bounded = title.slice(0, maxChars).trimEnd();

  if (!taken.has(nameKey(bounded))) return bounded;

  return `${title.slice(0, maxChars - PRODUCT_SUFFIX.length).trimEnd()}${PRODUCT_SUFFIX}`;
}

export function managerFaceUrl(agent: Agent): string | undefined {
  const origin = deploymentOrigin();
  const face = agent.face ?? undefined;

  if (origin === undefined || face === undefined) return undefined;

  return managerFacePictureUrl(origin, face);
}

export const slackSenderOf = Effect.fn("web/slackSenderOf")(function* (
  agent: Agent,
): Effect.fn.Return<SlackSender | undefined, StoreFailure, DatabaseServices> {
  const title = agent.title?.trim();

  if (agent.kind !== AGENT_KIND.MANAGER || !title) return undefined;
  const members = yield* listMembers(agent.organizationId);
  const memberNames = members.map((member) => member.name);

  const name = slackShownName(title, memberNames, SLACK_SENDER_NAME_CHARS);
  const iconUrl = managerFaceUrl(agent);

  return iconUrl === undefined ? { name } : { name, iconUrl };
});
