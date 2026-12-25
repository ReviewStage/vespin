import {
  BROWSER_LIVE_CLIENT,
  BROWSER_LIVE_REFUSAL,
  BROWSER_LIVE_SERVER,
  type BrowserLiveClientMessage,
  browserLiveClientMessageSchema,
} from "@repo/features/browser-live-wire";
import { readEither } from "@repo/wire/effect";
import { DateTime, Effect, Queue, Ref, Result, Stream } from "effect";
import { jsonOf } from "../http/http-effect.js";
import { handBack, holding, standsAt, takeOver } from "./driving.js";
import type { PixelSize } from "./geometry.js";
import { commandOf, type InputMessage, type SteerMessage, steeringOf } from "./input-commands.js";
import { type LiveEnd, type LiveView, send, VIEWER_LEFT } from "./view.js";

const readClientMessage = readEither(browserLiveClientMessageSchema);

function drive(view: LiveView, message: InputMessage, at: Date): Effect.Effect<void> {
  return Effect.gen(function* () {
    if (!(yield* holding(view, at))) {
      return yield* send(view, {
        type: BROWSER_LIVE_SERVER.REFUSED,
        reason: BROWSER_LIVE_REFUSAL.NOT_DRIVING,
      });
    }

    const input = commandOf(
      message,
      yield* Ref.get(view.screen.viewport),
      yield* Ref.get(view.screen.page),
    );

    if (input !== undefined) yield* Queue.offer(view.queues.inputs, input);
  });
}

function steer(view: LiveView, message: SteerMessage, at: Date): Effect.Effect<void> {
  return Effect.gen(function* () {
    if (!(yield* holding(view, at))) {
      yield* takeOver(view, at);

      if (!(yield* standsAt(view, at.getTime()))) {
        return yield* send(view, {
          type: BROWSER_LIVE_SERVER.REFUSED,
          reason: BROWSER_LIVE_REFUSAL.HELD,
        });
      }
    }

    yield* Queue.offer(view.queues.inputs, steeringOf(message));
  });
}

function resizes(view: LiveView, size: PixelSize): Effect.Effect<boolean> {
  return Effect.map(
    Ref.get(view.screen.viewport),
    (last) => last?.width !== size.width || last.height !== size.height,
  );
}

function askPick(
  view: LiveView,
  message: Extract<
    BrowserLiveClientMessage,
    { readonly type: typeof BROWSER_LIVE_CLIENT.INSPECT | typeof BROWSER_LIVE_CLIENT.PICK }
  >,
): Effect.Effect<void> {
  const point = { x: message.x, y: message.y };

  if (message.type === BROWSER_LIVE_CLIENT.INSPECT) {
    return Effect.asVoid(Queue.offer(view.queues.inspects, point));
  }

  return Effect.asVoid(Queue.offer(view.queues.picks, point));
}

function onMessage(view: LiveView, message: BrowserLiveClientMessage): Effect.Effect<void> {
  return Effect.gen(function* () {
    const at = yield* DateTime.nowAsDate;

    const watching =
      message.type !== BROWSER_LIVE_CLIENT.VIEWPORT || (yield* resizes(view, message));

    if (watching) yield* Ref.set(view.lastActive, at.getTime());

    switch (message.type) {
      case BROWSER_LIVE_CLIENT.TAKE_OVER:
        return yield* takeOver(view, at);
      case BROWSER_LIVE_CLIENT.HAND_BACK:
        return yield* handBack(view, at);
      case BROWSER_LIVE_CLIENT.VIEWPORT:
        return yield* Ref.set(view.screen.viewport, {
          width: message.width,
          height: message.height,
        });
      case BROWSER_LIVE_CLIENT.NAVIGATE:
      case BROWSER_LIVE_CLIENT.HISTORY:
      case BROWSER_LIVE_CLIENT.VIEWPORT_PRESET:
        return yield* steer(view, message, at);
      case BROWSER_LIVE_CLIENT.WATCHING:
        return;
      case BROWSER_LIVE_CLIENT.INSPECT:
      case BROWSER_LIVE_CLIENT.PICK:
        return yield* askPick(view, message);
      default:
        return yield* drive(view, message, at);
    }
  });
}

export function readViewer(view: LiveView): Effect.Effect<LiveEnd> {
  return Effect.as(
    Stream.runForEach(view.viewer.frames, (frame) => {
      if (!("text" in frame)) return Effect.void;
      const message = readClientMessage(jsonOf(frame.text));

      return Result.isFailure(message) ? Effect.void : onMessage(view, message.success);
    }),
    VIEWER_LEFT,
  );
}
