import type { IncomingMessage } from "node:http";
import { request } from "node:https";
import { Array as Arr, Effect } from "effect";
import { RequestFilteringHttpsAgent } from "request-filtering-agent";
import { HOP_FAILURE, type HopAnswer, type HopTransport } from "./link-preview-read.js";

const agent = new RequestFilteringHttpsAgent({ keepAlive: false });

const REFUSED_BY_AGENT = /is not allowed/u;

function boundedBody(
  response: IncomingMessage,
  maxBytes: number,
  done: (answer: HopAnswer | typeof HOP_FAILURE.UNREAD) => void,
): void {
  const chunks: Buffer[] = [];
  let total = 0;
  let settled = false;

  const settle = (cut: boolean) => {
    if (settled) return;
    settled = true;
    const whole = Buffer.concat(chunks, Math.min(total, maxBytes));
    done({
      status: response.statusCode ?? 0,
      headers: Object.fromEntries(
        Object.entries(response.headers).map(([name, value]): [string, string | undefined] => [
          name,
          Arr.isArray(value) ? value.join(", ") : value,
        ]),
      ),
      bytes: new Uint8Array(whole.buffer, whole.byteOffset, whole.byteLength),
      cut,
    });
  };

  response.on("data", (chunk: Buffer) => {
    total += chunk.byteLength;
    chunks.push(chunk);

    if (total > maxBytes) {
      settle(true);
      response.destroy();
    }
  });
  response.on("end", () => settle(false));
  response.on("error", () => {
    if (!settled) {
      settled = true;
      done(HOP_FAILURE.UNREAD);
    }
  });
}

export const nodeLinkReach: HopTransport = ({ url, headers, maxBytes }) =>
  Effect.callback<HopAnswer | typeof HOP_FAILURE.REFUSED | typeof HOP_FAILURE.UNREAD>((resume) => {
    const sent = request(url, { method: "GET", headers, agent }, (response) =>
      boundedBody(response, maxBytes, (answer) => resume(Effect.succeed(answer))),
    );

    sent.on("error", (error: Error) =>
      resume(
        Effect.succeed(
          REFUSED_BY_AGENT.test(error.message) ? HOP_FAILURE.REFUSED : HOP_FAILURE.UNREAD,
        ),
      ),
    );
    sent.end();

    return Effect.sync(() => sent.destroy());
  });
