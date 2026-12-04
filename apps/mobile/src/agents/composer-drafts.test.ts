import { chiefAskedForAutomation } from "@repo/features/automation-agent-brief";
import { expect, it } from "vitest";
import {
  followDraftsAccount,
  keepDraft,
  keepThreadPictures,
  keptDraft,
  keptThreadPictures,
  layDraft,
} from "./composer-drafts.js";

it("opens the next account's composers empty after the last account signs out", () => {
  const draft = { words: "Ship it once CI is green", laidFor: undefined };

  followDraftsAccount(true);
  keepDraft("agent-a", undefined, draft);
  keepDraft("manager-a", "thread-a", draft);
  keepThreadPictures("manager-a", "thread-a", [
    { id: "picture-a", file: { name: "Picture 1", mediaType: "image/png", data: "iVBORw0KGgo=" } },
  ]);

  followDraftsAccount(false);
  followDraftsAccount(true);

  expect([keptDraft("agent-a", undefined), keptDraft("manager-a", "thread-a")]).toEqual([
    undefined,
    undefined,
  ]);
  expect(keptThreadPictures("manager-a", "thread-a")).toEqual([]);
});

it("lays the Chief's automation ask once under the words already written to it", () => {
  keepDraft("chief-a", undefined, { words: "Check the nightly build", laidFor: undefined });

  layDraft("chief-a", chiefAskedForAutomation);
  layDraft("chief-a", chiefAskedForAutomation);

  expect(keptDraft("chief-a", undefined)?.words).toBe(
    "Check the nightly build\n\nMake me an automation that ",
  );
});
