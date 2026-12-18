const TYPING_TAIL_MS = 500;

const HOLDS_BEFORE_KEYS_KEPT = 8;

interface Hold {
  readonly endedAt: number;
  readonly ms: number;
}

export interface TypingHold {
  firstKeyAt: number | undefined;
  lastKeyAt: number;
  longest: number;
  pending: number;
  beforeKeys: readonly Hold[];
}

export function typingHold(): TypingHold {
  return { firstKeyAt: undefined, lastKeyAt: 0, longest: 0, pending: 0, beforeKeys: [] };
}

export function hearTypingHold(typing: TypingHold, startedAt: number, endedAt: number): void {
  const ms = Math.round(endedAt - startedAt);

  if (ms <= 0) return;

  if (typing.firstKeyAt === undefined) {
    typing.beforeKeys = [...typing.beforeKeys, { endedAt, ms }].slice(-HOLDS_BEFORE_KEYS_KEPT);

    return;
  }

  if (startedAt <= typing.lastKeyAt + TYPING_TAIL_MS) {
    typing.longest = Math.max(typing.longest, ms);

    return;
  }

  typing.pending = Math.max(typing.pending, ms);
}

export function hearTypedKey(typing: TypingHold, typedAt: number, heardAt: number): void {
  if (typing.firstKeyAt === undefined) {
    typing.firstKeyAt = typedAt;

    for (const before of typing.beforeKeys) {
      if (before.endedAt >= typedAt) typing.longest = Math.max(typing.longest, before.ms);
    }

    typing.beforeKeys = [];
  }

  typing.lastKeyAt = Math.max(typing.lastKeyAt, heardAt);
  typing.longest = Math.max(typing.longest, typing.pending);
  typing.pending = 0;
}

export function typingHoldMs(typing: TypingHold): number | undefined {
  return typing.firstKeyAt === undefined ? undefined : typing.longest;
}
