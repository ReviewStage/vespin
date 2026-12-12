import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Effect, Predicate, Stream } from "effect";
import type { CdpCommand, CdpSession } from "../agents/browser/browser-cdp.js";
import type { UnparsedWireValue } from "../core.js";
import { pickAt } from "./pick.js";

const VIEWPORT = { width: 1_280, height: 600 } as const;

const ELEMENT = {
  selector: "div.templates",
  tag: '<div class="templates">',
  text: "All templates",
  left: 400,
  top: 300,
  width: 160,
  height: 40,
  scrollX: 0,
  scrollY: 0,
  viewWidth: VIEWPORT.width,
  viewHeight: VIEWPORT.height,
} as const;

const CROPPED = "Y3JvcHBlZA==";

const ANSWERS: ReadonlyMap<string, UnparsedWireValue> = new Map<string, UnparsedWireValue>([
  ["DOM.getNodeForLocation", { backendNodeId: 7 }],
  ["Page.createIsolatedWorld", { executionContextId: 3 }],
  ["DOM.resolveNode", { object: { objectId: "element-7" } }],
  ["Accessibility.getPartialAXTree", { nodes: [{ role: { value: "generic" } }] }],
  ["Page.captureScreenshot", { data: "c2hvdA==" }],
]);

function chromium() {
  const frames: { readonly width: number; readonly height: number }[] = [];

  const answer = (command: CdpCommand): UnparsedWireValue => {
    const params = command.params ?? {};
    const clip = params.clip;

    if (command.method === "Page.captureScreenshot") {
      const clipped = Predicate.isObject(clip) && "width" in clip && "height" in clip;
      frames.push(clipped ? { width: Number(clip.width), height: Number(clip.height) } : VIEWPORT);
    }

    if (command.method === "Runtime.callFunctionOn")
      return { result: { value: "objectId" in params ? ELEMENT : CROPPED } };

    return ANSWERS.get(command.method) ?? {};
  };

  const cdp: CdpSession = {
    send: (command) => Effect.sync(() => answer(command)),
    events: Stream.empty,
    pages: Effect.succeed([]),
    openPage: () => Effect.succeed("page-new"),
    closePage: () => Effect.void,
  };

  return { cdp, frames };
}

it.effect("picking an element crops it without repainting the live view at another size", () =>
  Effect.gen(function* () {
    const browser = chromium();
    const target = { cdp: browser.cdp, sessionId: "target-session", frameId: "frame-1" };

    const picked = yield* pickAt(target, { x: 480, y: 320 });

    assert.deepEqual(browser.frames, [VIEWPORT]);
    assert.equal(picked?.crop, CROPPED);
  }),
);
