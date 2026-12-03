import assert from "node:assert/strict";
import { Result, Schema } from "effect";
import { describe, it } from "vitest";
import { githubRepositoryFullNameSchema, isGithubRepositoryName } from "./link-grammar.js";

/** A repository's full name, `owner/name`, as GitHub allows it; a name of `.` or `..` is none. */

const decode = Schema.decodeUnknownResult(githubRepositoryFullNameSchema);

describe("a GitHub repository's full name", () => {
  it("takes owner/name, and refuses a name of . or ..", () => {
    const names = ["acme/relay.js", "acme/.", "acme/.."];

    assert.deepEqual(
      names.map((name) => [Result.isSuccess(decode(name)), isGithubRepositoryName(name)]),
      [
        [true, true],
        [false, false],
        [false, false],
      ],
    );
  });
});
