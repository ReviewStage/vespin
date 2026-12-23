import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { parseKeyRing, sealProviderKey } from "@repo/database/models/provider-key-seal";
import { saveProviderKey } from "@repo/database/models/provider-key-store";
import { user } from "@repo/database/schemas/auth";
import { hostedUsage } from "@repo/database/schemas/usage";
import { getTestDB, openWorkspace } from "@repo/database/testing";
import { PROVIDER_KEY_KIND, PROVIDER_KEY_PROVIDER } from "@repo/features/provider-key-wire";
import type { WireBoundaryInput } from "@repo/wire";
import { HTTP_STATUS, jsonResponse, recordingHttpClient } from "@repo/wire/testing";
import { eq } from "drizzle-orm";
import { Cause, type Context, Effect, Layer, Logger, Option, Redacted, Result } from "effect";
import { HostedEnvironment, type HostedEnvironmentValues } from "../environment.js";
import { recordingProductAnalytics } from "../events/server-events.js";
import { HOSTED_API_ERROR, HOSTED_HTTP_STATUS } from "../http/http.js";
import type { WebServices } from "../runtime.js";
import { hostedFetchAsClient } from "../testing/hosted-client.js";
import { dictationProcedures } from "./dictation-procedures.js";

const ANALYTICS = recordingProductAnalytics();

const ORIGIN = "https://app.test";
const DICTATION_PATH = "/api/dictation";
const OPENAI_KEY = "sk-proj-account-test-key-0000000000000dict";
const VESPIN_VOICE_KEY = "vespin-voice-test-key";

const RING = `1:${Buffer.alloc(32, 3).toString("base64")}`;

const CLIP = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01]);
const CLIP_BASE64 = Buffer.from(CLIP).toString("base64");

const SAID = "Run pnpm install in apps/web, then open useEffect.";
const KEYWORDS = ["luke", "Composer dictation", "apps/web/server/dictation-app.ts"];

const NO_ENVIRONMENT: HostedEnvironmentValues = {
  posthogPersonalApiKey: undefined,
  posthogProjectId: undefined,
  posthogApiHost: undefined,
  posthogProjectApiKey: undefined,
  posthogIngestHost: undefined,
  cronSecret: undefined,
  githubWebhookSecret: undefined,
  providerKeyEncryptionKeys: undefined,
  titleAnthropicApiKey: undefined,
  voiceOpenAiApiKey: undefined,
  suggestionsOpenAiApiKey: undefined,
  previewApiKeys: {},
  onPreview: false,
};

interface Answer {
  readonly status: number;
  readonly body: WireBoundaryInput;
}

type ModelAnswer =
  | { readonly text: string; readonly seconds?: number }
  | { readonly status: number }
  | { readonly unreachable: true };

function modelResponse(answer: ModelAnswer): Response {
  if ("unreachable" in answer) throw new Error("connection refused");

  if ("status" in answer) return jsonResponse({ error: { message: SAID } }, answer.status);

  const usage =
    answer.seconds === undefined ? undefined : { type: "duration", seconds: answer.seconds };

  return jsonResponse({
    text: answer.text,
    languages: ["en"],
    ...(usage === undefined ? undefined : { usage }),
  });
}

const saveOwnKey = (userId: string, key: string) =>
  Effect.gen(function* () {
    const ring = parseKeyRing(Redacted.make(RING));
    assert.ok(Result.isSuccess(ring));

    const owner = {
      userId,
      provider: PROVIDER_KEY_PROVIDER.OPENAI,
      kind: PROVIDER_KEY_KIND.API_KEY,
    } as const;

    yield* saveProviderKey(
      userId,
      yield* openWorkspace(userId),
      owner.provider,
      owner.kind,
      sealProviderKey(ring.success, owner, Redacted.make(key)),
      "sk-…dict",
      null,
      new Date(0),
    );
  });

