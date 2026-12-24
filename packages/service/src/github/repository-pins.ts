import type { MemberDatabase } from "@repo/database/core/scoped-db";
import { listRepositoryPins, setRepositoryPin } from "@repo/database/models/repository-pin-store";
import { Effect, Option } from "effect";
import { recordServerEvent, SERVER_EVENT } from "../events/server-events.js";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../http/http-effect.js";

export const readRepositoryPins = Effect.fn("web/readRepositoryPins")(function* (
  db: MemberDatabase,
) {
  return { pins: yield* hostedStoreOrUnavailable(listRepositoryPins(db)) };
});

export const pinRepository = Effect.fn("web/pinRepository")(function* (
  db: MemberDatabase,
  repository: string,
  pinned: boolean,
) {
  const set = yield* hostedStoreOrUnavailable(setRepositoryPin(db, repository, pinned));

  if (Option.isNone(set)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

  if (set.value.txid !== undefined) {
    yield* recordServerEvent(SERVER_EVENT.REPOSITORY_PIN, { userId: db.userId }, { pinned });
  }

  return set.value;
});
