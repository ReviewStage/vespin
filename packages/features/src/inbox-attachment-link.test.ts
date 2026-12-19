import { describe, expect, it } from "vitest";
import {
  inboxSandboxPicturePaths,
  unclosedPictureEmbeds,
  withoutSandboxPictures,
} from "./inbox-attachment-link.js";

const ID = "5690ef21-3c4d-4e5f-8a9b-0c1d2e3f4a5b";

describe("inboxSandboxPicturePaths", () => {
  it.each([
    {
      case: "balanced brackets in the alt text",
      written: `![Option 1: [face] Author · Place [ws tile]](${ID} "Chip and hover card")`,
      paths: [ID],
    },
    {
      case: "brackets nested inside the alt text's brackets",
      written: "![Outer [inner [deepest]] end](/tmp/shared/a.png)",
      paths: ["/tmp/shared/a.png"],
    },
    {
      case: "escaped brackets in the alt text",
      written: String.raw`![Escaped \[ and \] alone](/tmp/shared/b.png)`,
      paths: ["/tmp/shared/b.png"],
    },
    {
      case: "several pictures with bracketed alt text on one line",
      written: `![One [a]](${ID}) ![Two [b] [c]](/tmp/shared/c.png)`,
      paths: [ID, "/tmp/shared/c.png"],
    },
    {
      case: "a picture after an opener in inline code",
      written: "`![example` ![preview](/tmp/shared/plot.png) text](/other.png)",
      paths: ["/tmp/shared/plot.png"],
    },
    {
      case: "a picture whose closing parenthesis stands on the next line",
      written: "![diagram](shots/plan.png\n)",
      paths: ["shots/plan.png"],
    },
    {
      case: "a picture with a parenthesized title",
      written: "![diagram](shots/plan.png (The plan))",
      paths: ["shots/plan.png"],
    },
    {
      case: "no picture where its destination's parenthesis never closes",
      written: "See ![diagram](shots/missing.png and the notes ![plan](shots/plan.png)",
      paths: ["shots/plan.png"],
    },
    {
      case: "no picture where the alt text's brackets never close",
      written: "![Open [bracket](/tmp/shared/d.png)",
      paths: [],
    },
  ])("finds $case", ({ written, paths }) => {
    expect(inboxSandboxPicturePaths(written)).toEqual(paths);
  });
});

describe("unclosedPictureEmbeds", () => {
  it.each([
    {
      case: "a caption holding an unescaped double quote",
      written: `Before:\n![](${ID} "Typing "merge", the list stays")\nAfter.`,
      unclosed: [`![](${ID} "Typing "merge", the list stays")`],
    },
    {
      case: "nothing where the caption escapes its quotes or uses single ones",
      written: `![](${ID} "Typing \\"merge\\"") ![](${ID} "Typing 'merge'")`,
      unclosed: [],
    },
    {
      case: "nothing for an opener written inside a closed picture's caption",
      written: `![](${ID} "Write ![](missing to draw one")`,
      unclosed: [],
    },
    {
      case: "nothing for an opener in inline code",
      written: 'Write `![alt](path "a "b")` to draw one.',
      unclosed: [],
    },
    {
      case: "at most as many as asked",
      written: '![a](x "1 "2")\n![b](y "1 "2")\n![c](z "1 "2")',
      unclosed: ['![a](x "1 "2")', '![b](y "1 "2")'],
    },
  ])("finds $case", ({ written, unclosed }) => {
    expect(unclosedPictureEmbeds(written, 2)).toEqual(unclosed);
  });
});

describe("withoutSandboxPictures", () => {
  it("cuts a picture whose alt text holds balanced brackets", () => {
    const written = `Pick one:\n\n![Option 1: [face] Author · Place [ws tile]](${ID} "Chip")\n\nThanks.`;

    expect(withoutSandboxPictures(written, (path) => path === ID)).toBe("Pick one:\n\n\n\nThanks.");
  });

  it("cuts a picture whose title is in parentheses and whose parenthesis closes on the next line", () => {
    const written = "Before.\n\n![Plan](shots/plan.png (The plan)\n)\n\nAfter.";
    expect(withoutSandboxPictures(written, (path) => path === "shots/plan.png")).toBe(
      "Before.\n\n\n\nAfter.",
    );
  });
});
