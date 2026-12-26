import { hostedOperations } from "@repo/features/contract";
import { Effect, Redacted } from "effect";
import { readAccountPerson } from "../accounts/account-person.js";
import { text as trimmedText, type UnparsedWireValue } from "../core.js";
import { HostedEnvironment } from "../environment.js";
import { HOSTED_REFUSAL, type UserIdResolver } from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";
import { type EventsOptions, recordEvents } from "./events.js";

export interface EventsProcedureSeams {
  resolveUserId: UserIdResolver;
}

const recordingConfigured = Effect.gen(function* () {
  const environment = yield* HostedEnvironment;

  const projectApiKey = trimmedText(
    environment.posthogProjectApiKey === undefined
      ? undefined
      : Redacted.value(environment.posthogProjectApiKey),
  );

  if (!projectApiKey) return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);

  const recording: EventsOptions = {
    projectApiKey,
    deployment: environment.deployment,
    readPerson: readAccountPerson,
  };

  if (environment.posthogIngestHost) recording.host = environment.posthogIngestHost;

  return recording;
});

export function eventsProcedures(seams: EventsProcedureSeams) {
  const signedIn = hosted.events.use(accountMiddleware(seams.resolveUserId));

  return signedIn.router({
    record: handle(hostedOperations["events.record"], function* ({ input, userId }) {
      // SAFETY: the handler parsed the body from JSON text; the batch reader is the parser.
      const payload = input as UnparsedWireValue;

      return yield* recordEvents(userId, payload, yield* recordingConfigured);
    }),
  });
}
