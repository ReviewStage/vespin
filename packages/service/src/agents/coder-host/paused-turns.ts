import { PausedTurnListener } from "@repo/database/models/writer";
import type { SandboxRegistry } from "@repo/sandbox";
import { Effect, Layer } from "effect";
import type { HttpClient } from "effect/http";
import { turnPauseCounted } from "../../events/server-events.js";
import type { GitHubApp } from "../../github/github-app.js";
import { routedSessions } from "./runtime-sessions.js";
import { reportPauseToStarter, starterTold } from "./starter-report.js";

export const pausedTurnListener: Layer.Layer<
  PausedTurnListener,
  never,
  HttpClient.HttpClient | GitHubApp | SandboxRegistry
> = Layer.effect(
  PausedTurnListener,
  Effect.gen(function* () {
    const reach = yield* Effect.context<HttpClient.HttpClient | GitHubApp | SandboxRegistry>();

    return {
      heard: (turn) =>
        Effect.andThen(
          turnPauseCounted(turn),
          starterTold(
            "a started agent's pause at its usage limit",
            reportPauseToStarter(routedSessions, turn).pipe(Effect.provideContext(reach)),
          ),
        ),
    };
  }),
);
