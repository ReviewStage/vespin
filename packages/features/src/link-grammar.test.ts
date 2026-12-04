import assert from "node:assert/strict";
import { isGithubRepositoryName } from "@repo/wire";
import { Result, Schema } from "effect";
import { describe, it } from "vitest";
import {
  githubRepositoryFullNameSchema,
  LINK_DESTINATION,
  mentionMarkdownLink,
  readLink,
  readMarkdownLink,
} from "./link-grammar.js";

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

describe("words that are one Markdown link alone", () => {
  it("read back a label with brackets as it was written, and are none with words around the link", () => {
    const target = "https://vespin.dev/acme/agent/81e2a425/page/5d1c3f9a";

    assert.deepEqual(readMarkdownLink(mentionMarkdownLink("Plan [Draft]", target)), {
      label: "@Plan [Draft]",
      target,
    });
    assert.equal(readMarkdownLink(`See ${mentionMarkdownLink("Plan", target)}`), undefined);
  });
});

describe("a link to vespin.dev", () => {
  it("reads a workspace's Inbox as the app's, and the docs' Inbox page as no place in it", () => {
    assert.deepEqual(readLink("https://vespin.dev/acme/inbox"), {
      workspace: "acme",
      place: { kind: LINK_DESTINATION.INBOX },
    });
    assert.equal(readLink("https://vespin.dev/docs/inbox"), undefined);
  });

  it("reads an older build's Inbox link narrowed to a task as the plain Inbox", () => {
    assert.deepEqual(readLink("https://vespin.dev/acme/inbox/task/81e2a425"), {
      workspace: "acme",
      place: { kind: LINK_DESTINATION.INBOX },
    });
  });
});
