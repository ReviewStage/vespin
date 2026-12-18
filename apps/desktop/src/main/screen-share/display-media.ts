import {
  SHARE_PICK_SOURCE_KIND,
  SHARE_PICKER_BOUNDS,
  type SharePickSource,
  VOICE_BOUNDS,
} from "@repo/features/voice-wire";
import type { ListedSource, SharePicking } from "@repo/host/share-picking";
import {
  BrowserWindow,
  type DesktopCapturerSource,
  desktopCapturer,
  type NativeImage,
  type Session,
  type Streams,
  type Video,
  type WebContents,
  webContents,
} from "electron";

const THUMBNAIL_SIZE = { width: 480, height: 300 } as const;

const ICON_EDGE = 32;

const WINDOW_SOURCE = "window";

const OWN_PROCESS_SOURCE = ":1";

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

function pickerImageOf(image: NativeImage | null): string | undefined {
  if (image === null || image.isEmpty()) return undefined;
  const drawn = image.toDataURL();

  return drawn.length > SHARE_PICKER_BOUNDS.MAX_IMAGE_CHARS ? undefined : drawn;
}

export function pickerThumbnailOf(image: NativeImage): string | undefined {
  return pickerImageOf(image.resize({ width: THUMBNAIL_SIZE.width, quality: "best" }));
}

function shownSource(
  source: DesktopCapturerSource,
  owners: ReadonlyMap<number, string>,
): SharePickSource {
  const number = windowNumberOf(source.id);
  const thumbnail = pickerImageOf(source.thumbnail);

  const icon =
    number === undefined || source.appIcon === null
      ? undefined
      : pickerImageOf(source.appIcon.resize({ width: ICON_EDGE, quality: "best" }));

  const name = number === undefined ? source.name : (owners.get(number) ?? UNNAMED_WINDOW);

  return {
    id: source.id,
    kind: number === undefined ? SHARE_PICK_SOURCE_KIND.DISPLAY : SHARE_PICK_SOURCE_KIND.WINDOW,
    name: name.slice(0, VOICE_BOUNDS.MAX_CARD_CHARS),
    ...(thumbnail === undefined ? undefined : { thumbnail }),
    ...(icon === undefined ? undefined : { icon }),
  };
}

export async function listShareSources(
  owners: WindowOwners,
): Promise<readonly ListedSource<CapturedSource>[]> {
  const sources = await desktopCapturer.getSources({
    types: ["window", "screen"],
    thumbnailSize: THUMBNAIL_SIZE,
    fetchWindowIcons: true,
  });

  const own = ownWindowNumbers();

  const theirs = sources
    .filter((source) => {
      const number = windowNumberOf(source.id);

      return number === undefined || !(own.has(number) || source.id.endsWith(OWN_PROCESS_SOURCE));
    })
    .slice(0, SHARE_PICKER_BOUNDS.MAX_SOURCES);

  const named = await owners(
    theirs.flatMap((source) => {
      const number = windowNumberOf(source.id);

      return number === undefined ? [] : [number];
    }),
  ).catch(() => new Map<number, string>());

  return theirs.map((source) => ({ source, shown: shownSource(source, named) }));
}

function answerWithNoStream(answer: (streams: Streams) => void): void {
  // SAFETY: Electron reads an answer handed no streams as a capture that failed, which its typings leave out.
  const empty = answer as () => void;
  empty();
}

export interface DisplayMediaAnswer {
  readonly systemPicker: boolean;
  readonly ownPanel: (page: WebContents) => boolean;
  readonly live: (page: WebContents) => boolean;
  readonly picking: SharePicking<WebContents, CapturedSource>;
}

export function answerDisplayMedia(session: Session, door: DisplayMediaAnswer): void {
  session.setDisplayMediaRequestHandler(
    (request, answer) => {
      const { frame } = request;
      const page = frame === null ? undefined : webContents.fromFrame(frame);

      const asked =
        page !== undefined &&
        frame?.parent === null &&
        request.videoRequested &&
        door.ownPanel(page) &&
        door.live(page);

      const source = asked ? door.picking.take(page) : undefined;

      if (source === undefined) {
        answerWithNoStream(answer);

        return;
      }

      answer({ video: source });
    },
    { useSystemPicker: door.systemPicker },
  );
}
