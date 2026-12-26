import type { OpenAILiveWebRTC, WebRTCConnectionEvent } from "openai/live/webrtc";
import { expect, test } from "vitest";
import { liveNegotiation } from "./live-negotiation.js";

function negotiation() {
  const heard: string[] = [];
  const settled = Promise.withResolvers<void>();
  let applied: string | undefined;
  let tell: (event: WebRTCConnectionEvent) => void = () => undefined;

  const live: Pick<OpenAILiveWebRTC, "connect" | "onConnectionEvent"> = {
    connect: async ({ exchangeSdp }) => {
      applied = await exchangeSdp("offer", { signal: new AbortController().signal });
      await settled.promise;
    },
    onConnectionEvent: (handler) => {
      tell = (event) => void handler(event);

      return () => undefined;
    },
  };

  const peer = liveNegotiation(live, {
    onChannelOpen: () => heard.push("open"),
    onChannelClosed: () => heard.push("closed"),
    onFailed: () => heard.push("failed"),
  });

  return {
    peer,
    heard,
    settled,
    applied: () => applied,
    tell: (event: WebRTCConnectionEvent) => tell(event),
  };
}

test("the SDK's offer goes out and the service's answer goes back into the same connection", async () => {
  const { peer, settled, applied } = negotiation();

  expect(await peer.offer()).toBe("offer");
  settled.resolve();
  await peer.answer("answer");

  expect(applied()).toBe("answer");
});

test("a connection that fails while it is set up is told by the answer alone", async () => {
  const { peer, settled, tell, heard } = negotiation();
  await peer.offer();
  tell({ type: "closed", reason: "timeout" });
  settled.reject(new Error("timed out"));

  await expect(peer.answer("answer")).rejects.toThrow("timed out");
  expect(heard).toEqual([]);
});

test.each([
  { reason: "failed", told: "failed" },
  { reason: "remote", told: "closed" },
] as const)("a standing connection that ends as $reason is heard as $told", ({ reason, told }) => {
  const { tell, heard } = negotiation();
  tell({ type: "state.changed", state: "connected" });
  tell({ type: "closed", reason });

  expect(heard).toEqual(["open", told]);
});
