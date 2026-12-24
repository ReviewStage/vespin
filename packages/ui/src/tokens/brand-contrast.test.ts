import { BRAND_PALETTE } from "@repo/brand";
import { expect, test } from "vitest";

type Theme = (typeof BRAND_PALETTE)[keyof typeof BRAND_PALETTE];

const WORDS = 4.5;
const NON_TEXT = 3;
const WHITE = "#ffffff";

const CURRENT_ROW_INK = 0.12;

const BADGE_TINT = { LIGHT: 0.1, DARK: 0.18 } as const;

function channels(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.slice(1), 16);

  return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
}

function luminance(hex: string): number {
  const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const [r, g, b] = channels(hex);

  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

function contrast(a: string, b: string): number {
  const light = Math.max(luminance(a), luminance(b));
  const dark = Math.min(luminance(a), luminance(b));

  return (light + 0.05) / (dark + 0.05);
}

function mixed(ink: string, ground: string, share: number): string {
  const a = channels(ink);
  const b = channels(ground);

  const hex = a.map((c, i) =>
    Math.round((c * share + (b[i] ?? 0) * (1 - share)) * 255)
      .toString(16)
      .padStart(2, "0"),
  );

  return `#${hex.join("")}`;
}

function pairs(theme: Theme): [string, string, string, number][] {
  const current = mixed(theme.ACCENT_TEXT, theme.SIDEBAR, CURRENT_ROW_INK);

  const tint = luminance(theme.GROUND) > 0.5 ? BADGE_TINT.LIGHT : BADGE_TINT.DARK;

  const badges = Object.entries({
    neutral: theme.TEXT_MUTED,
    working: theme.WORKING,
    attention: theme.ATTENTION,
    complete: theme.COMPLETE,
    merged: theme.MERGED,
    danger: theme.DANGER_TEXT,
  }).map(([tone, ink]): [string, string, string, number] => [
    `a ${tone} badge's words on its tint`,
    ink,
    mixed(ink, theme.OVERLAY, tint),
    WORDS,
  ]);

  return [
    ...badges,
    ["text on the ground", theme.TEXT, theme.GROUND, WORDS],
    ["text on the sidebar", theme.TEXT, theme.SIDEBAR, WORDS],
    ["text on a raised surface", theme.TEXT, theme.OVERLAY, WORDS],
    ["body text on the ground", theme.TEXT_BODY, theme.GROUND, WORDS],
    ["quiet text on the ground", theme.TEXT_MUTED, theme.GROUND, WORDS],
    ["quiet text on a well", theme.TEXT_MUTED, theme.WELL, WORDS],
    ["quiet text on the sidebar's current row", theme.TEXT_MUTED, current, WORDS],
    ["the sidebar's words", theme.SIDEBAR_INK, theme.SIDEBAR, WORDS],
    ["a link on the ground", theme.ACCENT_TEXT, theme.GROUND, WORDS],
    ["a link on the sidebar's current row", theme.ACCENT_TEXT, current, WORDS],
    ["words on the accent", theme.ON_ACCENT, theme.ACCENT, WORDS],
    ["the keyboard's ring on the ground", theme.FOCUS_RING, theme.GROUND, NON_TEXT],
    ["danger's words on the ground", theme.DANGER_TEXT, theme.GROUND, WORDS],
    ["white on a destructive button", WHITE, theme.DANGER_FILL, WORDS],
    ["attention's words on the ground", theme.ATTENTION, theme.GROUND, WORDS],
    ["words on attention's fill", theme.ON_ACCENT, theme.ATTENTION_FILL, WORDS],
    ["the system's white words on a sidebar's selection", WHITE, theme.SELECTION_FILL, WORDS],
    ["work under way on the ground", theme.WORKING, theme.GROUND, WORDS],
    ["a finished state on the ground", theme.COMPLETE, theme.GROUND, WORDS],
    ["a merged state on the ground", theme.MERGED, theme.GROUND, WORDS],
  ];
}

const CASES = Object.entries(BRAND_PALETTE).flatMap(([name, theme]) =>
  pairs(theme).map(([pair, ink, ground, owed]) => ({ name, pair, ink, ground, owed })),
);

test.each(CASES)("$name: $pair reads at $owed:1 or better", ({ ink, ground, owed }) => {
  expect(contrast(ink, ground)).toBeGreaterThanOrEqual(owed);
});
