import assert from "node:assert/strict";
import { type RunnerHandshake, type RunnerProtocolRefusal, valueFromJsonText } from "@repo/wire";
import { type FakeResponder, fakeHttpClientLayer } from "@repo/wire/testing";
import { CANONICAL_CALLS_KEY, canonicalCallsOf } from "@repo/wire/ui-messages";
import { Deferred, Exit } from "effect";
import {
  RUNNER_EVENTS_MAX_BYTES,
  type RunnerEvent,
  type RunnerPictureAnswer,
} from "../protocol.js";

export const ANSWER = {
  TAKE: "take",
  SERVER_ERROR: "server_error",
  TAKE_THEN_FAIL: "take_then_fail",
  UNREACHABLE: "unreachable",
  REFUSE: "refuse",
} as const;

export type Answer = (typeof ANSWER)[keyof typeof ANSWER];

export function nativeEvents(events: readonly RunnerEvent[]): readonly RunnerEvent[] {
  return events.map((event) => {
    const message = { ...event.message };
    Reflect.deleteProperty(message, CANONICAL_CALLS_KEY);

    return { ...event, message };
  });
}

export function canonicalToolsOf(events: readonly RunnerEvent[]): readonly string[] {
  return events.flatMap(({ message }) =>
    [...canonicalCallsOf(valueFromJsonText(JSON.stringify(message)) ?? null).values()].map(
      ({ tool, output }) => (output === undefined ? `${tool} running` : `${tool} answered`),
    ),
  );
}

function mcpAnswer(tools: readonly unknown[], init: RequestInit): Response {
  if (init.method !== "POST") return new Response(null, { status: 405 });
  const asked = JSON.parse(String(init.body));

  if (asked.id === undefined) return new Response(null, { status: 202 });

  const result =
    asked.method === "initialize"
      ? {
          protocolVersion: asked.params.protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: "team", version: "1" },
        }
      : { tools };

  return Response.json({ jsonrpc: "2.0", id: asked.id, result });
}

export function makeFakeService(options: {
  readonly url: string;
  readonly firstSequence: number;
  readonly answers?: readonly Answer[] | undefined;
  readonly watchFor?: string | undefined;
  readonly picturesUrl?: string | undefined;
  readonly protocolRefused?: string | undefined;
  readonly mcp?: { readonly url: string; readonly tools: readonly unknown[] } | undefined;
}) {
  const answers = options.answers ?? [];
  const applied: RunnerEvent[] = [];
  const bearers: (string | null)[] = [];
  const bodies: string[] = [];
  const pictures: Uint8Array[] = [];
  const handshakes: RunnerHandshake[] = [];
  let posts = 0;
  const seen = Deferred.makeUnsafe<void>();

  const respond: FakeResponder = async (url, init) => {
    if (url === options.picturesUrl) {
      const bytes = new Uint8Array(await new Response(init.body).arrayBuffer());
      pictures.push(bytes);
      const picture = { id: `picture-${pictures.length}`, byteCount: bytes.byteLength };

      return Response.json({ picture } satisfies RunnerPictureAnswer);
    }

    if (url === options.mcp?.url) return mcpAnswer(options.mcp.tools, init);

    assert.equal(url, options.url);
    bearers.push(new Headers(init.headers).get("authorization"));

    const attaching: { handshake?: RunnerHandshake; events: RunnerEvent[] } = JSON.parse(
      String(init.body),
    );

    if (attaching.handshake !== undefined && attaching.events.length === 0) {
      handshakes.push(attaching.handshake);

      return options.protocolRefused === undefined
        ? new Response(null, { status: 204 })
        : Response.json(
            { protocolRefused: options.protocolRefused } satisfies RunnerProtocolRefusal,
            { status: 426 },
          );
    }

    const answer = answers[posts] ?? ANSWER.TAKE;
    posts += 1;

    if (answer === ANSWER.UNREACHABLE) throw new Error("connection reset");

    if (answer === ANSWER.REFUSE) return new Response(null, { status: 401 });

    if (answer === ANSWER.SERVER_ERROR) return new Response(null, { status: 503 });
    const body = String(init.body);

    if (Buffer.byteLength(body) > RUNNER_EVENTS_MAX_BYTES) {
      return new Response(null, { status: 413 });
    }

    bodies.push(body);
    const batch: { events: RunnerEvent[] } = JSON.parse(body);
    const last = applied.at(-1)?.sequence ?? options.firstSequence - 1;

    for (const event of batch.events) {
      if (event.sequence <= last) continue;
      applied.push(event);
      const watchFor = options.watchFor;

      if (watchFor !== undefined && JSON.stringify(event.message).includes(watchFor)) {
        Deferred.doneUnsafe(seen, Exit.void);
      }
    }

    return new Response(null, { status: answer === ANSWER.TAKE_THEN_FAIL ? 500 : 204 });
  };

  return {
    layer: fakeHttpClientLayer(respond),
    respond,
    applied,
    bearers,
    bodies,
    pictures,
    handshakes,
    posts: () => posts,
    seen: Deferred.await(seen),
  };
}
