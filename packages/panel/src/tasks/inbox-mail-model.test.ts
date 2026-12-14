import { describe, expect, it } from "vitest";
import { MAIL_START, MAIL_STEP, mailPicked, mailPickOf, mailStep } from "./inbox-mail-model.js";

function threads(...keys: readonly string[]): readonly { readonly key: string }[] {
  return keys.map((key) => ({ key }));
}

describe("mailPicked", () => {
  it("opens no thread until the reader picks one", () => {
    const { current, at } = mailPicked(threads("a", "b", "c"), MAIL_START);

    expect(current).toBeUndefined();
    expect(at).toBe(-1);
  });

  it("keeps the picked thread when a new one lands above it", () => {
    const pick = mailPickOf(threads("a", "b", "c"), "b") ?? MAIL_START;
    const { current, at } = mailPicked(threads("new", "a", "b", "c"), pick);

    expect(current?.key).toBe("b");
    expect(at).toBe(2);
  });

  it("opens nothing once the picked thread leaves the list", () => {
    const pick = mailPickOf(threads("a", "b", "c"), "b") ?? MAIL_START;
    const { current, pick: after } = mailPicked(threads("new", "a", "c"), pick);

    expect(current).toBeUndefined();
    expect(after).toEqual(MAIL_START);
  });

  it("picks nothing in an empty Inbox", () => {
    expect(mailPicked([], MAIL_START).current).toBeUndefined();
  });
});

describe("mailStep", () => {
  it("steps down and up through the list and stops at either end", () => {
    const list = threads("a", "b", "c");
    const first = mailStep(list, MAIL_START, MAIL_STEP.NEXT);

    expect(first?.key).toBe("a");

    const down = mailStep(list, first ?? MAIL_START, MAIL_STEP.NEXT);

    expect(down?.key).toBe("b");

    const last = mailStep(list, down ?? MAIL_START, MAIL_STEP.NEXT);

    expect(last?.key).toBe("c");
    expect(mailStep(list, last ?? MAIL_START, MAIL_STEP.NEXT)).toBeUndefined();
    expect(mailStep(list, last ?? MAIL_START, MAIL_STEP.PREVIOUS)?.key).toBe("b");
    expect(mailStep(list, MAIL_START, MAIL_STEP.PREVIOUS)).toBeUndefined();
  });

  it("does not step in an empty Inbox", () => {
    expect(mailStep([], MAIL_START, MAIL_STEP.NEXT)).toBeUndefined();
  });
});
