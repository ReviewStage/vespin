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
import { type NativeStackNavigationProp, useNavigation } from "expo-router";
import { useLayoutEffect, useState } from "react";
import { AppState } from "react-native";
import type { AgentBodyAtFirst } from "./agents/use-agent.js";
import { useHostCount } from "./host/host-provider.js";
import { INSTALLED_BUILD_NUMBER } from "./installed-build.js";
import { picksBetween } from "./row-picks.js";
import { lastTouchBetween } from "./taps.js";

const BUILD_NUMBER = INSTALLED_BUILD_NUMBER;

const openedKinds = new Set<ProductSurface>();

const LED_WITHIN_MS = 10_000;

let lastOpenAt = Number.NEGATIVE_INFINITY;

interface LedWindow {
  readonly from: number;
  readonly to: number;
}

interface OpenLed {
  readonly tap_ms: ProductOpenMilliseconds;
  readonly presses: ProductLoadCount;
  readonly opened_from: ProductOpenedFrom;
}

function openLed({ from, to }: LedWindow): OpenLed | undefined {
  const picks = picksBetween(from, to);
  const lastPick = picks.at(-1);

  if (lastPick === undefined) return undefined;
  const led = picks.slice(picks.findLastIndex((pick) => pick.from !== lastPick.from) + 1);
  const firstPick = led[0] ?? lastPick;
  const tapAt = lastTouchBetween(from, firstPick.at) ?? firstPick.at;

  return {
    tap_ms: productOpenMilliseconds(to - tapAt),
    presses: productLoadCount(led.length),
    opened_from: firstPick.from,
  };
}

function bodyCounted({ held, chatMessages, transcriptMessages }: AgentBodyAtFirst) {
  return {
    transcript: held ? PRODUCT_PAGE_DATA.HELD : PRODUCT_PAGE_DATA.READ,
    ...(chatMessages === undefined ? undefined : { chat_messages: productLoadCount(chatMessages) }),
    ...(transcriptMessages === undefined
      ? undefined
      : { transcript_messages: productLoadCount(transcriptMessages) }),
  };
}

function heldBetween(tasks: readonly PerformanceEntry[], from: number, to: number): number {
  return tasks.reduce((held, task) => {
    const overlap = Math.min(task.startTime + task.duration, to) - Math.max(task.startTime, from);

    return overlap > 0 ? held + overlap : held;
  }, 0);
}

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
