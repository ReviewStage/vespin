import { PRODUCT_EVENT, type ProductEvent, productEventFromWire } from "@repo/features/analytics";
import { expect, it } from "vitest";
import {
  type DroppedOpen,
  deepLinkDropped,
  droppedOpenCrumb,
  droppedOpens,
  pushDropped,
  tappedLinkDropped,
  UNREADABLE_LINK,
} from "./dropped-opens.js";

const TOKEN = "secret-token";

const WORDS = "Ship the unreleased build";

const pushed = (payload: Readonly<Record<string, string>>) => ({
  content: { data: null },
  trigger: { type: "push", payload },
});

function told(...drops: (DroppedOpen | undefined)[]) {
  const crumbs: ReturnType<typeof droppedOpenCrumb>[] = [];
  const events: ProductEvent[] = [];

  const tell = droppedOpens({
    keep: (dropped) => crumbs.push(droppedOpenCrumb(dropped)),
    capture: (event) => events.push(event),
    build: { app_build: "112" },
  });

  for (const dropped of drops) tell(dropped);

  return { crumbs, events };
}

it("says why a push opened nothing, by its kind where the app knows it", () => {
  expect(pushDropped(pushed({ kind: "settled", itemId: "item-1" }))).toEqual({
    source: "push",
    reason: "stale",
    pushKind: "settled",
  });
  expect(pushDropped(pushed({ kind: "run-failed" }))).toEqual({
    source: "push",
    reason: "invalid",
    pushKind: "run_failed",
  });
  expect(pushDropped(pushed({ kind: "later-kind" }))).toEqual({
    source: "push",
    reason: "unrecognized",
  });
  expect(pushDropped({ content: {} })).toEqual({ source: "push", reason: "unrecognized" });
});

it("tells a link of ours with no screen from one it cannot read, and leaves the router its own routes", () => {
  const reasonOf = (address: string) => deepLinkDropped(address)?.reason;

  expect(reasonOf("https://vespin.dev/acme/task/42/version/3")).toBe("fallback");
  expect(reasonOf("https://vespin.dev/acme/nowhere/42")).toBe("unrecognized");
  expect(reasonOf("vespin://vespin.dev/acme/nowhere/42")).toBe("unrecognized");
  expect(reasonOf("vespin:///settings")).toBeUndefined();
});

it("counts a tapped link only where it names a place of ours, never the site's pages or another site", () => {
  const reasonOf = (address: string) => tappedLinkDropped(address)?.reason;

  expect(reasonOf("https://vespin.dev/acme/nowhere/42")).toBe("unrecognized");
  expect(reasonOf("https://vespin.dev/docs/start")).toBeUndefined();
  expect(reasonOf("https://vespin.dev/about.html")).toBeUndefined();
  expect(reasonOf("https://vespin.dev/")).toBeUndefined();
  expect(reasonOf("https://example.com/acme/nowhere/42")).toBeUndefined();
  expect(reasonOf("vespin://vespin.dev/acme/nowhere/42")).toBeUndefined();
  expect(told(tappedLinkDropped("https://example.com"))).toEqual({ crumbs: [], events: [] });
});

it("sends neither Sentry nor PostHog any of a push's payload or a link's address", () => {
  const secret = { itemId: "item-1", token: TOKEN, ask: WORDS };
  const link = `vespin.dev/acme/nowhere/42?token=${TOKEN}&words=${encodeURIComponent(WORDS)}`;

  const { crumbs, events } = told(
    pushDropped(pushed({ ...secret, kind: "settled" })),
    pushDropped(pushed({ ...secret, kind: "ask" })),
    pushDropped(pushed({ ...secret, kind: `${TOKEN} ${WORDS}` })),
    deepLinkDropped(`https://${link}`),
    deepLinkDropped(`vespin://${link}`),
    tappedLinkDropped(`https://${link}`),
    UNREADABLE_LINK,
  );

  expect(crumbs).toHaveLength(7);
  expect(events).toHaveLength(7);
  expect(JSON.stringify([crumbs, events])).not.toMatch(
    /secret|unreleased|item-1|acme|nowhere|token|:\/\//iu,
  );

  for (const event of events) {
    expect(event).toMatchObject({
      name: PRODUCT_EVENT.OPEN_DROPPED,
      properties: { app_build: "112" },
    });
    expect(productEventFromWire({ ...event })).toEqual(event);
  }

  expect(
    productEventFromWire({
      name: PRODUCT_EVENT.OPEN_DROPPED,
      at: 1,
      properties: { drop_source: "push", drop_reason: WORDS },
    }),
  ).toBeUndefined();
});
