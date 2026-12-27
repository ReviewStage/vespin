import { SHARE_PICK_SOURCE_KIND } from "@repo/features/voice-wire";
import type { ListedSource } from "@repo/host/share-picking";
import type { CapturedSource } from "./display-media";

const FIXTURE_SOURCES = [
  { id: "window:fixture-safari", kind: SHARE_PICK_SOURCE_KIND.WINDOW, name: "Safari" },
  { id: "window:fixture-notes", kind: SHARE_PICK_SOURCE_KIND.WINDOW, name: "Notes" },
  { id: "window:fixture-preview", kind: SHARE_PICK_SOURCE_KIND.WINDOW, name: "Preview" },
  { id: "screen:fixture-display", kind: SHARE_PICK_SOURCE_KIND.DISPLAY, name: "Entire Screen" },
] as const;

export const FIXTURE_SHARE_SOURCES: readonly ListedSource<CapturedSource>[] = FIXTURE_SOURCES.map(
  (shown) => ({ source: { id: shown.id, name: shown.name }, shown }),
);
