import { refusedAnswer } from "@repo/features/shown-failure";
import { act, createElement } from "react";
import { create } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import { heldNote, saidInPlace, useInPlaceWhileMounted } from "./refusal-place.js";

describe("heldNote", () => {
  it("leaves a refusal that lands after its screen closed to the notice", () => {
    const notes: string[] = [];
    const note = heldNote((words) => notes.push(words));
    note.letGo();

    expect(
      saidInPlace(note.inPlace, "The agent could not be renamed.", false, refusedAnswer({})),
    ).toBe(false);
    expect(notes).toEqual([]);
  });
});

it("says a refusal in its field while the field stands, and leaves it to the notice once gone", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const words = "The comment could not be posted.";
  const notes: string[] = [];
  let whileMounted: ReturnType<typeof useInPlaceWhileMounted> | undefined;

  function Field() {
    whileMounted = useInPlaceWhileMounted();

    return null;
  }

  const field = await act(async () => create(createElement(Field)));
  const inPlace = whileMounted?.((said) => notes.push(said));

  expect(saidInPlace(inPlace, words, false, refusedAnswer({}))).toBe(true);
  expect(notes).toEqual([words]);

  await act(async () => field.unmount());

  expect(saidInPlace(inPlace, words, false, refusedAnswer({}))).toBe(false);
  expect(notes).toEqual([words]);
  vi.unstubAllGlobals();
});
