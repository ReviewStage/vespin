import assert from "node:assert/strict";
import { describe, it } from "vitest";
import type { AppTranscript } from "./app-state.js";
import { withGapPage } from "./transcript-follow.js";

/**
 * A transcript's gap, the messages not read between a window a launch before
 * kept and a newest page laid after it, is filled a page at a time below the
 * gap's own cursor: each page lands inside the gap, never before or after the
 * messages held, so no row a window drew moves, and the gap closes once a
 * page reaches the messages under it.
 */

/** A line of the agent's, the `n`th of its transcript. */
function step(n: number) {
  return {
    id: `m-${n}`,
    role: "assistant" as const,
    parts: [{ type: "text" as const, text: `Step ${n}.` }],
  };
}

/** The lines `from` up to `to`, oldest first. */
function steps(from: number, to: number) {
  return Array.from({ length: to - from + 1 }, (_, at) => step(from + at));
}

/** A kept window of steps 1 to 3 under a newest page of steps 10 to 12, the steps between a gap read below 10. */
const HELD: AppTranscript = {
  messages: [...steps(1, 3), ...steps(10, 12)],
  pages: 1,
  gaps: [{ before: "10", below: "m-3" }],
};

const ids = (transcript: AppTranscript) => transcript.messages.map((message) => message.id);

describe("withGapPage", () => {
  it("lays a page that does not reach the messages under the gap inside it, every message held where it stood, and reads on below it", () => {
    const filled = withGapPage(HELD, HELD.gaps?.[0] ?? assert.fail("a gap"), {
      messages: steps(7, 9),
      before: "7",
    });

    assert.deepEqual(ids(filled), [
      "m-1",
      "m-2",
      "m-3",
      "m-7",
      "m-8",
      "m-9",
      "m-10",
      "m-11",
      "m-12",
    ]);
    assert.deepEqual(filled.gaps, [{ before: "7", below: "m-3" }]);
  });

  it("closes the gap once a page reaches the messages under it, laying none twice", () => {
    const filled = withGapPage(HELD, HELD.gaps?.[0] ?? assert.fail("a gap"), {
      messages: steps(2, 9),
      before: "2",
    });

    assert.deepEqual(ids(filled), [...steps(1, 12).map((message) => message.id)]);
    assert.equal(filled.gaps, undefined);
  });

  it("lays none of a page's messages older than the messages under the gap inside it, leaving them to the window's own older page", () => {
    const held: AppTranscript = {
      messages: [...steps(3, 5), ...steps(10, 12)],
      before: "3",
      pages: 1,
      gaps: [{ before: "10", below: "m-5" }],
    };

    const filled = withGapPage(held, held.gaps?.[0] ?? assert.fail("a gap"), {
      messages: steps(1, 9),
      before: "1",
    });

    assert.deepEqual(
      ids(filled),
      steps(3, 12).map((message) => message.id),
    );
    assert.equal(filled.before, "3");
    assert.equal(filled.gaps, undefined);
  });

  it("lets go of the messages held under the gap that a page reaching them no longer carries, as a rewind elsewhere dropped them", () => {
    const held: AppTranscript = {
      messages: [...steps(1, 5), ...steps(10, 12)],
      pages: 1,
      gaps: [{ before: "10", below: "m-5" }],
    };

    const filled = withGapPage(held, held.gaps?.[0] ?? assert.fail("a gap"), {
      messages: steps(1, 3),
    });

    assert.deepEqual(
      ids(filled),
      [...steps(1, 3), ...steps(10, 12)].map((message) => message.id),
    );
    assert.equal(filled.gaps, undefined);
  });
});
