import type { DatabaseServices } from "@repo/database/core/query";
import { Effect, Layer } from "effect";
import { HttpRouter } from "effect/http";
import { HostedEnvironment } from "../environment.js";
import { effectPassthrough, hostedNotFoundRoute } from "../http/http-effect.js";
import { ANY_METHOD, type WebRoutes } from "../route.js";
import { MAINTENANCE_TRANSCRIPT_SECRET_SCRUB_PATH } from "./maintenance-bounds.js";
import { handleTranscriptSecretScrub } from "./transcript-secret-scrub.js";

const transcriptSecretScrubEffect = /* @__PURE__ */ Effect.fn("web/transcriptSecretScrubEffect")(
  function* (
    request: Request,
  ): Effect.fn.Return<Response, never, DatabaseServices | HostedEnvironment> {
    const environment = yield* HostedEnvironment;

    return yield* handleTranscriptSecretScrub({
      request,
      cronSecret: environment.cronSecret,
      keys: environment.providerKeyEncryptionKeys,
    });
  },
);

export function transcriptSecretScrubApp(): WebRoutes<DatabaseServices | HostedEnvironment> {
  return Layer.mergeAll(
    HttpRouter.add(
      ANY_METHOD,
      MAINTENANCE_TRANSCRIPT_SECRET_SCRUB_PATH,
      effectPassthrough(transcriptSecretScrubEffect),
    ),
    hostedNotFoundRoute,
  );
}