const openAccount = (
  options: { model?: ModelAnswer; key?: string | undefined; vespinKey?: string | undefined } = {},
) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const userId = `user-${randomUUID()}`;
    yield* db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` });
    const model = recordingHttpClient(() => modelResponse(options.model ?? { text: SAID }));
    const logged: string[] = [];

    const procedures = dictationProcedures({
      resolveUserId: (incoming) =>
        Effect.succeed(
          Option.fromNullishOr(
            incoming.headers.get("authorization") === `Bearer ${userId}` ? userId : undefined,
          ),
        ),
    });

    const key = "key" in options ? options.key : OPENAI_KEY;

    if (key !== undefined) yield* saveOwnKey(userId, key);

    const vespinKey = "vespinKey" in options ? options.vespinKey : VESPIN_VOICE_KEY;

    const ask = (request: Request) =>
      answer(procedures, request, { model: model.layer, logged, ring: RING, vespinKey });

    return { userId, ask, calls: model.requests, logged };
  });

const answer = (
  procedures: ReturnType<typeof dictationProcedures>,
  request: Request,
  seams: {
    readonly model: ReturnType<typeof recordingHttpClient>["layer"];
    readonly ring: string | undefined;
    readonly logged: string[];
    readonly vespinKey: string | undefined;
  },
) =>
  Effect.gen(function* () {
    const environment: HostedEnvironmentValues = {
      ...NO_ENVIRONMENT,
      providerKeyEncryptionKeys: seams.ring === undefined ? undefined : Redacted.make(seams.ring),
      voiceOpenAiApiKey: seams.vespinKey === undefined ? undefined : Redacted.make(seams.vespinKey),
    };

    const recorder = Logger.make(({ message, cause }) => {
      seams.logged.push(`${JSON.stringify(message)} ${Cause.pretty(cause)}`);
    });

    const services = yield* Effect.context<never>().pipe(
      Effect.provide(
        Layer.mergeAll(
          Layer.succeed(HostedEnvironment, environment),
          seams.model,
          ANALYTICS.layer,
          Logger.layer([recorder]),
        ),
      ),
    );

    // SAFETY: the dictation procedure yields the database, the clock, the environment, and the model's HTTP client alone, which the context above holds.
    const webServices = services as Context.Context<WebServices>;

    const response = yield* Effect.promise(() =>
      hostedFetchAsClient({ dictation: procedures })(request, webServices),
    );

    const text = yield* Effect.promise(() => response.text());
    // SAFETY: the route answers JSON; the test compares it as the wire value it is.
    const body = JSON.parse(text) as WireBoundaryInput;

    return { status: response.status, body } satisfies Answer;
  });

function clipRequest(
  userId: string | undefined,
  init: { method?: string; body?: WireBoundaryInput; raw?: string } = {},
) {
  const body = init.raw ?? (init.body === undefined ? undefined : JSON.stringify(init.body));

  return new Request(new URL(DICTATION_PATH, ORIGIN), {
    method: init.method ?? "POST",
    headers: {
      "content-type": "application/json",
      ...(userId === undefined ? undefined : { authorization: `Bearer ${userId}` }),
    },
    ...(body === undefined ? undefined : { body }),
  });
}

const clip = (userId: string | undefined, fields: Record<string, WireBoundaryInput> = {}) =>
  clipRequest(userId, {
    body: { audio: CLIP_BASE64, durationMs: 9_000, keywords: KEYWORDS, ...fields },
  });

const refusal = (status: number, error: string) => ({ status, body: { error } });

it.layer(getTestDB())("the dictation route", (it) => {
  it.effect("nothing of the clip, its words, or the key is logged", () =>
    Effect.gen(function* () {
      const { userId, ask, logged } = yield* openAccount({
        model: { status: HTTP_STATUS.SERVER_ERROR },
      });

      yield* ask(clip(userId));

      assert.ok(logged.length > 0, "the failure is logged");

      for (const secret of [SAID, CLIP_BASE64, OPENAI_KEY, VESPIN_VOICE_KEY, ...KEYWORDS]) {
        assert.ok(logged.every((line) => !line.includes(secret)));
      }
    }),
  );

  it.effect(
    "a request without the account's bearer, or by another method, is refused unheard",
    () =>
      Effect.gen(function* () {
        const { userId, ask, calls } = yield* openAccount();

        const anonymous = yield* ask(clip(undefined));
        const stranger = yield* ask(clip(`user-${randomUUID()}`));
        const read = yield* ask(clipRequest(userId, { method: "GET" }));

        const unauthorized = refusal(
          HOSTED_HTTP_STATUS.UNAUTHORIZED,
          HOSTED_API_ERROR.INVALID_TOKEN,
        );

        assert.deepEqual([anonymous, stranger], [unauthorized, unauthorized]);
        assert.deepEqual(
          read,
          refusal(HOSTED_HTTP_STATUS.METHOD_NOT_ALLOWED, HOSTED_API_ERROR.METHOD_NOT_ALLOWED),
        );
        assert.equal(calls.length, 0);
      }),
  );

  it.effect(
    "a clip is transcribed on Vespin's own OpenAI key, never the key a member saved, a member with no key can dictate too, and with no Vespin key set it is refused as unavailable unheard",
    () =>
      Effect.gen(function* () {
        const saved = yield* openAccount();
        const keyless = yield* openAccount({ key: undefined });
        const unset = yield* openAccount({ key: undefined, vespinKey: undefined });

        const heard = { status: HOSTED_HTTP_STATUS.OK, body: { text: SAID } };

        expect(yield* saved.ask(clip(saved.userId))).toEqual(heard);
        expect(yield* keyless.ask(clip(keyless.userId))).toEqual(heard);
        expect([...saved.calls, ...keyless.calls].map((call) => call.authorization)).toEqual([
          `Bearer ${VESPIN_VOICE_KEY}`,
          `Bearer ${VESPIN_VOICE_KEY}`,
        ]);

        expect(yield* unset.ask(clip(unset.userId))).toEqual(
          refusal(HOSTED_HTTP_STATUS.SERVICE_UNAVAILABLE, HOSTED_API_ERROR.UNAVAILABLE),
        );
        expect(unset.calls).toEqual([]);
      }),
  );

  it.effect("a clip's part of a second is metered as a whole one", () =>
    Effect.gen(function* () {
      const { userId, ask } = yield* openAccount();

      yield* ask(clip(userId, { durationMs: 9_250 }));

      const metered = yield* Database.use((db) =>
        db
          .select({ calls: hostedUsage.calls, seconds: hostedUsage.dictationSeconds })
          .from(hostedUsage)
          .where(eq(hostedUsage.userId, userId)),
      );

      expect(metered).toEqual([{ calls: 1, seconds: 10 }]);
    }),
  );

  it.effect("a clip past two minutes is refused as too large before the clip is read at all", () =>
    Effect.gen(function* () {
      const { userId, ask, calls } = yield* openAccount();

      const long = yield* ask(clip(userId, { durationMs: 120_001 }));

      assert.deepEqual(
        long,
        refusal(HOSTED_HTTP_STATUS.PAYLOAD_TOO_LARGE, HOSTED_API_ERROR.REQUEST_TOO_LARGE),
      );
      assert.equal(calls.length, 0);
    }),
  );
});
