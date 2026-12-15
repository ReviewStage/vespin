import { describe, expect, it } from "vitest";
import {
  MAIL_START,
  MAIL_STEP,
  mailPickAfter,
  mailPicked,
  mailPickOf,
  mailStep,
} from "./inbox-mail-model.js";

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

  it("moves to the thread below once the picked one leaves the list", () => {
    const pick = mailPickOf(threads("a", "b", "c"), "b") ?? MAIL_START;

    expect(mailPicked(threads("a", "c"), pick).current?.key).toBe("c");
  });

  it("moves to the thread that was below it when one lands above as the picked one leaves", () => {
    const pick = mailPickOf(threads("a", "b", "c"), "b") ?? MAIL_START;

    expect(mailPicked(threads("new", "a", "c"), pick).current?.key).toBe("c");
  });

  it("moves to the thread above once the last one leaves the list", () => {
    const pick = mailPickOf(threads("a", "b", "c"), "c") ?? MAIL_START;

    expect(mailPicked(threads("a", "b"), pick).current?.key).toBe("b");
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

describe("mailPickAfter", () => {
  it("advances to the next thread once the picked one is done, even before it leaves the list", () => {
    const list = threads("a", "b", "c");
    const after = mailPickAfter(list, "b");

    expect(mailPicked(list, after).current?.key).toBe("c");
    expect(mailPicked(threads("a", "c"), after).current?.key).toBe("c");
  });

  it("falls back to the thread above when the last one is done", () => {
    const list = threads("a", "b", "c");

    expect(mailPicked(threads("a", "b"), mailPickAfter(list, "c")).current?.key).toBe("b");
  });

  it("picks nothing once the only thread is done", () => {
    expect(mailPicked([], mailPickAfter(threads("a"), "a")).current).toBeUndefined();
  });
});
