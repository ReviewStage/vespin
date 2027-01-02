import { ATTACHMENT_REFUSAL_REASON } from "@repo/features/attachment-bounds";
import { expect, it, vi } from "vitest";
import { type PickedVideo, readPickedBytes, readPickedVideo } from "./picked-file.js";

const MAX_BYTES = 3_000_000;

function containerOf(brand: string): string {
  return btoa(`\0\0\0\x14ftyp${brand}\0\0\0\0`);
}

function video(overrides: Partial<PickedVideo> = {}): PickedVideo {
  return {
    name: "IMG_0042.mp4",
    mimeType: "video/mp4",
    size: MAX_BYTES,
    base64: async () => containerOf("mp42"),
    ...overrides,
  };
}

it("reads a video that just fits as a playable MP4 under its own name", async () => {
  expect(await readPickedVideo(video(), MAX_BYTES)).toEqual({
    data: containerOf("mp42"),
    mediaType: "video/mp4",
    name: "IMG_0042.mp4",
  });
});

it.each([
  { kind: "a QuickTime recording", data: containerOf("qt  "), mediaType: "video/mp4" },
  {
    kind: "an unknown container",
    data: btoa("not a video at all"),
    mediaType: "application/octet-stream",
  },
])("types $kind by its bytes", async ({ data, mediaType }) => {
  const picked = video({ mimeType: "video/quicktime", base64: async () => data });

  expect(await readPickedVideo(picked, MAX_BYTES)).toMatchObject({ mediaType });
});

it("refuses a video over the limit by name without reading its bytes", async () => {
  const base64 = vi.fn(async () => containerOf("mp42"));

  expect(await readPickedVideo(video({ size: MAX_BYTES + 1, base64 }), MAX_BYTES)).toEqual({
    refusal: "IMG_0042.mp4 is too large to attach.",
    reason: ATTACHMENT_REFUSAL_REASON.TOO_LARGE,
  });
  expect(base64).not.toHaveBeenCalled();
});

it("refuses a chosen file over the limit by name", async () => {
  const chosen = { name: "Report.pdf", size: MAX_BYTES + 1, base64: async () => btoa("%PDF-") };

  expect(await readPickedBytes(chosen, MAX_BYTES)).toEqual({
    refusal: "Report.pdf is too large to attach.",
    reason: ATTACHMENT_REFUSAL_REASON.TOO_LARGE,
  });
});

it("says a video couldn't be read when its file is empty or its read fails", async () => {
  const reported = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const lost = new Error("The file is gone.");
  const failing = video({ name: undefined, base64: () => Promise.reject(lost) });

  expect(await readPickedVideo(video({ size: 0 }), MAX_BYTES)).toEqual({
    refusal: "IMG_0042.mp4 couldn't be read.",
    reason: ATTACHMENT_REFUSAL_REASON.UNREADABLE,
  });
  expect(await readPickedVideo(failing, MAX_BYTES)).toEqual({
    refusal: "The video couldn't be read.",
    reason: ATTACHMENT_REFUSAL_REASON.UNREADABLE,
  });
  expect(reported).toHaveBeenCalledWith("A picked file was not read.", lost);
  reported.mockRestore();
});
