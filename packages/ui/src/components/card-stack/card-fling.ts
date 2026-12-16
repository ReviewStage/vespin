const OUT_GRACE_MS = 50;

export const CARD_FLING = {
  BACK: "back",
  ON: "on",
} as const;

export type CardFling = (typeof CARD_FLING)[keyof typeof CARD_FLING];

const FLUNG_ATTRIBUTE = "data-flung";

function exitMs(card: HTMLElement): number {
  const longest = getComputedStyle(card)
    .transitionDuration.split(",")
    .map((each) => Number.parseFloat(each) * (each.trim().endsWith("ms") ? 1 : 1000))
    .filter(Number.isFinite);

  return Math.max(0, ...longest);
}

export function flingCardOut(card: HTMLElement | null, fling: CardFling, then: () => void): void {
  if (card === null) {
    then();

    return;
  }

  if (card.hasAttribute(FLUNG_ATTRIBUTE)) return;
  card.setAttribute(FLUNG_ATTRIBUTE, fling);
  window.setTimeout(() => {
    card.removeAttribute(FLUNG_ATTRIBUTE);
    then();
  }, exitMs(card) + OUT_GRACE_MS);
}
