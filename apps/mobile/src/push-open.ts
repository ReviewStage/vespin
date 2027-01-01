import {
  PRODUCT_PUSH_ACTION,
  PRODUCT_PUSH_LAUNCH,
  type ProductEventPropertiesFor,
  type ProductPushAction,
  type ProductPushKind,
  type ProductPushLaunch,
  productOpenMilliseconds,
} from "@repo/features/analytics";
import {
  INBOX_PUSH_ACTION,
  INBOX_PUSH_PRESS,
  type InboxPushPress,
} from "@repo/features/inbox-push-wire";
import { useEffect, useSyncExternalStore } from "react";
import { AppState } from "react-native";
import type { AppReturn } from "./app-returns-module.js";
import {
  hearLaunchPhases,
  LAUNCH_PHASE,
  launchPhaseNoted,
  launchStartedAt,
} from "./launch-phases.js";
import { SURFACE_OPEN_STATUS, type SurfaceOpenStatus } from "./surface-open-span.js";

export const PUSH_OPEN_CAP_MS = 30_000;

const RETURN_LEADS_WITHIN_MS = 5_000;

const PRESS_COUNTED = {
  [INBOX_PUSH_PRESS.CHOOSE]: PRODUCT_PUSH_ACTION.CHOOSE,
  [INBOX_PUSH_PRESS.REPLY]: PRODUCT_PUSH_ACTION.REPLY,
  [INBOX_PUSH_PRESS.MARK_DONE]: PRODUCT_PUSH_ACTION.MARK_DONE,
  [INBOX_PUSH_PRESS.REMINDER_SNOOZE_1H]: PRODUCT_PUSH_ACTION.REMINDER_SNOOZE_1H,
  [INBOX_PUSH_PRESS.REMINDER_DONE]: PRODUCT_PUSH_ACTION.REMINDER_DONE,
} as const satisfies Record<InboxPushPress["kind"], ProductPushAction>;

export interface PushTap {
  readonly kind: ProductPushKind;
  readonly launch: ProductPushLaunch;
  readonly action: ProductPushAction;
}

export interface PushOpenEnd extends PushTap {
  readonly startedAt: number;
  readonly endedAt: number;
  readonly status: SurfaceOpenStatus;
}

interface PushOpening {
  path: string;
  screens: number;
  readonly end: (status: SurfaceOpenStatus) => void;
}

let current: PushOpening | undefined;

const hearers = new Set<() => void>();

function tell(): void {
  for (const heard of hearers) heard();
}

function hearPushOpens(heard: () => void): () => void {
  hearers.add(heard);

  return () => hearers.delete(heard);
}

function pathOf(route: string): string {
  return (route.split(/[?#]/u)[0] ?? "").replaceAll(/\/\([^/]*\)/gu, "");
}

export function pushActionOf(
  actionId: string,
  press: InboxPushPress | undefined,
): ProductPushAction {
  if (press !== undefined) return PRESS_COUNTED[press.kind];

  return actionId === INBOX_PUSH_ACTION.REPLY ? PRODUCT_PUSH_ACTION.REPLY : PRODUCT_PUSH_ACTION.TAP;
}

export function pushTappedAt(launch: ProductPushLaunch, lastReturn: AppReturn | null): number {
  const now = Date.now();

  if (launch === PRODUCT_PUSH_LAUNCH.COLD) return launchStartedAt() ?? now;

  return lastReturn !== null && lastReturn.sinceMs <= RETURN_LEADS_WITHIN_MS
    ? now - lastReturn.sinceMs
    : now;
}

export function pushTapCounted({
  kind,
  launch,
  action,
}: PushTap): ProductEventPropertiesFor<"push:open"> {
  return { push_kind: kind, push_launch: launch, push_action: action };
}

export function pushOpenCounted(ended: PushOpenEnd): ProductEventPropertiesFor<"push:open"> {
  return {
    ...pushTapCounted(ended),
    ...(ended.status === SURFACE_OPEN_STATUS.OK
      ? { push_ready_ms: productOpenMilliseconds(ended.endedAt - ended.startedAt) }
      : undefined),
  };
}

export function cancelPushOpen(): void {
  current?.end(SURFACE_OPEN_STATUS.CANCELED);
}

export function beginPushOpen(
  tap: PushTap & { readonly startedAt: number; readonly route: string },
  ended: (end: PushOpenEnd) => void,
): void {
  cancelPushOpen();
  const { route, ...told } = tap;
  const capAt = tap.startedAt + PUSH_OPEN_CAP_MS;

  const opening: PushOpening = {
    path: pathOf(route),
    screens: 0,
    end: (status) => {
      if (current !== opening) return;
      current = undefined;
      clearTimeout(cap);
      away.remove();
      const now = Date.now();
      ended({
        ...told,
        endedAt: Math.min(now, capAt),
        status: now >= capAt ? SURFACE_OPEN_STATUS.DEADLINE_EXCEEDED : status,
      });
      tell();
    },
  };

  const cap = setTimeout(
    () => opening.end(SURFACE_OPEN_STATUS.DEADLINE_EXCEEDED),
    Math.max(0, capAt - Date.now()),
  );

  const away = AppState.addEventListener("change", (next) => {
    if (next === "background") opening.end(SURFACE_OPEN_STATUS.CANCELED);
  });

  current = opening;
  tell();
}

export function movePushOpen(from: string, to: string): void {
  if (current === undefined || current.path !== pathOf(from)) return;
  current.path = pathOf(to);
  tell();
}

const screensShown = () => launchPhaseNoted(LAUNCH_PHASE.SCREENS);

export function usePushOpenReady(
  route: string | undefined,
  focused: boolean,
  ready: boolean,
): void {
  const path = route === undefined ? undefined : pathOf(route);

  const opening = useSyncExternalStore(hearPushOpens, () =>
    focused && current?.path === path ? current : undefined,
  );

  const splashGone = useSyncExternalStore(hearLaunchPhases, screensShown);

  useEffect(() => {
    if (opening === undefined) return undefined;
    opening.screens += 1;

    return () => {
      opening.screens -= 1;

      if (opening.path !== path) return;
      requestAnimationFrame(() => {
        if (opening.screens === 0 && opening.path === path) {
          opening.end(SURFACE_OPEN_STATUS.CANCELED);
        }
      });
    };
  }, [opening, path]);

  useEffect(() => {
    if (opening === undefined || !ready || !splashGone) return undefined;
    const frame = requestAnimationFrame(() => opening.end(SURFACE_OPEN_STATUS.OK));

    return () => cancelAnimationFrame(frame);
  }, [opening, ready, splashGone]);
}
