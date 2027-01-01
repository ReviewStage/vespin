import { PRODUCT_EVENT, type ProductEvent, productEventFromWire } from "@repo/features/analytics";
import { Settings } from "react-native";
import { beforeEach, expect, it } from "vitest";
import {
  forgetUnseenPushes,
  type NotificationServiceCrumb,
  watchNotificationService,
} from "./notification-service-runs.js";

const SEEN_KEY = "notificationServiceCountsSeen";

let file: string | undefined;
let events: ProductEvent[];
let crumbs: NotificationServiceCrumb[];
let front: (active: boolean) => void;

const total = (received: number, expired: number) => {
  file = JSON.stringify({ received, expired });
};

const comeBack = () => {
  front(false);
  front(true);
};

function watch(sharing = true, active = true): () => void {
  return watchNotificationService({
    onActive: (listener) => {
      front = listener;
      listener(active);

      return () => {
        front = () => undefined;
      };
    },
    sharing,
    read: () => file,
    count: (name, properties) => events.push({ name, at: 1, properties }),
    keepCrumb: (crumb) => crumbs.push(crumb),
    build: { app_build: "412" },
  });
}

const counted = () =>
  events.map(({ properties }) => [properties.pushes_received, properties.pushes_expired]);

beforeEach(() => {
  file = undefined;
  events = [];
  crumbs = [];
  Settings.set({ [SEEN_KEY]: null });
});

it("counts each push once, on a rung, as the app comes to the front", () => {
  total(4, 0);
  watch();
  comeBack();
  total(16, 0);
  comeBack();

  expect(events).toEqual([
    {
      name: PRODUCT_EVENT.PUSH_SERVICE_RUN,
      at: 1,
      properties: { pushes_received: 3, pushes_expired: 0, app_build: "412" },
    },
    {
      name: PRODUCT_EVENT.PUSH_SERVICE_RUN,
      at: 1,
      properties: { pushes_received: 10, pushes_expired: 0, app_build: "412" },
    },
  ]);
  expect(crumbs).toEqual([]);

  for (const event of events) expect(productEventFromWire({ ...event })).toEqual(event);
});

it("counts nothing again at the next launch, and waits for the front when launched away from it", () => {
  total(1, 0);
  watch()();
  watch()();
  expect(counted()).toEqual([[1, 0]]);

  total(2, 0);
  watch(true, false);
  expect(counted()).toEqual([[1, 0]]);
  front(true);
  expect(counted()).toEqual([
    [1, 0],
    [1, 0],
  ]);
});

it("leaves a breadcrumb of counts alone when iOS ended the service's time", () => {
  total(1, 1);
  watch();

  expect(counted()).toEqual([[1, 1]]);
  expect(crumbs).toEqual([
    {
      category: "push_service",
      level: "warning",
      message: expect.any(String),
      data: { pushes_received: 1, pushes_expired: 1 },
    },
  ]);
});

it("never counts a push that arrived while usage data was off, even once it is turned on", () => {
  total(3, 1);
  const stop = watch(false);
  total(5, 2);
  stop();
  watch();
  expect([events, crumbs]).toEqual([[], []]);

  total(6, 2);
  comeBack();
  expect(counted()).toEqual([[1, 0]]);
});

it("leaves the next account none of the pushes that stood uncounted at sign-out", () => {
  total(2, 0);
  const stop = watch();
  total(7, 1);
  stop();
  forgetUnseenPushes(() => file);
  watch();

  expect(counted()).toEqual([[1, 0]]);
  expect(crumbs).toEqual([]);
});

it("counts from zero when the extension's file started over", () => {
  total(30, 2);
  watch();
  total(1, 0);
  comeBack();

  expect(counted()).toEqual([
    [30, 1],
    [1, 0],
  ]);
});

it.each([undefined, "", "{", '{"received":"Ship it?","expired":0}', '{"received":-1,"expired":0}'])(
  "counts nothing from a file that holds no totals: %s",
  (held) => {
    file = held;
    watch();

    expect([events, crumbs]).toEqual([[], []]);
  },
);
