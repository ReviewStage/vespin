// new-task-draft-model.test.ts -- a New task's draft brings back the repository picked for it, and a released build's words-only draft still reads.

import { Schema } from "effect";
import { expect, it } from "vitest";
import { newTaskDraftsSchema, withNewTaskDraft } from "./new-task-draft-model.js";

const decodeKept = Schema.decodeUnknownSync(newTaskDraftsSchema);

it("keeps the repository picked beside the words, through what the defaults hold", () => {
  const kept = withNewTaskDraft({}, "workspace-a", {
    words: "Fix the ledger's rounding",
    repository: "ada/ledger",
  });

  // Note that the defaults hand back a plain copy of what was written.
  expect(decodeKept(structuredClone(kept))).toEqual({
    "workspace-a": { words: "Fix the ledger's rounding", repository: "ada/ledger" },
  });
});

it("reads the words a released build kept without a repository", () => {
  expect(decodeKept({ "workspace-a": "Fix the ledger's rounding" })).toEqual({
    "workspace-a": { words: "Fix the ledger's rounding" },
  });
});
