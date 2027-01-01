import { PRODUCT_NAME } from "@repo/features/product-name";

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
