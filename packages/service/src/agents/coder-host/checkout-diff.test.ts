import assert from "node:assert/strict";
import { CHECKOUT_DIFF_BOUNDS } from "@repo/agent-runner/checkout-diff";
import { CHANGED_FILE_STATUS, PATCH_OMITTED } from "@repo/features/agent-wire";
import { test } from "vitest";
import { checkoutDiffFiles } from "./checkout-diff.js";

const DIFF = [
  "diff --git a/src/invite.ts b/src/invite.ts",
  "index 3b18e51..a1b2c3d 100644",
  "--- a/src/invite.ts",
  "+++ b/src/invite.ts",
  "@@ -1,3 +1,3 @@",
  " const kept = 1;",
  "-const ttl = 7;",
  "+const ttl = 14;",
  "@@ -9,2 +9,3 @@",
  "--- a line that opens with two dashes",
  "+++ a line that opens with two pluses",
  "+const resend = true;",
  "diff --git a/src/new.ts b/src/new.ts",
  "new file mode 100644",
  "index 0000000..e69de29",
  "--- /dev/null",
  "+++ b/src/new.ts",
  "@@ -0,0 +1 @@",
  "+export const fresh = 1;",
  "\\ No newline at end of file",
  "diff --git a/src/old.ts b/src/old.ts",
  "deleted file mode 100644",
  "index e69de29..0000000",
  "--- a/src/old.ts",
  "+++ /dev/null",
  "@@ -1 +0,0 @@",
  "-gone",
  "diff --git a/src/my file.ts b/src/my file.ts",
  "--- a/src/my file.ts\t",
  "+++ b/src/my file.ts\t",
  "@@ -1 +1 @@",
  "-old",
  "+new",
  "diff --git a/src/a.ts b/src/b.ts",
  "similarity index 100%",
  "rename from src/a.ts",
  "rename to src/b.ts",
  "diff --git a/logo.png b/logo.png",
  "index 1111111..2222222 100644",
  "Binary files a/logo.png and b/logo.png differ",
  "diff --git a/.env.local b/.env.local",
  "--- a/.env.local",
  "+++ b/.env.local",
  "@@ -1 +1 @@",
  "-TOKEN=old",
  "+TOKEN=new",
  "",
].join("\n");

test("each file of a diff is read with its paths, a space in one among them, kind, counts, and hunks, a binary one and a secret one left out by name", () => {
  assert.deepEqual(checkoutDiffFiles(DIFF), {
    truncated: false,
    files: [
      {
        path: "src/invite.ts",
        previousPath: null,
        status: CHANGED_FILE_STATUS.MODIFIED,
        additions: 3,
        deletions: 2,
        patch: [
          "@@ -1,3 +1,3 @@",
          " const kept = 1;",
          "-const ttl = 7;",
          "+const ttl = 14;",
          "@@ -9,2 +9,3 @@",
          "--- a line that opens with two dashes",
          "+++ a line that opens with two pluses",
          "+const resend = true;",
        ].join("\n"),
        omitted: null,
      },
      {
        path: "src/new.ts",
        previousPath: null,
        status: CHANGED_FILE_STATUS.ADDED,
        additions: 1,
        deletions: 0,
        patch: "@@ -0,0 +1 @@\n+export const fresh = 1;\n\\ No newline at end of file",
        omitted: null,
      },
      {
        path: "src/old.ts",
        previousPath: null,
        status: CHANGED_FILE_STATUS.DELETED,
        additions: 0,
        deletions: 1,
        patch: "@@ -1 +0,0 @@\n-gone",
        omitted: null,
      },
      {
        path: "src/my file.ts",
        previousPath: null,
        status: CHANGED_FILE_STATUS.MODIFIED,
        additions: 1,
        deletions: 1,
        patch: "@@ -1 +1 @@\n-old\n+new",
        omitted: null,
      },
      {
        path: "src/b.ts",
        previousPath: "src/a.ts",
        status: CHANGED_FILE_STATUS.RENAMED,
        additions: 0,
        deletions: 0,
        patch: "",
        omitted: null,
      },
      {
        path: "logo.png",
        previousPath: null,
        status: CHANGED_FILE_STATUS.MODIFIED,
        additions: 0,
        deletions: 0,
        patch: null,
        omitted: PATCH_OMITTED.BINARY,
      },
      {
        path: ".env.local",
        previousPath: null,
        status: CHANGED_FILE_STATUS.MODIFIED,
        additions: 1,
        deletions: 1,
        patch: null,
        omitted: PATCH_OMITTED.SECRET,
      },
    ],
  });
  assert.deepEqual(checkoutDiffFiles(""), { files: [], truncated: false });
});

