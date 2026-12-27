import { SHARE_PICK_SOURCE_KIND, type SharePickSource } from "@repo/features/voice-wire";
import type { ListedSource, SharePicking } from "@repo/host/share-picking";
import {
  BrowserWindow,
  type DesktopCapturerSource,
  desktopCapturer,
  type Session,
  type Streams,
  type Video,
  type WebContents,
  webContents,
} from "electron";

const THUMBNAIL_SIZE = { width: 480, height: 300 } as const;

const WINDOW_SOURCE = "window";

const UNNAMED_WINDOW = "Window";

export type CapturedSource = Video;

export type WindowOwners = (windows: readonly number[]) => Promise<ReadonlyMap<number, string>>;

function windowNumberOf(sourceId: string): number | undefined {
  const [kind, number] = sourceId.split(":");

  if (kind !== WINDOW_SOURCE) return undefined;
  const parsed = Number(number);

  return Number.isSafeInteger(parsed) ? parsed : undefined;
}

function ownWindowNumbers(): ReadonlySet<number> {
  return new Set(
    BrowserWindow.getAllWindows().flatMap((window) => {
      const number = windowNumberOf(window.getMediaSourceId());

      return number === undefined ? [] : [number];
    }),
  );
}

function shownSource(
  source: DesktopCapturerSource,
  owners: ReadonlyMap<number, string>,
): SharePickSource {
  const number = windowNumberOf(source.id);

  return {
    id: source.id,
    kind: number === undefined ? SHARE_PICK_SOURCE_KIND.DISPLAY : SHARE_PICK_SOURCE_KIND.WINDOW,
    name: number === undefined ? source.name : (owners.get(number) ?? UNNAMED_WINDOW),
    ...(source.thumbnail.isEmpty() ? undefined : { thumbnail: source.thumbnail.toDataURL() }),
  };
}

export async function listShareSources(
  owners: WindowOwners,
): Promise<readonly ListedSource<CapturedSource>[]> {
  const sources = await desktopCapturer.getSources({
    types: ["window", "screen"],
    thumbnailSize: THUMBNAIL_SIZE,
  });

  const own = ownWindowNumbers();

  const theirs = sources.filter((source) => {
    const number = windowNumberOf(source.id);

    return number === undefined || !own.has(number);
  });

  const named = await owners(
    theirs.flatMap((source) => {
      const number = windowNumberOf(source.id);

      return number === undefined ? [] : [number];
    }),
  );

  return theirs.map((source) => ({ source, shown: shownSource(source, named) }));
}

function answerWithNoStream(answer: (streams: Streams) => void): void {
  // SAFETY: Electron reads an answer handed no streams as a capture that failed, which its typings leave out.
  const empty = answer as () => void;
  empty();
}

export function answerDisplayMedia(
  session: Session,
  systemPicker: boolean,
  picking: SharePicking<WebContents, CapturedSource>,
): void {
  session.setDisplayMediaRequestHandler(
    ({ frame }, answer) => {
      const page = frame === null ? undefined : webContents.fromFrame(frame);
      const source = page === undefined ? undefined : picking.take(page);

      if (source === undefined) {
        answerWithNoStream(answer);

        return;
      }

      answer({ video: source });
    },
    { useSystemPicker: systemPicker },
  );
}
