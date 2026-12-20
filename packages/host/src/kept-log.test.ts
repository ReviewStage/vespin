import assert from "node:assert/strict";
import {
  type AgentTranscriptMessage,
  applyMessagesPage,
  movedLater,
} from "@repo/features/agent-wire";
import { MESSAGE_ROLE } from "@repo/wire";
import { expect, it } from "vitest";
import { keptRun, type LogWindow, withNewestPage } from "./kept-log.js";

function message(id: number, seq = id): AgentTranscriptMessage {
  return { id: `message-${id}`, seq, role: MESSAGE_ROLE.ASSISTANT, parts: [] };
}

function messages(from: number, to: number): readonly AgentTranscriptMessage[] {
  return Array.from({ length: to - from + 1 }, (_, at) => message(from + at));
}

function ids(from: number, to: number): readonly string[] {
  return messages(from, to).map((row) => row.id);
}

const MOVED_ROWS: readonly {
  readonly name: string;
  readonly held: LogWindow<AgentTranscriptMessage, string>;
  readonly page: { readonly rows: readonly AgentTranscriptMessage[]; readonly before: string };
  readonly drawsGaps: boolean;
  readonly laid: readonly string[];
  readonly before: string | undefined;
}[] = [
  {
    name: "keeps every older held row below the page",
    held: { rows: messages(9, 60), before: "9" },
    page: { rows: [...messages(13, 61), message(10, 62)], before: "13" },
    drawsGaps: false,
    laid: ["message-9", "message-11", "message-12", ...ids(13, 61), "message-10"],
    before: "9",
  },
  {
    name: "as the only row it shares with the held run, lays the page apart from that run",
    held: { rows: messages(9, 60), before: "9" },
    page: { rows: [...messages(100, 148), message(10, 149)], before: "100" },
    drawsGaps: false,
    laid: [...ids(100, 148), "message-10"],
    before: "100",
  },
  {
    name: "as the only row under a gap, pages from the gap's cursor",
    held: {
      rows: [message(1), ...messages(61, 110)],
      gaps: [{ before: "61", below: "message-1" }],
    },
    page: { rows: [...messages(63, 111), message(1, 112)], before: "63" },
    drawsGaps: true,
    laid: [...ids(61, 111), "message-1"],
    before: "61",
  },
  {
    name: "as the only rows under two gaps, pages from the newer gap's cursor",
    held: {
      rows: [message(1), message(20), ...messages(61, 110)],
      before: "1",
      gaps: [
        { before: "61", below: "message-20" },
        { before: "20", below: "message-1" },
      ],
    },
    page: { rows: [...messages(63, 111), message(1, 112), message(20, 113)], before: "63" },
    drawsGaps: true,
    laid: [...ids(61, 111), "message-1", "message-20"],
    before: "61",
  },
];

it.each(MOVED_ROWS)(
  "a held row the newest page carries at a later seq $name",
  ({ held, page, drawsGaps, laid, before }) => {
    const window = withNewestPage(held, page, {
      apply: applyMessagesPage,
      dropsNewer: true,
      drawsGaps,
      moved: movedLater,
    });

    assert.deepEqual(
      window.rows.map((row) => row.id),
      laid,
    );
    assert.equal(window.before, before);
    assert.equal(window.gaps, undefined);
  },
);

it("a gap whose cursor is null, left with only a moved row under it, pages from that null cursor", () => {
  const held: LogWindow<AgentTranscriptMessage, string | null> = {
    rows: [message(1), ...messages(61, 110)],
    before: "1",
    gaps: [{ before: null, below: "message-1" }],
  };

  const window = withNewestPage(
    held,
    { rows: [...messages(63, 111), message(1, 112)], before: "63" },
    { apply: applyMessagesPage, dropsNewer: true, drawsGaps: true, moved: movedLater },
  );

  assert.equal(window.before, null);
});

it("keptRun returns the newest run without measuring rows when there are no older cuts", () => {
  const held: LogWindow<AgentTranscriptMessage, string> = {
    rows: messages(1, 5),
    before: "1",
    starts: [{ from: "message-1", before: "1" }],
  };

  const kept = keptRun(held, 100, () => {
    throw new Error("should not measure when no older cuts exist");
  });

  expect(kept.rows.map((row) => row.id)).toEqual(ids(1, 5));
  expect(kept.before).toBe("1");
});

it("keptRun stops measuring as soon as size exceeds room", () => {
  const held: LogWindow<AgentTranscriptMessage, string> = {
    rows: messages(1, 6),
    before: "1",
    starts: [
      { from: "message-4", before: "4" },
      { from: "message-1", before: "1" },
    ],
  };

  const kept = keptRun(held, 50, (row) => {
    if (row.id === "message-1" || row.id === "message-2" || row.id === "message-3") {
      throw new Error(`should not measure older row ${row.id} once newest cut exceeds room`);
    }

    return 60;
  });

  expect(kept.rows.map((row) => row.id)).toEqual(ids(4, 6));
  expect(kept.before).toBe("4");
});

it("keptRun keeps older cuts that fit within room and stops once an older cut overflows", () => {
  const held: LogWindow<AgentTranscriptMessage, string> = {
    rows: messages(1, 6),
    before: "1",
    starts: [
      { from: "message-5", before: "5" },
      { from: "message-3", before: "3" },
      { from: "message-1", before: "1" },
    ],
  };

  const kept = keptRun(held, 100, (row) => {
    if (row.id === "message-1") {
      throw new Error("should stop measuring older cut as soon as room is exceeded");
    }

    return row.id === "message-2" ? 40 : 20;
  });

  expect(kept.rows.map((row) => row.id)).toEqual(ids(3, 6));
  expect(kept.before).toBe("3");
});
