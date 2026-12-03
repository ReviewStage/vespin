export const ALERT_KIND = {
  NOTE: "note",
  TIP: "tip",
  IMPORTANT: "important",
  WARNING: "warning",
  CAUTION: "caution",
} as const;

export type AlertKind = (typeof ALERT_KIND)[keyof typeof ALERT_KIND];

export const ALERT_MARKER = /^\s*\[!(note|tip|important|warning|caution)\][^\S\n]*(?:\n|$)/iu;

export const ALERT_TITLE = {
  [ALERT_KIND.NOTE]: "Note",
  [ALERT_KIND.TIP]: "Tip",
  [ALERT_KIND.IMPORTANT]: "Important",
  [ALERT_KIND.WARNING]: "Warning",
  [ALERT_KIND.CAUTION]: "Caution",
} as const satisfies Record<AlertKind, string>;

export function isAlertKind(word: string): word is AlertKind {
  return Object.values(ALERT_KIND).some((kind) => kind === word);
}

export function alertMarkerOf(
  words: string,
): { readonly kind: AlertKind; readonly length: number } | undefined {
  const marker = ALERT_MARKER.exec(words);
  const kind = marker?.[1]?.toLowerCase();

  if (marker === null || kind === undefined || !isAlertKind(kind)) return undefined;

  return { kind, length: marker[0].length };
}
