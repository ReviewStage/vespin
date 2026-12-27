import { describe, expect, it } from "vitest";
import {
  type SettledPageAnswer,
  settledPaging,
  tasksSettledPageAsk,
  tasksSettledReach,
} from "./settled-paging.js";
import { COMPLETED_WINDOW, type CompletedWindow, settledMillisPaged } from "./tasks-page-model.js";

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const pagedFor = (completed: CompletedWindow) => settledMillisPaged({}, { completed });

describe("settledPaging", () => {
  it("says a page failed until Try again reads that same page", async () => {
    const asked: (string | undefined)[] = [];
    const answers: SettledPageAnswer<string>[] = [{ failure: "unanswered" }, { next: undefined }];
    const heard: boolean[] = [];

    const paging = settledPaging<string>(
      async (_scope, before) => {
        asked.push(before);

        return answers.shift() ?? { next: undefined };
      },
      (failed) => heard.push(failed),
    );

    paging.show("workspace");
    await settled();
    expect(heard).toEqual([true]);

    paging.retry();
    await settled();

    expect(asked).toEqual([undefined, undefined]);
    expect(heard).toEqual([true, false]);
  });

  it("reads on from a run that said it ended once its follow finds more", async () => {
    const asked: (string | undefined)[] = [];

    const paging = settledPaging<string>(async (_scope, before) => {
      asked.push(before);

      return { next: undefined };
    });

    paging.show("workspace");
    await settled();
    paging.onRunEnd(true);
    paging.more("workspace", "fiftieth");
    await settled();

    expect(asked).toEqual([undefined, "fiftieth"]);
  });

  it("Past month reads on past the pages the live list already draws, then a page at a time to thirty days", async () => {
    const day = 24 * 60 * 60 * 1000;
    const now = Date.now();
    let asked = 0;

    const paging = settledPaging(
      tasksSettledPageAsk(async () => {
        asked += 1;

        return { next: { finishedAt: now - (asked - 0.5) * day, taskId: `task-${asked}` } };
      }),
      undefined,
      tasksSettledReach(() => pagedFor(COMPLETED_WINDOW.PAST_MONTH) ?? 0),
    );

    paging.show("workspace");
    await settled();
    expect(asked).toBe(1);

    paging.onRunEnd(true);
    await settled();
    expect(asked).toBe(8);

    paging.onRunEnd(true);
    await settled();
    expect(asked).toBe(9);

    for (let press = 0; press < 40; press += 1) {
      paging.onRunEnd(true);
      await settled();
    }

    expect(asked).toBe(31);
  });
});

describe("settledMillisPaged", () => {
  it("pages only what the live list does not hold whole", () => {
    expect(pagedFor(COMPLETED_WINDOW.NONE)).toBeUndefined();
    expect(pagedFor(COMPLETED_WINDOW.PAST_WEEK)).toBeUndefined();
    expect(pagedFor(COMPLETED_WINDOW.PAST_MONTH)).toBe(30 * 24 * 60 * 60 * 1000);
    expect(pagedFor(COMPLETED_WINDOW.ALL)).toBe(Number.POSITIVE_INFINITY);
  });
});
