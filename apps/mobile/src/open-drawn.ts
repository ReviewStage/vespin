// open-drawn.ts -- counts how long a page pushed open took to start its slide and to stand, once an open, on rungs, as `open:drawn`, with its kind, whether it was the first of its kind since launch, the taps that led to it, and what they were on.

import {
  PRODUCT_OPEN_ORDER,
  PRODUCT_PAGE_DATA,
  PRODUCT_SURFACE_EVENT,
  type ProductLoadCount,
  type ProductOpenedFrom,
  type ProductOpenMilliseconds,
  type ProductSurface,
  productLoadCount,
  productOpenMilliseconds,
} from "@repo/features/analytics";
import Constants from "expo-constants";
import { type NativeStackNavigationProp, useNavigation } from "expo-router";
import { useLayoutEffect, useState } from "react";
import { AppState } from "react-native";
import type { AgentBodyAtFirst } from "./agents/use-agent.js";
import { useHostCount } from "./host/host-provider.js";
import { picksBetween } from "./row-picks.js";
import { lastTouchBetween } from "./taps.js";

/** The build number this build was released as (`CFBundleVersion`), which an open is read beside; none where the build names none. */
const BUILD_NUMBER = Constants.expoConfig?.ios?.buildNumber;

/** The kinds of page counted open since this launch, so each kind's first, which draws views the app has not drawn before, is told from the rest. */
const openedKinds = new Set<ProductSurface>();

/** How long before a page's first render the taps that led to it may have landed; one earlier led to something else. */
const LED_WITHIN_MS = 10_000;

/** When the latest page counted here first rendered, on the performance clock, so the taps before it are never counted for the next. */
let lastOpenAt = Number.NEGATIVE_INFINITY;

/** Where an open's taps are looked for: after the last open and no longer before its first render, and by that render. */
interface LedWindow {
  readonly from: number;
  readonly to: number;
}

/** The taps that led to an open a list's row or a dock capsule picked, as `open:drawn` counts them. */
interface OpenLed {
  readonly tap_ms: ProductOpenMilliseconds;
  readonly presses: ProductLoadCount;
  readonly opened_from: ProductOpenedFrom;
}

/**
 * The taps that led to a page, in the window laid as it first rendered,
 * where a row's or a dock capsule's pick reached JavaScript to open it, of
 * the latest run of picks on one kind of control: how long from the touch
 * that ended in the window just before the run's first pick to the render
 * (from the pick itself where event timing kept no such touch), how many
 * picks of the run reached JavaScript, and what they were on. A
 * long wait from one pick is an open the app was slow to answer; several
 * picks are taps that queued behind it. None where no pick led to it, such
 * as a notification's open. Note that it is
 * read as the open is counted, not as the page renders, so a touch whose
 * entry event timing had not yet handed over is still found.
 */
function openLed({ from, to }: LedWindow): OpenLed | undefined {
  const picks = picksBetween(from, to);
  const lastPick = picks.at(-1);

  if (lastPick === undefined) return undefined;
  // Note that only the latest run of picks on one kind of control led here, since a pick on another, such as a row on a page that counts no open of its own, pushed something else and must never lend this open its source or its wait.
  const led = picks.slice(picks.findLastIndex((pick) => pick.from !== lastPick.from) + 1);
  const firstPick = led[0] ?? lastPick;
  const tapAt = lastTouchBetween(from, firstPick.at) ?? firstPick.at;

  return {
    tap_ms: productOpenMilliseconds(to - tapAt),
    presses: productLoadCount(led.length),
    opened_from: firstPick.from,
  };
}

/** What `open:drawn` says of an agent's page's body as it first drew: whether it was held, and how many chat and transcript messages it held, each on a rung, where it held any. */
function bodyCounted({ held, chatMessages, transcriptMessages }: AgentBodyAtFirst) {
  return {
    transcript: held ? PRODUCT_PAGE_DATA.HELD : PRODUCT_PAGE_DATA.READ,
    ...(chatMessages === undefined ? undefined : { chat_messages: productLoadCount(chatMessages) }),
    ...(transcriptMessages === undefined
      ? undefined
      : { transcript_messages: productLoadCount(transcriptMessages) }),
  };
}

/** How long the long tasks in `tasks` held the JS thread between `from` and `to`, each clipped to that span. */
function heldBetween(tasks: readonly PerformanceEntry[], from: number, to: number): number {
  return tasks.reduce((held, task) => {
    const overlap = Math.min(task.startTime + task.duration, to) - Math.max(task.startTime, from);

    return overlap > 0 ? held + overlap : held;
  }, 0);
}

