const HALF_KEPT_AS = "�";

const LONE_SURROGATE = /[\uD800-\uDFFF]/gu;

const HIGH_SURROGATE = { FIRST: 0xd800, LAST: 0xdbff } as const;

export function wellFormedText(text: string): string {
  return text.replace(LONE_SURROGATE, HALF_KEPT_AS);
}

export function wellFormedSoFar(text: string): string {
  const last = text.charCodeAt(text.length - 1);
  const opened = last >= HIGH_SURROGATE.FIRST && last <= HIGH_SURROGATE.LAST;

  return wellFormedText(opened ? text.slice(0, -1) : text);
}
