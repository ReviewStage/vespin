import { describe, expect, it } from "vitest";
import {
  chipMoves,
  composerThumbnails,
  composerVideos,
  createPicturePathCache,
  localFileAddress,
  NO_CHIPS_SEEN,
  reservedPictures,
} from "./picture-chips.js";

const BEFORE = "It goes against desktop ";

const TYPED = "It goes against desktop [Picture 1] when";

function readingFirst(words: string) {
  const pending = reservedPictures([], ["pasted"]);

  return chipMoves(words, { attached: [], pending }, NO_CHIPS_SEEN).seen;
}

describe("chipMoves", () => {
  it("places a pasted picture's chip at the paste, so words typed while it reads go after it", () => {
    const pending = reservedPictures([], ["pasted"]);
    const pasted = chipMoves(BEFORE, { attached: [], pending }, NO_CHIPS_SEEN);
    const typing = chipMoves(TYPED, { attached: [], pending }, pasted.seen);

    const read = chipMoves(
      TYPED,
      { attached: [{ id: "pasted", name: "Picture 1" }], pending: [] },
      typing.seen,
    );

    expect(pasted.place).toEqual(["Picture 1"]);
    expect(read).toMatchObject({ place: [], detach: [], words: undefined });
  });

  it.each([
    [TYPED, "It goes against desktop when"],
    ["hello[Picture 1] world", "hello world"],
    ["`[Picture 1]` see [Picture 1] here", "`[Picture 1]` see here"],
  ])("takes a refused picture's chip out of %j and leaves the words around it", (words, kept) => {
    expect(chipMoves(words, { attached: [], pending: [] }, readingFirst(words)).words).toBe(kept);
  });

  it("takes out a chip that lands after its file was let go", () => {
    const placed = readingFirst("");
    const attached = [{ id: "clip", name: "clip.mp4" }];
    const read = chipMoves("", { attached, pending: [] }, placed);
    const landed = chipMoves("[Picture 1] [File: clip.mp4]", { attached }, read.seen);

    expect(read.place).toEqual(["clip.mp4"]);
    expect(landed.words).toBe("[File: clip.mp4]");
  });

  it("places a new picture's chip once a refused one is taken out", () => {
    const next = [{ id: "next", name: "Picture 2" }];
    const refused = chipMoves(TYPED, { attached: [], pending: next }, readingFirst(TYPED));
    const after = chipMoves(refused.words ?? "", { attached: [], pending: next }, refused.seen);

    expect(after.place).toEqual(["Picture 2"]);
  });

  it("keeps the same seen state with no moves when no pictures are held or pending", () => {
    const longText = "Typing a long message without any attached pictures. ".repeat(50);
    const result = chipMoves(longText, { attached: [] }, NO_CHIPS_SEEN);

    expect(result.seen).toBe(NO_CHIPS_SEEN);
    expect(result).toMatchObject({ detach: [], place: [], words: undefined });
  });
});

describe("reservedPictures", () => {
  it("keeps a file's own name and numbers only the pictures around it", () => {
    const reserved = reservedPictures(["Picture 1"], ["a", "b", "c"], undefined, [
      undefined,
      "clip.mp4",
      undefined,
    ]);

    expect(reserved.map(({ name }) => name)).toEqual(["Picture 2", "clip.mp4", "Picture 3"]);
  });
});

describe("composerThumbnails", () => {
  it("shows pending and attached local file thumbnails immediately without waiting for disk rewrites", () => {
    const pending = reservedPictures(
      [],
      ["p1", "p2"],
      ["file:///tmp/picked-1.heic", "file:///tmp/pasted-2.png"],
    );

    expect(pending).toEqual([
      { id: "p1", name: "Picture 1", address: "file:///tmp/picked-1.heic" },
      { id: "p2", name: "Picture 2", address: "file:///tmp/pasted-2.png" },
    ]);

    const thumbnails = composerThumbnails({
      attached: [{ id: "a1", name: "Picture 3", address: "file:///cache/saved-3.jpg" }],
      pending,
    });

    expect(thumbnails).toEqual(
      new Map([
        ["Picture 1", "file:///tmp/picked-1.heic"],
        ["Picture 2", "file:///tmp/pasted-2.png"],
        ["Picture 3", "file:///cache/saved-3.jpg"],
      ]),
    );
  });

  it("falls back to written cache files for data URI attachments and keeps edited-message thumbnails", () => {
    const dataUri = "data:image/jpeg;base64,abc";

    const thumbnails = composerThumbnails({
      attached: [
        { id: "a1", name: "Picture 2", address: dataUri },
        { id: "a2", name: "Picture 3", address: "data:image/png;base64,pending" },
      ],
      written: new Map([["a1", { address: dataUri, file: "file:///cache/held-2.jpg" }]]),
      kept: new Map([
        ["Picture 1", "file:///cache/transcript-1.jpg"],
        ["Picture 2", "file:///cache/old-2.jpg"],
      ]),
    });

    expect(thumbnails).toEqual(
      new Map([
        ["Picture 1", "file:///cache/transcript-1.jpg"],
        ["Picture 2", "file:///cache/held-2.jpg"],
      ]),
    );
  });

  it("only treats file:// URIs as direct local file addresses", () => {
    expect(localFileAddress("file:///tmp/a.jpg")).toBe("file:///tmp/a.jpg");
    expect(localFileAddress("data:image/jpeg;base64,abc")).toBeUndefined();
    expect(localFileAddress("https://example.com/pictures/1")).toBeUndefined();
    expect(localFileAddress(undefined)).toBeUndefined();
  });
});

describe("composerVideos", () => {
  it("names a video's written file and never lists it as a picture", () => {
    const video = "data:video/mp4;base64,abc";

    const attached = [
      { id: "v1", name: "clip.mp4", video },
      { id: "v2", name: "unwritten.mp4", video },
      { id: "v3", name: "replaced.mp4", video },
      { id: "p1", name: "Picture 1", address: "data:image/png;base64,abc" },
    ];

    const written = new Map([
      ["v1", { address: video, file: "file:///cache/held-1.mp4" }],
      ["v3", { address: "data:video/mp4;base64,old", file: "file:///cache/held-3.mp4" }],
      ["p1", { address: "data:image/png;base64,abc", file: "file:///cache/held-p.png" }],
    ]);

    expect(composerVideos(attached, written)).toEqual(
      new Map([["clip.mp4", "file:///cache/held-1.mp4"]]),
    );
    expect(composerThumbnails({ attached, written })).toEqual(
      new Map([["Picture 1", "file:///cache/held-p.png"]]),
    );
  });
});

describe("createPicturePathCache", () => {
  it("caches resolved paths with LRU eviction and clears on sign-out", () => {
    const cache = createPicturePathCache(2);
    cache.set("https://vespin.dev/p/1", "file:///cache/1.jpg");
    cache.set("https://vespin.dev/p/2", "file:///cache/2.jpg");

    expect(cache.get("https://vespin.dev/p/1")).toBe("file:///cache/1.jpg");

    cache.set("https://vespin.dev/p/3", "file:///cache/3.jpg");

    expect(cache.get("https://vespin.dev/p/2")).toBeUndefined();
    expect(cache.get("https://vespin.dev/p/1")).toBe("file:///cache/1.jpg");
    expect(cache.get("https://vespin.dev/p/3")).toBe("file:///cache/3.jpg");

    cache.delete("https://vespin.dev/p/3");
    expect(cache.get("https://vespin.dev/p/3")).toBeUndefined();

    cache.clear();
    expect(cache.get("https://vespin.dev/p/1")).toBeUndefined();
  });
});
