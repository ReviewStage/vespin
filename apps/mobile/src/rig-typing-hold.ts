const TYPING_TAIL_MS = 500;

interface Hold {
  readonly endedAt: number;
  readonly ms: number;
}

export interface TypingHold {
  firstKeyAt: number | undefined;
  lastKeyAt: number;
  longest: number;
  pending: number;
  beforeKeys: Hold | undefined;
}

export function typingHold(): TypingHold {
  return { firstKeyAt: undefined, lastKeyAt: 0, longest: 0, pending: 0, beforeKeys: undefined };
}

export function hearTypingHold(typing: TypingHold, startedAt: number, endedAt: number): void {
  const ms = Math.round(endedAt - startedAt);

  if (ms <= 0) return;

  if (typing.firstKeyAt === undefined) {
    typing.beforeKeys = { endedAt, ms };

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
    const before = typing.beforeKeys;

    if (before !== undefined && before.endedAt >= typedAt) {
      typing.longest = Math.max(typing.longest, before.ms);
    }

    typing.beforeKeys = undefined;
  }

  typing.lastKeyAt = Math.max(typing.lastKeyAt, heardAt);
  typing.longest = Math.max(typing.longest, typing.pending);
  typing.pending = 0;
}

export function typingHoldMs(typing: TypingHold): number | undefined {
  return typing.firstKeyAt === undefined ? undefined : typing.longest;
}
