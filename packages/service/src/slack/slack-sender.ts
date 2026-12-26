import type { Agent } from "@repo/database/models/agent-store";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { managerFacePictureUrl } from "./manager-face-picture-app.js";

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

export function managerFaceUrl(agent: Agent, origin: string | undefined): string | undefined {
  const face = agent.face ?? undefined;

  if (origin === undefined || face === undefined) return undefined;

  return managerFacePictureUrl(origin, face);
}
