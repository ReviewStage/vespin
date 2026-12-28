import type { Agent } from "@repo/database/models/agent-store";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import { HARNESS_SPEC } from "@repo/features/harness-spec";
import { Effect } from "effect";
import type { MachinePlace } from "../machine/agent-machine.js";
import { keptFailureWords, runningLogId } from "./agent-log.js";
import { agentGitHubCredential, agentGitHubCredentials } from "./checkout.js";
import type { RunnerContext } from "./runner-context.js";
import { failureWords } from "./runner-failure.js";

export const signInRenewed = (ctx: RunnerContext, agent: Agent, place: MachinePlace) =>
  Effect.gen(function* () {
    if (ctx.harness.signInFiles === undefined || place.machine === AGENT_MACHINE.DEVICE) return;
    const files = yield* ctx.harness.signInFiles(agent);

    if (files.length > 0) yield* ctx.machine.writeHomeFiles(place, files);
  }).pipe(
    Effect.catch((failure) =>
      Effect.logWarning(
        `A ${HARNESS_SPEC[ctx.harness.harness].name} runner's sign-in was not renewed: ${keptFailureWords(failureWords(failure))}`,
      ),
    ),
  );

export const credentialRenewed = (ctx: RunnerContext, agent: Agent, place: MachinePlace) =>
  ctx.machine
    .writeGitHubCredentials(
      place,
      agentGitHubCredentials(
        agent,
        agentGitHubCredential({ userId: ctx.userId, conversationId: agent.conversationId }, agent),
      ),
    )
    .pipe(
      Effect.catch((failure) =>
        Effect.logWarning(
          `A ${HARNESS_SPEC[ctx.harness.harness].name} runner's credential was not renewed: ${keptFailureWords(failureWords(failure))}`,
        ),
      ),
      Effect.annotateLogs(runningLogId(place.running)),
    );
