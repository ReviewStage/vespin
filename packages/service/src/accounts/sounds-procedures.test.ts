import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { user } from "@repo/database/schemas/auth";
import { getTestDB, openAccount } from "@repo/database/testing";
import { SOUND_CLIP_QUERY } from "@repo/features/sound-clip-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { HTTP_METHOD, sha256Hex, type WireRecord } from "@repo/wire";
import { ACCOUNT_PATH } from "@repo/wire/account";
import { noNetwork } from "@repo/wire/testing";
import { eq } from "drizzle-orm";
import { Clock, Context, Duration, Effect, Layer, Schema } from "effect";
import { Base64 } from "effect/encoding";
import { TestClock } from "effect/testing";
import { dueCheckListener, republishOverdueDueChecks } from "../due-checks/due-checks.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { sessionOfBearer } from "../testing/bearer-session.js";
import { memoryBlobStore } from "../testing/blob-store-fake.js";
import { hostedAnswer } from "../testing/hosted-route.js";
import { soundsProcedures } from "./sounds-procedures.js";

const ORIGIN = "https://app.test";
const WAV = new Uint8Array([0x52, 0x49, 0x46, 0x46, 4, 0, 0, 0, 0x57, 0x41, 0x56, 0x45]);
const WAV_TYPE = "audio/wav";

const blobs = memoryBlobStore();

const services = Layer.provideMerge(
  dueCheckListener,
  Layer.mergeAll(getTestDB(), blobs.layer, noNetwork, memorySandbox().layer),
);

const procedures = soundsProcedures({ resolveUserId: sessionOfBearer });

const ask = (userId: string, method: string, query: string, body?: WireRecord) =>
  Effect.gen(function* () {
    const standing = yield* Effect.context<Layer.Success<typeof services>>();

    const request = new Request(new URL(`${ACCOUNT_PATH.SOUNDS}${query}`, ORIGIN), {
      method,
      headers: { authorization: `Bearer ${userId}`, "content-type": "application/json" },
      body: body === undefined ? null : JSON.stringify(body),
    });

    const response = yield* hostedAnswer(
      { account: procedures },
      Layer.succeedContext(Context.add(standing, Clock.Clock, yield* Clock.Clock)),
      request,
    );

    assert.equal(response.status, HOSTED_HTTP_STATUS.OK);

    return yield* Effect.promise(() => response.json());
  });

const AddedSchema = Schema.Struct({ sound: Schema.Struct({ id: Schema.String }) });

const addGlass = (userId: string) =>
  Effect.gen(function* () {
    const answer = yield* ask(userId, HTTP_METHOD.POST, "", {
      name: "Glass",
      clip: `data:${WAV_TYPE};base64,${Base64.encode(WAV)}`,
    });

    const { sound } = yield* Schema.decodeUnknownEffect(AddedSchema)(answer);

    return { blobKey: `sounds/${sound.id}`, query: `?${SOUND_CLIP_QUERY.ID}=${sound.id}` };
  });

it.layer(services)("an account's sound", (it) => {
  it.effect("is kept in Blob, read by its account alone, and purged once removed", () =>
    Effect.gen(function* () {
      const [owner, other] = [yield* openAccount, yield* openAccount];
      const { blobKey, query } = yield* addGlass(owner);

      assert.deepEqual(blobs.objects.get(blobKey)?.bytes, WAV);
      assert.deepEqual(yield* ask(owner, HTTP_METHOD.GET, query), {
        clip: { contentType: WAV_TYPE, base64: Base64.encode(WAV), sha256: sha256Hex(WAV) },
      });
      assert.deepEqual(yield* ask(other, HTTP_METHOD.GET, query), { clip: null });

      yield* ask(other, HTTP_METHOD.DELETE, query);
      yield* TestClock.adjust(Duration.seconds(10));
      assert.ok(blobs.objects.has(blobKey));

      yield* ask(owner, HTTP_METHOD.DELETE, query);
      yield* TestClock.adjust(Duration.seconds(10));
      assert.equal(blobs.objects.has(blobKey), false);
    }),
  );

  it.effect("is purged from Blob once its account is deleted", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const { blobKey } = yield* addGlass(owner);

      yield* (yield* Database).delete(user).where(eq(user.id, owner));
      yield* TestClock.setTime(Date.now() + Duration.toMillis(Duration.hours(1)));
      yield* republishOverdueDueChecks(yield* Clock.currentTimeMillis, 0, 10);
      yield* TestClock.adjust(Duration.seconds(10));

      assert.equal(blobs.objects.has(blobKey), false);
    }),
  );
});
