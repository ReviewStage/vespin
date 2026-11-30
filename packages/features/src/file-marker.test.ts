/**
 * file-marker.test.ts -- a person's pictures each named and marked as a picture, so every surface draws each as its chip.
 */

import { describe, expect, it } from "vitest";
import { markedPictures } from "./file-marker.js";

interface File {
  readonly name: string;
  readonly mediaType: string;
}

const PNG = "image/png";
const PDF = "application/pdf";

const OF = {
  nameOf: (file: File) => file.name,
  isPicture: (file: File) => file.mediaType.startsWith("image/"),
  renamed: (file: File, name: string) => ({ ...file, name }),
};

describe("markedPictures", () => {
  it.each([
    {
      kind: "a Slack message's picture, which no marker names, is marked at the start of its words",
      words: "Why is this red?",
      files: [{ name: "image.png", mediaType: PNG }],
      marked: "[Picture 1] Why is this red?",
      names: ["Picture 1"],
    },
    {
      kind: "a picture no marker names keeps its own file's name, as the box would attach it",
      words: "Look at this.",
      files: [{ name: "invite-preview.png", mediaType: PNG }],
      marked: "[File: invite-preview.png] Look at this.",
      names: ["invite-preview.png"],
    },
    {
      kind: "two such pictures of one name each keep a name of their own",
      words: "",
      files: [
        { name: "mockup.png", mediaType: PNG },
        { name: "mockup.png", mediaType: PNG },
      ],
      marked: "[File: mockup.png] [File: mockup 2.png]",
      names: ["mockup.png", "mockup 2.png"],
    },
    {
      kind: "a picture of a name another file holds takes one of its own",
      words: "",
      files: [
        { name: "scan", mediaType: PDF },
        { name: "scan", mediaType: PNG },
      ],
      marked: "[File: scan 2]",
      names: ["scan", "scan 2"],
    },
    {
      kind: "words opening on a link's definition stand on a line after the markers",
      words: "[guide]: /guide\n\nRead [guide].",
      files: [{ name: "image.png", mediaType: PNG }],
      marked: "[Picture 1]\n\n[guide]: /guide\n\nRead [guide].",
      names: ["Picture 1"],
    },
    {
      kind: "a line of a picture alone is its marker alone",
      words: "",
      files: [{ name: "Picture 1", mediaType: PNG }],
      marked: "[Picture 1]",
      names: ["Picture 1"],
    },
    {
      kind: "a picture the box named by its own name stands where its marker does, as named",
      words: "See [File: mockup.png] beside [File: spec.pdf].",
      files: [
        { name: "mockup.png", mediaType: PNG },
        { name: "spec.pdf", mediaType: PDF },
      ],
      marked: "See [File: mockup.png] beside [File: spec.pdf].",
      names: ["mockup.png", "spec.pdf"],
    },
    {
      kind: "a picture already marked as a picture stands as written",
      words: "[Picture 1] why aren't we showing who reacted?",
      files: [{ name: "Picture 1", mediaType: PNG }],
      marked: "[Picture 1] why aren't we showing who reacted?",
      names: ["Picture 1"],
    },
    {
      kind: "two pictures of one name each take a marker of their own, numbered past the words'",
      words: "[Picture 1] and these",
      files: [
        { name: "Picture 1", mediaType: PNG },
        { name: "image.png", mediaType: PNG },
        { name: "image.png", mediaType: PNG },
      ],
      marked: "[Picture 2] [Picture 3] [Picture 1] and these",
      names: ["Picture 1", "Picture 2", "Picture 3"],
    },
    {
      kind: "a second picture of a name its marker already named takes a marker of its own",
      words: "Compare [File: image.png] and [File: image.png].",
      files: [
        { name: "image.png", mediaType: PNG },
        { name: "image.png", mediaType: PNG },
      ],
      marked: "[Picture 1] Compare [File: image.png] and [File: image.png].",
      names: ["image.png", "Picture 1"],
    },
    {
      kind: "words opening on indented code stand on a line after the markers",
      words: "    const x = 1;",
      files: [{ name: "image.png", mediaType: PNG }],
      marked: "[Picture 1]\n\n    const x = 1;",
      names: ["Picture 1"],
    },
    {
      kind: "words opening on a block stand on a line after the markers",
      words: "# The dialog\nIt says nothing.",
      files: [{ name: "image.png", mediaType: PNG }],
      marked: "[Picture 1]\n\n# The dialog\nIt says nothing.",
      names: ["Picture 1"],
    },
  ])("$kind", ({ words, files, marked, names }) => {
    const answer = markedPictures(words, files, OF);

    expect(answer.words).toBe(marked);
    expect(answer.files.map((file) => file.name)).toEqual(names);
  });
});