/**
 * Counts, once a push, the time from this page's first render, which the
 * press that pushed it starts in the same task, to its push starting
 * (`transitionStart`, as UIKit starts the slide) and to its push standing
 * (`transitionEnd`, the slide done), each on a rung of
 * `productOpenMilliseconds`, as `open:drawn` with its kind and whether it
 * was the first of its kind since launch: never which thread, task, or
 * agent, and never a time itself. Beside them, on the same rungs, how long
 * the JS thread was held before the push started, from the page's first
 * render: the part of each long task React Native reported (`longtask`, a
 * stretch of 50 ms or more with no chance to yield) that fell in that span,
 * such as the host's work ahead of the push; and whether the page's own
 * thread, task, or agent was held as it first drew (`held`) or still to be
 * read, and, for a page that names one (`body`), whether what it draws
 * as its body, an agent's transcript or a Manager's chat, was held or still
 * to be read from the service (`transcript`), and how many of a Manager's
 * chat messages and of the transcript's messages it held, each on a rung
 * of `productLoadCount`, never what any of them says. Beside them, for an open a list's row or a dock capsule picked, the taps that led to
 * it (`openLed`): from the touch that got through to the first render, how
 * many picks reached JavaScript, and whether the first was on a row or on
 * the dock's Inbox or pull request capsule. Note that the slide's
 * first frame falls between the push's start and its standing, once UIKit
 * has laid the page out for its transition, which no event marks. A page
 * that pushes nothing, such as one handing its item to a split view
 * (`surface` none), counts nothing, and so does one whose push stands after
 * the app left the front, since its time would hold a wait nobody sat
 * through.
 */
export function useOpenDrawnCount(
  surface: ProductSurface | undefined,
  held: boolean,
  body?: AgentBodyAtFirst,
): void {
  const count = useHostCount();
  const navigation = useNavigation<NativeStackNavigationProp<Record<string, undefined>>>();
  const [renderedAt] = useState(() => performance.now());
  const [heldAtFirst] = useState(held);
  const [bodyAtFirst] = useState(body);

  const [ledWindow] = useState(
    (): LedWindow => ({ from: Math.max(lastOpenAt, renderedAt - LED_WITHIN_MS), to: renderedAt }),
  );

  // Note that the watch starts as the page commits, so an early push is never missed, and that the long task its render and commit ran in is reported as that task ends, after the watch began.
  useLayoutEffect(() => {
    if (surface === undefined) return;
    lastOpenAt = Math.max(lastOpenAt, renderedAt);
    let startedAt: number | undefined;
    let counted = false;
    const longTasks: PerformanceEntry[] = [];

    const watch = new PerformanceObserver((list) => {
      longTasks.push(...list.getEntries());
    });

    watch.observe({ type: "longtask" });

    const stopStart = navigation.addListener("transitionStart", (event) => {
      if (event.data.closing || startedAt !== undefined) return;
      startedAt = performance.now();
    });

    const stopEnd = navigation.addListener("transitionEnd", (event) => {
      if (event.data.closing || counted || startedAt === undefined) return;
      counted = true;
      // Note that a long task is reported only once it ends, so those not yet handed to the watch are taken as the slide stands, long after the push began.
      const busy = heldBetween([...longTasks, ...watch.takeRecords()], renderedAt, startedAt);
      watch.disconnect();

      if (AppState.currentState !== "active") return;
      const order = openedKinds.has(surface) ? PRODUCT_OPEN_ORDER.LATER : PRODUCT_OPEN_ORDER.FIRST;
      openedKinds.add(surface);

      count(PRODUCT_SURFACE_EVENT.OPEN_DRAWN, {
        surface,
        start_ms: productOpenMilliseconds(startedAt - renderedAt),
        stand_ms: productOpenMilliseconds(performance.now() - renderedAt),
        open_order: order,
        busy_ms: productOpenMilliseconds(busy),
        page_data: heldAtFirst ? PRODUCT_PAGE_DATA.HELD : PRODUCT_PAGE_DATA.READ,
        ...(bodyAtFirst === undefined ? undefined : bodyCounted(bodyAtFirst)),
        ...openLed(ledWindow),
        ...(BUILD_NUMBER === undefined ? undefined : { app_build: BUILD_NUMBER }),
      });
    });

    return () => {
      watch.disconnect();
      stopStart();
      stopEnd();
    };
  }, [count, navigation, surface, renderedAt, heldAtFirst, bodyAtFirst, ledWindow]);
}
