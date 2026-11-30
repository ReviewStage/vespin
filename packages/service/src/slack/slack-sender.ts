/**
 * slack-sender.ts -- who a Manager's Slack message shows as written by: its own name and face, in the bot's place.
 *
 * A message a Manager sends (`send_slack_message`) shows the Manager's name
 * and a picture of its face (`manager-face-picture-app.ts`) where the bot's
 * would stand, through `chat:write.customize`; Slack still marks it as the
 * app's. Any other agent's message, and every notice the service posts
 * itself, shows as the bot, as does a Manager with no name yet. Note that
 * Slack asks that a custom name never pass for a person's, so a Manager named
 * as a member of its workspace is, their full name or their first, is shown
 * with the product's name beside it. Its picture is left out on a machine
 * that is neither configured nor deployed, which has no address Slack could
 * fetch it from.
 */

import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import type { Agent } from "@repo/database/models/agent-store";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { Effect } from "effect";
import { listMembers } from "../accounts/workspace-members.js";
import { deploymentOrigin } from "../deployment-origin.js";
import { managerFacePictureUrl } from "./manager-face-picture-app.js";
import type { SlackSender } from "./slack-bot.js";

/** The longest name Slack shows for a message's sender. */
const SLACK_NAME_CHARS = 80;

/** A name as it is compared: its words, lowercased, single-spaced. */
function nameKey(name: string): string {
  return name.trim().toLowerCase().split(/\s+/u).join(" ");
}

/** The names a member passes by: their full name and their first. */
function namesOf(fullName: string): readonly string[] {
  const full = nameKey(fullName);

  return [full, full.split(" ")[0] ?? full];
}

/** The product's name as it follows a Manager's that is a member's. */
const PRODUCT_SUFFIX = ` (${PRODUCT_NAME})`;

/** A lone high surrogate at a text's end: half a character a cut left behind. */
const SPLIT_CHARACTER = /[\uD800-\uDBFF]$/u;

/** A text cut to at most `units` UTF-16 units, never through a character, whose lone half Slack would show as a replacement mark. */
function cutTo(text: string, units: number): string {
  const cut = text.slice(0, units);

  return SPLIT_CHARACTER.test(cut) ? cut.slice(0, -1) : cut;
}

/**
 * The name a Manager is shown by: its own within Slack's bound, or, where
 * that is a member's, its own cut to leave room for the product's beside it,
 * so the bound never cuts the product's name away.
 */
function shownName(title: string, memberNames: readonly string[]): string {
  const taken = new Set(memberNames.flatMap(namesOf));
  const bounded = cutTo(title, SLACK_NAME_CHARS);

  if (!taken.has(nameKey(bounded))) return bounded;

  return `${cutTo(title, SLACK_NAME_CHARS - PRODUCT_SUFFIX.length).trimEnd()}${PRODUCT_SUFFIX}`;
}

/** Who the agent's message shows as written by: a named Manager's name and face, or none, which is the bot. */
export const slackSenderOf = Effect.fn("web/slackSenderOf")(function* (
  agent: Agent,
): Effect.fn.Return<SlackSender | undefined, StoreFailure, DatabaseServices> {
  const title = agent.title?.trim();

  if (agent.kind !== AGENT_KIND.MANAGER || !title) return undefined;
  const members = yield* listMembers(agent.organizationId);
  const memberNames = members.map((member) => member.name);

  const name = shownName(title, memberNames);
  const origin = deploymentOrigin();
  const face = agent.face ?? undefined;

  if (origin === undefined || face === undefined) return { name };

  return { name, iconUrl: managerFacePictureUrl(origin, face) };
});
