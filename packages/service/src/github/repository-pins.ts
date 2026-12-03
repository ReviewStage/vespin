import { listRepositoryPins, setRepositoryPin } from "@repo/database/models/repository-pin-store";
import { Effect, Option } from "effect";
import { recordServerEvent, SERVER_EVENT } from "../events/server-events.js";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../http/http-effect.js";

export const readRepositoryPins = Effect.fn("web/readRepositoryPins")(function* (userId: string) {
  return { pins: yield* hostedStoreOrUnavailable(listRepositoryPins(userId)) };
});

export const pinRepository = Effect.fn("web/pinRepository")(function* (
  userId: string,
  repository: string,
  pinned: boolean,
) {
  const set = yield* hostedStoreOrUnavailable(setRepositoryPin(userId, repository, pinned));

  if (Option.isNone(set)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

  if (set.value.txid !== undefined) {
    yield* recordServerEvent(SERVER_EVENT.REPOSITORY_PIN, { userId }, { pinned });
  }

  return set.value;
});
