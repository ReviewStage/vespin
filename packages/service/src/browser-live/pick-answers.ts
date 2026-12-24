import { BROWSER_LIVE_SERVER } from "@repo/features/browser-live-wire";
import { Effect, Queue, Ref } from "effect";
import { onPage, onPanel } from "./geometry.js";
import { inspectAt, type PickTarget, pickAt } from "./pick.js";
import { type LiveView, send } from "./view.js";

export function answerPicks(view: LiveView, target: PickTarget): Effect.Effect<void> {
  const sizes = Effect.gen(function* () {
    const viewport = yield* Ref.get(view.screen.viewport);
    const page = yield* Ref.get(view.screen.page);

    return viewport === undefined || page === undefined || page.width < 1 || page.height < 1
      ? undefined
      : { viewport, page };
  });

  const inspect = Effect.gen(function* () {
    const point = yield* Queue.take(view.queues.inspects);
    const known = yield* sizes;

    const found =
      known === undefined
        ? undefined
        : yield* inspectAt(target, onPage(point, known.viewport, known.page));

    yield* send(view, {
      type: BROWSER_LIVE_SERVER.INSPECTED,
      box:
        found === undefined || known === undefined
          ? null
          : onPanel(found.box, known.viewport, known.page),
      label: found?.label ?? "",
    });
  });

  const pick = Effect.gen(function* () {
    const point = yield* Queue.take(view.queues.picks);
    const known = yield* sizes;

    const found =
      known === undefined
        ? undefined
        : yield* pickAt(target, onPage(point, known.viewport, known.page));

    yield* send(view, {
      type: BROWSER_LIVE_SERVER.PICKED,
      element:
        found === undefined || known === undefined
          ? null
          : {
              ...found,
              pageBox: found.box,
              box: onPanel(found.box, known.viewport, known.page),
              tab: target.frameId,
            },
    });
  });

  return Effect.asVoid(
    Effect.all([Effect.forever(inspect), Effect.forever(pick)], { concurrency: "unbounded" }),
  );
}
