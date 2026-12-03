import { isGithubRepositoryName, repositoryParts, sameRepository } from "@repo/wire";
import { describe, expect, it } from "vitest";
import { SKILL_PASTE_KIND } from "./installed-skill-route-wire.js";
import { pullRequestAddressOf } from "./link-grammar.js";
import { parseSkillPaste } from "./skill-paste.js";

/** Where the copies of GitHub's repository rules disagreed, the one rule each side now reads. */
describe("GitHub's repository rules", () => {
  it.each([
    [
      "a pasted owner may not open with a hyphen",
      () => parseSkillPaste("-acme/x").kind,
      SKILL_PASTE_KIND.UNSUPPORTED,
    ],
    [
      "a pasted owner holds no double hyphen",
      () => parseSkillPaste("a--b/x").kind,
      SKILL_PASTE_KIND.UNSUPPORTED,
    ],
    [
      "a pasted repository named .. is none",
      () => parseSkillPaste("acme/..").kind,
      SKILL_PASTE_KIND.UNSUPPORTED,
    ],
    [
      "an owner is at most 39 characters",
      () => isGithubRepositoryName(`${"a".repeat(40)}/x`),
      false,
    ],
    [
      "a link on www.github.com is GitHub's",
      () => pullRequestAddressOf("https://www.github.com/acme/relay/pull/7"),
      { repository: "acme/relay", number: 7 },
    ],
    [
      "a name's parts split at the first slash",
      () => repositoryParts("a/b/c"),
      { owner: "a", repo: "b/c" },
    ],
    ["no repository is not the same as no repository", () => sameRepository(null, null), false],
  ])("%s", (_rule, read, expected) => {
    expect(read()).toEqual(expected);
  });
});
