import { PRIORITY_GROUP } from "@repo/features/inbox-priority-model";

export type FocusTier = (typeof PRIORITY_GROUP)[keyof typeof PRIORITY_GROUP];

const FOCUS_TIER_WORDS = {
  [PRIORITY_GROUP.NOW]: "Now",
  [PRIORITY_GROUP.UNRANKED]: undefined,
  [PRIORITY_GROUP.NEXT]: "Next",
  [PRIORITY_GROUP.LATER]: "Later",
} as const satisfies Record<FocusTier, string | undefined>;

export const FOCUS_CHECKPOINT_WORDS = {
  TITLE: "Now is clear",
  CONTINUE: "Continue",
  CONTINUE_TO: "Continue to",
  UP_NEXT: "Up next:",
  NOT_RANKED: "not ranked yet",
  IN: "in",
} as const;

const AFTER_NOW = [
  PRIORITY_GROUP.UNRANKED,
  PRIORITY_GROUP.NEXT,
  PRIORITY_GROUP.LATER,
] as const satisfies readonly FocusTier[];

export interface FocusTierPlace {
  readonly at: number;
  readonly total: number;
  readonly within: string | undefined;
}

export function focusTierPlace(
  tiers: readonly (FocusTier | undefined)[],
  at: number,
): FocusTierPlace | undefined {
  if (at < 0 || at >= tiers.length) return undefined;
  const tier = tiers[at];
  const within = tier === undefined ? undefined : FOCUS_TIER_WORDS[tier];

  if (tier === undefined || within === undefined) {
    return { at: at + 1, total: tiers.length, within: undefined };
  }

  const before = tiers.slice(0, at).filter((each) => each === tier).length;
  const total = tiers.filter((each) => each === tier).length;

  return { at: before + 1, total, within };
}

export interface FocusCheckpoint {
  readonly tier: FocusTier | undefined;
  readonly holding: boolean;
  readonly heldNow: readonly string[];
}

export interface FocusQueued {
  readonly key: string;
  readonly tier: FocusTier | undefined;
}

export const FOCUS_CHECKPOINT_START: FocusCheckpoint = {
  tier: undefined,
  holding: false,
  heldNow: [],
};

function nowKeys(queue: readonly FocusQueued[]): readonly string[] {
  return queue.flatMap(({ key, tier }) => (tier === PRIORITY_GROUP.NOW ? [key] : []));
}

export function focusCheckpointed(
  held: FocusCheckpoint,
  queue: readonly FocusQueued[],
  at: number | undefined,
): FocusCheckpoint {
  const live = at === undefined ? undefined : queue[at]?.tier;

  if (live === PRIORITY_GROUP.NOW || live === undefined) {
    return live === held.tier && !held.holding ? held : { ...FOCUS_CHECKPOINT_START, tier: live };
  }

  if (held.tier === PRIORITY_GROUP.NOW)
    return { tier: live, holding: true, heldNow: nowKeys(queue) };

  if (held.holding && nowKeys(queue).some((key) => !held.heldNow.includes(key))) {
    return { ...FOCUS_CHECKPOINT_START, tier: live };
  }

  return live === held.tier ? held : { ...held, tier: live };
}

export function focusCheckpointPassed(held: FocusCheckpoint): FocusCheckpoint {
  return held.holding ? { ...held, holding: false, heldNow: [] } : held;
}

export function focusContinueWords(next: FocusTier | undefined): string {
  const words = next === undefined ? undefined : FOCUS_TIER_WORDS[next];

  return words === undefined
    ? FOCUS_CHECKPOINT_WORDS.CONTINUE
    : `${FOCUS_CHECKPOINT_WORDS.CONTINUE_TO} ${words}`;
}

export function focusUpNextWords(tiers: readonly (FocusTier | undefined)[]): string | undefined {
  const parts = AFTER_NOW.flatMap((tier) => {
    const count = tiers.filter((each) => each === tier).length;

    if (count === 0) return [];
    const words = FOCUS_TIER_WORDS[tier];

    return [
      words === undefined
        ? `${String(count)} ${FOCUS_CHECKPOINT_WORDS.NOT_RANKED}`
        : `${String(count)} ${FOCUS_CHECKPOINT_WORDS.IN} ${words}`,
    ];
  });

  return parts.length === 0 ? undefined : `${FOCUS_CHECKPOINT_WORDS.UP_NEXT} ${parts.join(" · ")}`;
}
