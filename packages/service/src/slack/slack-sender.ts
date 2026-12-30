import type { Agent } from "@repo/database/models/agent-store";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { slackNameParts } from "@repo/features/slack-emoji";
import { slackEmojiOf } from "../agents/reaction-emoji.js";
import { managerFacePictureUrl } from "./manager-face-picture-app.js";
import type { SlackOwnFace } from "./slack-bot-contract.js";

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

function untonedShortcode(emoji: string): string | undefined {
  const name = slackEmojiOf(emoji)?.name;

  return name === undefined || slackNameParts(name).suffix !== "" ? undefined : `:${name}:`;
}

export function managerSlackFace(
  agent: Pick<Agent, "face">,
  origin: string | undefined,
): SlackOwnFace | undefined {
  const face = agent.face ?? undefined;

  if (face === undefined) return undefined;
  const iconEmoji = face.emoji === undefined ? undefined : untonedShortcode(face.emoji);

  if (iconEmoji !== undefined) return { icon_emoji: iconEmoji };

  return origin === undefined ? undefined : { icon_url: managerFacePictureUrl(origin, face) };
}
