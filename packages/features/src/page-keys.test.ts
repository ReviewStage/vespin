import { Option, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { isForwardablePageKey, PAGE_KEYS_TYPE, pageKeySchema } from "./page-keys.js";

const readKey = Schema.decodeUnknownOption(pageKeySchema);

function key(
  overrides: Partial<{
    key: string;
    code: string;
    altKey: boolean;
    ctrlKey: boolean;
    metaKey: boolean;
    shiftKey: boolean;
    repeat: boolean;
  }>,
) {
  return {
    key: "k",
    code: "KeyK",
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    repeat: false,
    ...overrides,
  };
}

describe("pageKeySchema", () => {
  it("accepts a well-formed forwarded key message and rejects malformed or oversized payloads", () => {
    expect(
      Option.isSome(
        readKey({
          type: PAGE_KEYS_TYPE,
          ...key({ key: "[", code: "BracketLeft", metaKey: true }),
        }),
      ),
    ).toBe(true);

    expect(
      Option.isNone(
        readKey({
          type: PAGE_KEYS_TYPE,
          ...key({ key: "", metaKey: true }),
        }),
      ),
    ).toBe(true);

    expect(
      Option.isNone(
        readKey({
          type: PAGE_KEYS_TYPE,
          ...key({ key: "x".repeat(40), metaKey: true }),
        }),
      ),
    ).toBe(true);

    expect(Option.isNone(readKey({ type: "other", ...key({ metaKey: true }) }))).toBe(true);
  });
});

describe("isForwardablePageKey", () => {
  it("forwards app-level chords and bare Escape, and keeps editing and plain keys in the page", () => {
    expect(isForwardablePageKey(key({ key: "[", code: "BracketLeft", metaKey: true }))).toBe(true);
    expect(isForwardablePageKey(key({ key: "]", code: "BracketRight", metaKey: true }))).toBe(true);
    expect(isForwardablePageKey(key({ key: "k", code: "KeyK", metaKey: true }))).toBe(true);
    expect(isForwardablePageKey(key({ key: "1", code: "Digit1", metaKey: true }))).toBe(true);
    expect(isForwardablePageKey(key({ key: "Tab", code: "Tab", ctrlKey: true }))).toBe(true);
    expect(
      isForwardablePageKey(key({ key: "c", code: "KeyC", metaKey: true, shiftKey: true })),
    ).toBe(true);
    expect(isForwardablePageKey(key({ key: "Escape", code: "Escape" }))).toBe(true);

    expect(isForwardablePageKey(key({ key: "Escape", code: "Escape", repeat: true }))).toBe(false);
    expect(isForwardablePageKey(key({ key: "Meta", code: "MetaLeft", metaKey: true }))).toBe(false);
    expect(isForwardablePageKey(key({ key: "c", code: "KeyC", metaKey: true }))).toBe(false);
    expect(isForwardablePageKey(key({ key: "v", code: "KeyV", metaKey: true }))).toBe(false);
    expect(isForwardablePageKey(key({ key: "x", code: "KeyX", metaKey: true }))).toBe(false);
    expect(isForwardablePageKey(key({ key: "a", code: "KeyA", metaKey: true }))).toBe(false);
    expect(isForwardablePageKey(key({ key: "z", code: "KeyZ", metaKey: true }))).toBe(false);
    expect(
      isForwardablePageKey(key({ key: "z", code: "KeyZ", metaKey: true, shiftKey: true })),
    ).toBe(false);
    expect(isForwardablePageKey(key({ key: "y", code: "KeyY", ctrlKey: true }))).toBe(false);
    expect(isForwardablePageKey(key({ key: "a", code: "KeyA" }))).toBe(false);
    expect(isForwardablePageKey(key({ key: "ArrowDown", code: "ArrowDown" }))).toBe(false);
    expect(
      isForwardablePageKey(key({ key: "ArrowLeft", code: "ArrowLeft", metaKey: true }), false),
    ).toBe(false);
    expect(
      isForwardablePageKey(key({ key: "Backspace", code: "Backspace", metaKey: true }), true),
    ).toBe(false);
  });
});