test("a file whose patch runs past the diff's byte bound is still listed, its patch left out as too large", () => {
  const header = [
    "diff --git a/data/fixture.json b/data/fixture.json",
    "new file mode 100644",
    "index 0000000..1234567",
    "--- /dev/null",
    "+++ b/data/fixture.json",
    "@@ -0,0 +1,5000 @@",
    "",
  ].join("\n");

  const output = `${header}${`+${"x".repeat(1023)}\n`.repeat(5000)}`.slice(
    0,
    CHECKOUT_DIFF_BOUNDS.MAX_BYTES,
  );

  const read = checkoutDiffFiles(output);

  assert.deepEqual(
    {
      truncated: read.truncated,
      files: read.files.map(({ path, status, patch, omitted }) => ({
        path,
        status,
        patch,
        omitted,
      })),
    },
    {
      truncated: true,
      files: [
        {
          path: "data/fixture.json",
          status: CHANGED_FILE_STATUS.ADDED,
          patch: null,
          omitted: PATCH_OMITTED.TOO_LARGE,
        },
      ],
    },
  );
});

const CUT_AFTER_BIG_FILE = [
  "diff --git a/data/big.json b/data/big.json",
  "new file mode 100644",
  "index 0000000..1234567",
  "--- /dev/null",
  "+++ b/data/big.json",
  "@@ -0,0 +1,5000 @@",
  "",
].join("\n");

test.each([
  {
    cut: "inside its +++ line",
    next: [
      "diff --git a/data/fixture.json b/data/fixture.json",
      "new file mode 100644",
      "index 0000000..7654321",
      "--- /dev/null",
      "+++ b/data/fi",
    ],
    listed: { path: "data/fixture.json", previousPath: null, additions: 0 },
  },
  {
    cut: "inside its rename to line, its two paths of different lengths",
    next: [
      "diff --git a/fixture.json b/data/moved/fixture.json",
      "similarity index 90%",
      "rename from fixture.json",
      "rename to data/mo",
    ],
    listed: { path: "data/moved/fixture.json", previousPath: "fixture.json", additions: 0 },
  },
  {
    cut: "right after a line break",
    next: [
      "diff --git a/data/fixture.json b/data/fixture.json",
      "--- a/data/fixture.json",
      "+++ b/data/fixture.json",
      "@@ -1 +1,2 @@",
      "+kept",
      "",
    ],
    listed: { path: "data/fixture.json", previousPath: null, additions: 1 },
  },
  {
    cut: "right after its header line, which alone cannot name a renamed file",
    next: ["diff --git a/fixture.json b/data/moved/fixture.json", ""],
    listed: null,
  },
])("a diff cut $cut lists the cut file by its whole lines", ({ next, listed }) => {
  const tail = next.join("\n");
  const length = CHECKOUT_DIFF_BOUNDS.MAX_BYTES - CUT_AFTER_BIG_FILE.length - tail.length - 1;
  const read = checkoutDiffFiles(`${CUT_AFTER_BIG_FILE}${"+".padEnd(length, "x")}\n${tail}`);

  assert.deepEqual(
    read.files.map(({ path, previousPath, additions, omitted }) => ({
      path,
      previousPath,
      additions,
      omitted,
    })),
    [
      { path: "data/big.json", previousPath: null, additions: 1, omitted: PATCH_OMITTED.TOO_LARGE },
      ...(listed === null ? [] : [{ ...listed, omitted: PATCH_OMITTED.TOO_LARGE }]),
    ],
  );
});
