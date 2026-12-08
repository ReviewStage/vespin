import { describe, expect, it } from "vitest";
import { type SettledPageAnswer, settledPaging } from "./settled-paging.js";

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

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
});
