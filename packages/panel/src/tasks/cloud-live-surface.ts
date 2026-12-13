import { chordIsWindows } from "@repo/features/browser-acts";
import type { BrowserLiveTarget } from "@repo/features/browser-live-acts";
import {
  BROWSER_LIVE_CLIENT,
  BROWSER_LIVE_KEY_ACTION,
  BROWSER_LIVE_MODIFIER,
  BROWSER_LIVE_MOUSE_ACTION,
  BROWSER_LIVE_MOUSE_BUTTON,
  type BrowserLivePickedElement,
} from "@repo/features/browser-live-wire";
import { surfaceKeepsPress } from "@repo/settings/shortcuts";
import {
  forkEffect,
  REMOTE_KEY_ACTION,
  REMOTE_POINTER_ACTION,
  type RemoteKey,
  type RemoteModifiers,
  type RemotePointer,
  type RemoteWheel,
} from "@repo/ui";
import { useCreateStore, useSelector } from "@tanstack/react-store";
import { Effect, Stream } from "effect";
import {
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { appPlatform } from "../app-platform.js";
import {
  type CloudBrowserFrame,
  type CloudBrowserInspected,
  type CloudBrowserLive,
  type CloudBrowserView,
  type CloudBrowserViewport,
  cloudBrowserLive,
  type InputMessage,
  OPENING_VIEW,
} from "./cloud-browser-live.js";

export const CLOUD_LIVE_CLASS = {
  STANDING:
    "cloud-browser-standing flex min-w-0 flex-none items-center gap-control-gap border-b border-border px-column-inset py-tight-gap",
  BODY: "browser-view-body cloud-browser-body items-center justify-center bg-ground",
  NOTICE:
    "cloud-browser-notice pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-control-gap *:pointer-events-auto",
} as const;

const TEXT_PIECE_CHARS = 4_096;

const MAX_WHEEL_DELTA = 10_000;

const PAGE_EDIT_KEYS: ReadonlySet<string> = new Set(["a", "c", "x", "z"]);

const BUTTON_OF = [
  BROWSER_LIVE_MOUSE_BUTTON.LEFT,
  BROWSER_LIVE_MOUSE_BUTTON.MIDDLE,
  BROWSER_LIVE_MOUSE_BUTTON.RIGHT,
] as const;

const MOUSE_ACTION = {
  [REMOTE_POINTER_ACTION.DOWN]: BROWSER_LIVE_MOUSE_ACTION.DOWN,
  [REMOTE_POINTER_ACTION.UP]: BROWSER_LIVE_MOUSE_ACTION.UP,
  [REMOTE_POINTER_ACTION.MOVE]: BROWSER_LIVE_MOUSE_ACTION.MOVE,
} as const;

const KEY_ACTION = {
  [REMOTE_KEY_ACTION.DOWN]: BROWSER_LIVE_KEY_ACTION.DOWN,
  [REMOTE_KEY_ACTION.UP]: BROWSER_LIVE_KEY_ACTION.UP,
} as const;

const UNHEARD = () => undefined;

function modifiersOf(held: RemoteModifiers): number {
  return (
    (held.alt ? BROWSER_LIVE_MODIFIER.ALT : 0) |
    (held.control ? BROWSER_LIVE_MODIFIER.CONTROL : 0) |
    (held.meta ? BROWSER_LIVE_MODIFIER.META : 0) |
    (held.shift ? BROWSER_LIVE_MODIFIER.SHIFT : 0)
  );
}

function fitted(body: CloudBrowserViewport, aspect: number | undefined): CloudBrowserViewport {
  if (aspect === undefined || body.width < 1 || body.height < 1) return body;
  const width = Math.min(body.width, body.height * aspect);

  return { width: Math.floor(width), height: Math.floor(width / aspect) };
}

function paint(canvas: HTMLCanvasElement | null, image: HTMLImageElement | undefined): void {
  if (canvas === null || image === undefined) return;
  canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
}

interface RemoteInput {
  readonly pointer: (input: RemotePointer) => void;
  readonly wheel: (input: RemoteWheel) => void;
  readonly key: (input: RemoteKey) => boolean;
  readonly paste: (text: string) => void;
}

export function remoteInputOf(live: Pick<CloudBrowserLive, "input">): RemoteInput {
  const clamp = (delta: number) => Math.max(-MAX_WHEEL_DELTA, Math.min(MAX_WHEEL_DELTA, delta));

  return {
    pointer: (input) =>
      live.input({
        type: BROWSER_LIVE_CLIENT.MOUSE,
        action: MOUSE_ACTION[input.action],
        x: input.x,
        y: input.y,
        button:
          input.button === undefined
            ? BROWSER_LIVE_MOUSE_BUTTON.NONE
            : (BUTTON_OF[input.button] ?? BROWSER_LIVE_MOUSE_BUTTON.NONE),
        buttons: input.buttons & 31,
        clickCount: input.clickCount,
        modifiers: modifiersOf(input.modifiers),
      }),
    wheel: (input) =>
      live.input({
        type: BROWSER_LIVE_CLIENT.WHEEL,
        x: input.x,
        y: input.y,
        deltaX: clamp(input.deltaX),
        deltaY: clamp(input.deltaY),
        modifiers: modifiersOf(input.modifiers),
      }),
    key: (input) => {
      const { key, modifiers: held } = input;

      const chord = {
        key,
        meta: held.meta,
        shift: held.shift,
        alt: held.alt,
        control: held.control,
      };

      const keptHere = surfaceKeepsPress({ ctrlKey: held.control, metaKey: held.meta });

      if (!keptHere && chordIsWindows(chord)) return false;

      if ((held.meta || held.control) && !held.alt && key.toLowerCase() === "v") return false;

      const edit = held.meta && PAGE_EDIT_KEYS.has(key.toLowerCase());

      const modifiers = edit
        ? (modifiersOf(held) & ~BROWSER_LIVE_MODIFIER.META) | BROWSER_LIVE_MODIFIER.CONTROL
        : modifiersOf(held);

      const message: InputMessage = {
        type: BROWSER_LIVE_CLIENT.KEY,
        action: KEY_ACTION[input.action],
        key: key.slice(0, 64),
        code: input.code.slice(0, 64),
        keyCode: Math.max(0, Math.min(255, input.keyCode)),
        modifiers,
      };

      live.input(message);

      return true;
    },
    paste: (text) => {
      for (let from = 0; from < text.length; from += TEXT_PIECE_CHARS) {
        live.input({
          type: BROWSER_LIVE_CLIENT.TEXT,
          text: text.slice(from, from + TEXT_PIECE_CHARS),
        });
      }
    },
  };
}

interface CloudLiveSurface {
  readonly body: RefObject<HTMLDivElement | null>;
  readonly bodyWidth: number;
  readonly size: CloudBrowserViewport;
  readonly pageSize: CloudBrowserViewport | undefined;
  readonly live: CloudBrowserLive;
  readonly view: CloudBrowserView;
  readonly watchAgain: () => void;
}

export function useCloudLiveSurface(input: {
  readonly canvas: RefObject<HTMLCanvasElement | null>;
  readonly target: BrowserLiveTarget;
  readonly watched: boolean;
  readonly onPainted?: (() => void) | undefined;
  readonly onInspected?: ((inspected: CloudBrowserInspected | undefined) => void) | undefined;
  readonly onPicked?: ((element: BrowserLivePickedElement | undefined) => void) | undefined;
}): CloudLiveSurface {
  const {
    canvas,
    target,
    watched,
    onPainted = UNHEARD,
    onInspected = UNHEARD,
    onPicked = UNHEARD,
  } = input;

  const { agentId, tabId } = target;
  const body = useRef<HTMLDivElement>(null);
  const [bodySize, setBodySize] = useState<CloudBrowserViewport>({ width: 0, height: 0 });
  const [pageSize, setPageSize] = useState<CloudBrowserViewport | undefined>(undefined);
  const [generation, setGeneration] = useState(0);

  const aspect =
    pageSize !== undefined && pageSize.width > 0 && pageSize.height > 0
      ? pageSize.width / pageSize.height
      : undefined;

  const size = fitted(bodySize, aspect);
  const viewport = useRef<CloudBrowserViewport | undefined>(undefined);
  viewport.current = size.width > 0 && size.height > 0 ? size : undefined;
  const shownFrame = useRef<HTMLImageElement | undefined>(undefined);

  const onFrame = useCallback(
    (frame: CloudBrowserFrame) => {
      if (frame.pageWidth > 0 && frame.pageHeight > 0) {
        setPageSize((current) =>
          current?.width === frame.pageWidth && current.height === frame.pageHeight
            ? current
            : { width: frame.pageWidth, height: frame.pageHeight },
        );
      }

      const image = new Image();
      image.onload = () => {
        shownFrame.current = image;
        paint(canvas.current, image);
        onPainted();
      };

      image.src = `data:image/jpeg;base64,${frame.data}`;
    },
    [canvas, onPainted],
  );

  const live = useMemo(
    () =>
      cloudBrowserLive({
        open: appPlatform().openBrowserLive,
        target: { agentId, tabId },
        viewport: () => viewport.current,
        onFrame,
        onInspected,
        onPicked,
      }),
    [agentId, tabId, onFrame, onInspected, onPicked, generation, watched],
  );

  const views = useCreateStore<
    { readonly live: CloudBrowserLive; readonly view: CloudBrowserView } | undefined
  >(undefined);

  useEffect(() => {
    if (!watched) return;

    return forkEffect(
      Stream.runForEach(live.views, (view) =>
        Effect.sync(() => views.setState(() => ({ live, view }))),
      ),
    );
  }, [live, watched, views]);
  const reading = useSelector(views);
  const view = watched && reading?.live === live ? reading.view : OPENING_VIEW;
  useLayoutEffect(() => {
    const element = body.current;

    if (element === null) return;
    const measure = () => setBodySize({ width: element.clientWidth, height: element.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);

    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    if (size.width < 1 || size.height < 1) return;
    paint(canvas.current, shownFrame.current);
    live.resized();
  }, [canvas, live, size.width, size.height]);

  const watchAgain = useCallback(() => setGeneration((count) => count + 1), []);

  return { body, bodyWidth: bodySize.width, size, pageSize, live, view, watchAgain };
}
