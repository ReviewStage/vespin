import { describe, expect, it } from "vitest";
import { hearTypedKey, hearTypingHold, typingHold, typingHoldMs } from "./rig-typing-hold.js";

describe("typingHoldMs", () => {
  it("counts only holds from the first key to half a second after the last", () => {
    const typing = typingHold();

    hearTypingHold(typing, 1_000, 2_900);
    hearTypedKey(typing, 10_000, 10_004);
    hearTypingHold(typing, 10_100, 10_220);
    hearTypedKey(typing, 10_300, 10_304);
    hearTypingHold(typing, 10_700, 10_790);
    hearTypingHold(typing, 12_000, 13_500);

    expect(typingHoldMs(typing)).toBe(120);
  });

  it("counts a hold between two keys even when it starts past the first key's tail", () => {
    const typing = typingHold();

    hearTypedKey(typing, 10_000, 10_004);
    hearTypingHold(typing, 11_000, 11_400);
    hearTypedKey(typing, 11_400, 11_402);

    expect(typingHoldMs(typing)).toBe(400);
  });

  it("counts a hold the first key landed in, though the key was heard after it", () => {
    const typing = typingHold();

    hearTypingHold(typing, 9_800, 10_250);
    hearTypedKey(typing, 10_000, 10_252);

    expect(typingHoldMs(typing)).toBe(450);
  });

  it("counts the hold the first key landed in when a later beat ran before the key was heard", () => {
    const typing = typingHold();

    hearTypingHold(typing, 9_800, 10_250);
    hearTypingHold(typing, 10_350, 10_380);
    hearTypedKey(typing, 10_000, 10_382);

    expect(typingHoldMs(typing)).toBe(450);
  });

  it("reads nothing before any key", () => {
    const typing = typingHold();

    hearTypingHold(typing, 1_000, 2_900);

    expect(typingHoldMs(typing)).toBeUndefined();
  });
});
