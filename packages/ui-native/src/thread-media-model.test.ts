import { expect, it } from "vitest";
import { markdownMedia } from "./markdown-media-model.js";
import {
  type ListedPicture,
  listedPictures,
  type MountedPicture,
  type ThreadMediaRow,
  threadPictures,
  VIEWED_KIND,
} from "./thread-media-model.js";

const AT = Date.UTC(2026, 11, 31, 16);

function picture(name: string): ListedPicture {
  return {
    kind: VIEWED_KIND.PICTURE,
    source: `https://pictures.test/${name}`,
    headers: undefined,
    title: name,
    subtitle: undefined,
    caption: undefined,
  };
}

function mountedAt(row: string | undefined, name: string, x: number, y: number): MountedPicture {
  return { row, picture: picture(name), place: { x, y, width: 80, height: 80 } };
}

function rowOf(key: string, ...names: readonly string[]): ThreadMediaRow {
  return { key, media: () => names.map(picture) };
}

function titles(shown: ReturnType<typeof threadPictures>): readonly string[] {
  return shown.pictures.map(({ title }) => title);
}

it("lists the whole thread in message order, drawn or not, and opens at the pressed one", () => {
  const rows = [rowOf("m1", "a", "b"), rowOf("m2"), rowOf("m3", "c", "d"), rowOf("m4", "e")];
  const pressed = mountedAt("m3", "d", 90, 300);

  const shown = threadPictures(rows, [pressed, mountedAt("m3", "c", 0, 300)], pressed, 4);

  expect(titles(shown)).toEqual(["a", "b", "c", "d", "e"]);
  expect(shown.index).toBe(3);
  expect(shown.pictures.map(({ startSeconds }) => startSeconds)).toEqual([
    undefined,
    undefined,
    undefined,
    4,
    undefined,
  ]);
  expect(shown.pictures[3]?.place).toEqual(pressed.place);
  expect(shown.pictures[0]?.place).toEqual({ x: 0, y: 0, width: 0, height: 0 });
});

it("opens the pressed copy of a picture sent more than once", () => {
  const rows = [rowOf("m1", "same"), rowOf("m2", "same", "same"), rowOf("m3", "same")];
  const first = mountedAt("m2", "same", 0, 200);
  const second = mountedAt("m2", "same", 90, 200);
  const last = mountedAt("m3", "same", 0, 400);
  const mounted = [last, second, first];

  expect(threadPictures(rows, mounted, first).index).toBe(1);
  expect(threadPictures(rows, mounted, second).index).toBe(2);
  expect(threadPictures(rows, mounted, last).index).toBe(3);
});

it("keeps message order when a reused row still measures at its old place", () => {
  const pressed = mountedAt("m1", "a", 0, 500);

  const shown = threadPictures(
    [rowOf("m1", "a"), rowOf("m2", "b")],
    [mountedAt("m2", "b", 0, 100), pressed],
    pressed,
  );

  expect(titles(shown)).toEqual(["a", "b"]);
  expect(shown.index).toBe(0);
});

it("puts a picture above the first message first", () => {
  const pressed = mountedAt("m1", "a", 0, 100);

  const shown = threadPictures(
    [rowOf("m1", "a")],
    [pressed, mountedAt(undefined, "head", 0, 700)],
    pressed,
  );

  expect(titles(shown)).toEqual(["head", "a"]);
  expect(shown.index).toBe(1);
});

it("orders pictures outside a thread by where they are drawn", () => {
  const pressed = mountedAt("b", "low", 0, 300);

  const shown = threadPictures(undefined, [pressed, mountedAt("a", "high", 0, 100)], pressed);

  expect(titles(shown)).toEqual(["high", "low"]);
  expect(shown.index).toBe(1);
});

it("lists a picture and a video with their sender, time, captions and headers", () => {
  const headers = { authorization: "fixture" };

  const listed = listedPictures(
    [
      {
        kind: VIEWED_KIND.PICTURE,
        source: { pictureId: "p1", peek: () => ({ uri: "https://pictures.test/p1", headers }) },
        name: "before.png",
        caption: "Before",
      },
      { kind: VIEWED_KIND.VIDEO, source: "https://pictures.test/clip", name: "Clip", caption: "" },
      { kind: VIEWED_KIND.PICTURE, source: "https://pictures.test/o", name: "", by: "Option A" },
      { kind: VIEWED_KIND.PICTURE, source: null, name: "failed.png" },
      { kind: VIEWED_KIND.PICTURE, source: undefined, name: "reading.png" },
    ],
    { by: "Ada", at: AT },
  );

  expect(listed.map(({ kind, title, caption }) => ({ kind, title, caption }))).toEqual([
    { kind: "picture", title: "Ada", caption: "Before" },
    { kind: "video", title: "Ada", caption: undefined },
    { kind: "picture", title: "Option A", caption: undefined },
  ]);
  expect(listed[0]?.headers).toBe(headers);
  expect(listed.every(({ subtitle }) => subtitle !== undefined)).toBe(true);
});

it("reads the pictures and videos written in a message in the order they stand", () => {
  const words = [
    "See ![one](https://pictures.test/one)",
    "",
    "- ![two](https://pictures.test/two 'Second')",
    "",
    "> ![](https://pictures.test/clip)",
    "",
    "![sound](https://pictures.test/sound)",
  ].join("\n");

  const media = markdownMedia(
    words,
    { repository: null },
    {
      videoAt: (written) =>
        written.endsWith("clip") || written.endsWith("sound")
          ? { source: written, label: "Recording", audio: written.endsWith("sound") }
          : undefined,
    },
  );

  expect(media.map(({ kind, name, caption }) => ({ kind, name, caption }))).toEqual([
    { kind: "picture", name: "one", caption: undefined },
    { kind: "picture", name: "two", caption: "Second" },
    { kind: "video", name: "Recording", caption: undefined },
  ]);
});

it("lists a video named in the words as a video", () => {
  const listed = markdownMedia(
    "See [File: clip.mp4]",
    { repository: null, typed: true, pictures: new Set(["clip.mp4"]) },
    { wordPicture: () => ({ source: "file:///cache/clip.mp4", video: true }) },
  );

  expect(listed).toEqual([
    { kind: VIEWED_KIND.VIDEO, source: "file:///cache/clip.mp4", name: "clip.mp4" },
  ]);
});
