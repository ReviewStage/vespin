import { describe, expect, it } from "vitest";
import { wordChanges } from "./description-diff.js";
import { versionDiff } from "./description-version-diff.js";

const SAME = { added: false, removed: false } as const;
const ADDED = { added: true, removed: false } as const;
const REMOVED = { added: false, removed: true } as const;

describe("wordChanges", () => {
  it("shows a rewrite as the old words above the new, never interleaved", () => {
    const old = "Thanks, having her real notes helps a lot. I'm testing with this text now.";
    const next = "Found it and fixed it. The last update shipped only half the change.";

    expect(wordChanges(old, next)).toEqual([
      { words: `${old}\n`, ...REMOVED },
      { words: next, ...ADDED },
    ]);
  });

  it("marks only the words a small tweak changed", () => {
    expect(
      wordChanges(
        "The deploy finishes at 5pm today, so expect a short outage.",
        "The deploy now finishes at 6pm today, so expect a short outage.",
      ),
    ).toEqual([
      { words: "The deploy ", ...SAME },
      { words: "now ", ...ADDED },
      { words: "finishes at ", ...SAME },
      { words: "5pm", ...REMOVED },
      { words: "6pm", ...ADDED },
      { words: " today, so expect a short outage.", ...SAME },
    ]);
  });

  it("keeps unchanged lines whole and diffs each changed line on its own", () => {
    expect(
      wordChanges(
        "Line one\nLine two is here\nLine three\n",
        "Line one\nLine 2 is here\nSomething else entirely now\n",
      ),
    ).toEqual([
      { words: "Line one\nLine ", ...SAME },
      { words: "two", ...REMOVED },
      { words: "2", ...ADDED },
      { words: " is here\n", ...SAME },
      { words: "Line three\n", ...REMOVED },
      { words: "Something else entirely now\n", ...ADDED },
    ]);
  });

  it("keeps an unterminated last line whole when a line is appended after it", () => {
    expect(wordChanges("short", "short\nThis is a very long distinct line")).toEqual([
      { words: "short", ...SAME },
      { words: "\nThis is a very long distinct line", ...ADDED },
    ]);
  });
});

describe("versionDiff", () => {
  it("parts a rewritten paragraph from an ordered list that replaces it", () => {
    const diff = versionDiff(
      { body: "## Steps\nWidgets", assumptions: [] },
      { body: "## Steps\n3. Start the service", assumptions: [] },
    );

    expect(diff.units[0]?.words).toBe("## Steps\nWidgets\n\n3. Start the service");
  });
});
