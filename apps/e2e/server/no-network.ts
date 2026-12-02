import { HttpNetworkFrame, type NetworkFrame, WebSocketNetworkFrame } from "msw/experimental";
import { setupServer } from "msw/node";
import { isLocalAddress } from "../support/local-origin.js";

function refuse(frame: NetworkFrame<string, unknown, never>): never {
  if (frame instanceof HttpNetworkFrame) throw Response.error();

  if (frame instanceof WebSocketNetworkFrame) frame.data.connection.client.close();

  throw new Error(`The E2E server refused a ${frame.protocol} connection off loopback`);
}

function frameAddress(frame: NetworkFrame<string, unknown, never>): URL | null {
  if (frame instanceof HttpNetworkFrame) return new URL(frame.data.request.url);

  if (frame instanceof WebSocketNetworkFrame) return frame.data.connection.client.url;

  return null;
}

export function refuseOutboundNetwork(): void {
  setupServer().listen({
    async onUnhandledFrame({ frame, defaults }) {
      const address = frameAddress(frame);

      if (address !== null && isLocalAddress(address)) return;

      await defaults.error();
      refuse(frame);
    },
  });
}
