import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { HOSTED_API_ERROR } from "@repo/features";
import { Context, Effect, Option } from "effect";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import type { WebServices } from "../runtime.js";
import { hostedFetchAsClient } from "../testing/hosted-client.js";
import { messagesProcedures } from "./messages-procedures.js";

const ORIGIN = "https://app.test";
const USER_ID = "user-1";
const AGENT_ID = randomUUID();

const handle = hostedFetchAsClient({
  messages: messagesProcedures({
    resolveUserId: (incoming) =>
      Effect.succeed(
        Option.fromNullishOr(
          incoming.headers.get("authorization") === `Bearer ${USER_ID}` ? USER_ID : undefined,
        ),
      ),
  }),
});

const answer = (
  path: string,
  init: {
    readonly method?: string;
    readonly signedIn?: boolean;
    readonly body?: string;
    readonly contentLength?: number;
  } = {},
) =>
  Effect.gen(function* () {
    const headers = new Headers();

    if (init.signedIn !== false) headers.set("authorization", `Bearer ${USER_ID}`);

    if (init.body !== undefined) headers.set("content-type", "application/json");

    if (init.contentLength !== undefined) {
      headers.set("content-length", String(init.contentLength));
    }

    // SAFETY: every case here is refused before a procedure yields a service, so an empty context stands in for the web runtime's.
    const services = Context.empty() as Context.Context<WebServices>;

    const response = yield* Effect.promise(() =>
      handle(
        new Request(new URL(path, ORIGIN), {
          method: init.method ?? "GET",
          headers,
          ...(init.body === undefined ? undefined : { body: init.body }),
        }),
        services,
      ),
    );

    return { status: response.status, text: yield* Effect.promise(() => response.text()) };
  });

const refused = (status: number, error: string) => ({ status, text: JSON.stringify({ error }) });

const MESSAGES = `/api/agents/${AGENT_ID}/messages`;

it.effect(
  "an unsigned caller is refused as unauthenticated on every held read and write, before its input is read",
  () =>
    Effect.gen(function* () {
      const unauthenticated = refused(
        HOSTED_HTTP_STATUS.UNAUTHORIZED,
        HOSTED_API_ERROR.INVALID_TOKEN,
      );

      for (const path of [
        `${MESSAGES}?after=not-a-cursor`,
        `/api/agents/${AGENT_ID}/subagents/call-1/messages`,
      ]) {
        assert.deepEqual(yield* answer(path, { signedIn: false }), unauthenticated, path);
      }

      assert.deepEqual(
        yield* answer(MESSAGES, { method: "POST", signedIn: false, body: '{"text":7}' }),
        unauthenticated,
      );
    }),
);
