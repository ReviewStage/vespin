import type { ReachedBrowserTab } from "@repo/database/models/agent-browser-tabs";
import { BROWSER_SHOWN_MAX_CHARS } from "@repo/features/browser-acts";
import type {
  BrowserLiveCloseReason,
  BrowserLiveServerMessage,
} from "@repo/features/browser-live-wire";
import { type Cause, Deferred, Effect, Queue, Ref } from "effect";
import type { CdpSession } from "../agents/browser/browser-cdp.js";
import type { RelaySocket } from "../http/relay-socket.js";
import type { BrowserLiveAsk, BrowserLiveDependencies, BrowserLiveViewer } from "./contract.js";
import type { PixelPoint, PixelSize } from "./geometry.js";
import type { QueuedInput } from "./input-commands.js";

export const VIEWER_LEFT = "viewer-left";

export type LiveEnd = BrowserLiveCloseReason | typeof VIEWER_LEFT;

export interface LiveTarget {
  readonly cdp: CdpSession;
  readonly sessionId: string;
}

export const shown = (text: string) => text.slice(0, BROWSER_SHOWN_MAX_CHARS);

function sendMessage(viewer: RelaySocket, message: BrowserLiveServerMessage): Effect.Effect<void> {
  return viewer.send({ text: JSON.stringify(message) });
}

export const PUBLISHED_DRIVER = {
  UNPUBLISHED: "unpublished",
  NOBODY: "nobody",
  MEMBER: "member",
} as const;

export type StandingDriver =
  | { readonly kind: typeof PUBLISHED_DRIVER.NOBODY }
  | {
      readonly kind: typeof PUBLISHED_DRIVER.MEMBER;
      readonly userId: string;
      readonly heldUntil: number;
    };

export type PublishedDriver =
  | { readonly kind: typeof PUBLISHED_DRIVER.UNPUBLISHED }
  | StandingDriver;

interface LiveHold {
  readonly writtenAt: Ref.Ref<number | undefined>;
  readonly releasePending: Ref.Ref<boolean>;
  readonly published: Ref.Ref<PublishedDriver>;
}

interface LiveScreen {
  readonly viewport: Ref.Ref<PixelSize | undefined>;
  readonly page: Ref.Ref<PixelSize | undefined>;
  readonly emulated: Ref.Ref<boolean>;
}

interface LiveCast {
  readonly targetId: Ref.Ref<string>;
  readonly target: Ref.Ref<LiveTarget | undefined>;
  readonly pageState: Ref.Ref<PageState>;
  readonly lastFrame: Ref.Ref<number | undefined>;
  readonly ended: Deferred.Deferred<LiveEnd>;
}

interface LiveQueues {
  readonly inputs: Queue.Queue<QueuedInput, Cause.Done>;
  readonly inspects: Queue.Queue<PixelPoint>;
  readonly picks: Queue.Queue<PixelPoint>;
}

export interface LiveView {
  readonly viewer: BrowserLiveViewer;
  readonly ask: BrowserLiveAsk;
  readonly reached: ReachedBrowserTab;
  readonly deps: BrowserLiveDependencies;
  readonly lastActive: Ref.Ref<number>;
  readonly hold: LiveHold;
  readonly screen: LiveScreen;
  readonly cast: LiveCast;
  readonly queues: LiveQueues;
}

export interface PageState {
  readonly address: string;
  readonly title: string;
  readonly loading: boolean;
}

export function openView(
  viewer: BrowserLiveViewer,
  ask: BrowserLiveAsk,
  reached: ReachedBrowserTab,
  deps: BrowserLiveDependencies,
  startedAt: Date,
): Effect.Effect<LiveView> {
  return Effect.gen(function* () {
    const { tab } = reached;

    return {
      viewer,
      ask,
      reached,
      deps,
      lastActive: yield* Ref.make(startedAt.getTime()),
      hold: {
        writtenAt: yield* Ref.make<number | undefined>(undefined),
        releasePending: yield* Ref.make(false),
        published: yield* Ref.make<PublishedDriver>({ kind: PUBLISHED_DRIVER.UNPUBLISHED }),
      },
      screen: {
        viewport: yield* Ref.make<PixelSize | undefined>(undefined),
        page: yield* Ref.make<PixelSize | undefined>(undefined),
        emulated: yield* Ref.make(false),
      },
      cast: {
        targetId: yield* Ref.make(tab.targetId),
        target: yield* Ref.make<LiveTarget | undefined>(undefined),
        pageState: yield* Ref.make<PageState>({
          address: shown(tab.address),
          title: shown(tab.title),
          loading: false,
        }),
        lastFrame: yield* Ref.make<number | undefined>(undefined),
        ended: yield* Deferred.make<LiveEnd>(),
      },
      queues: {
        inputs: yield* Queue.make<QueuedInput, Cause.Done>(),
        inspects: yield* Queue.sliding<PixelPoint>(1),
        picks: yield* Queue.unbounded<PixelPoint>(),
      },
    };
  });
}

export const send = (view: LiveView, message: BrowserLiveServerMessage) =>
  sendMessage(view.viewer, message);
