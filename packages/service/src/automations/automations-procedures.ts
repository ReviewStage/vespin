import {
  AUTOMATION_ACCESS,
  listAutomationRuns,
  listAutomationRunsBefore,
  listAutomations,
  listWorkspaceRunsBefore,
  readAutomation,
} from "@repo/database/models/automation-store";
import { AUTOMATION_BOUNDS } from "@repo/features/automation-wire";
import { Array as Arr, Effect, Option } from "effect";
import { routedSessions } from "../agents/coder-host/runtime-sessions.js";
import type { TypedTurn } from "../agents/sessions/agent-sessions.js";
import { switchedOffServers } from "../custom-mcp/custom-switches.js";
import { SERVER_AUTOMATION_SOURCE } from "../events/server-events.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import {
  HOSTED_REFUSAL,
  hostedStoreOrUnavailable,
  pathUuid,
  type UserIdResolver,
} from "../http/http-effect.js";
import { AUTOMATION_RUNS_HELD } from "../live/reads/automations.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import {
  changeAutomationAs,
  createAutomationAs,
  memberAskedRun,
  removeAutomationAs,
  runAutomationNowAs,
  runSummaries,
  summaryOf,
} from "./automation-writes.js";

export interface AutomationsProcedureSeams {
  resolveUserId: UserIdResolver;
}

export function automationsProcedures(seams: AutomationsProcedureSeams) {
  const automations = hosted.automations.use(accountMiddleware(seams.resolveUserId));

  return {
    list: automations.list.effect(function* ({ input, context }) {
      const listed =
        input.taskId === undefined
          ? yield* hostedStoreOrUnavailable(
              listAutomations(context.userId, { organizationId: input.workspaceId }),
            )
          : [];

      const summaries = yield* Effect.forEach(listed, (each) => summaryOf(context.userId, each));

      return { automations: summaries };
    }),

    create: automations.create.effect(function* ({ input: made, context: { userId } }) {
      const created = yield* createAutomationAs(
        userId,
        made,
        SERVER_AUTOMATION_SOURCE.MEMBER,
        null,
      );

      return {
        automation: created.automation,
        ...(created.webhookSecret === undefined
          ? undefined
          : { webhookSecret: created.webhookSecret }),
        ...(created.txid === undefined ? undefined : { txid: created.txid }),
      };
    }),

    read: automations.read.effect(function* ({ input, context: { userId } }) {
      const id = yield* pathUuid(input.id);
      const standing = yield* hostedStoreOrUnavailable(readAutomation(userId, id));

      if (Option.isNone(standing)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      return { automation: yield* summaryOf(userId, standing.value) };
    }),

    change: automations.change.effect(function* ({
      input: { params, body: asked },
      context: { userId, request },
    }) {
      const id = yield* pathUuid(params.id);
      const standing = yield* hostedStoreOrUnavailable(readAutomation(userId, id));

      if (Option.isNone(standing)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
      const { action } = asked;

      const disabledServers =
        action?.disabledServers === undefined
          ? undefined
          : switchedOffServers(
              request,
              standing.value.action.disabledServers ?? [],
              action.disabledServers,
            );

      if (action?.disabledServers !== undefined && disabledServers === undefined)
        return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

      const written = yield* changeAutomationAs(
        userId,
        standing.value,
        action === undefined || disabledServers === undefined
          ? asked
          : { ...asked, action: { ...action, disabledServers } },
        SERVER_AUTOMATION_SOURCE.MEMBER,
        undefined,
      );

      return {
        automation: written.automation,
        ...(written.webhookSecret === undefined
          ? undefined
          : { webhookSecret: written.webhookSecret }),
        ...(written.txid === undefined ? undefined : { txid: written.txid }),
      };
    }),

    remove: automations.remove.effect(function* ({ input, context: { userId } }) {
      const id = yield* pathUuid(input.id);
      const standing = yield* hostedStoreOrUnavailable(readAutomation(userId, id));

      if (Option.isNone(standing)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      return {
        txid: yield* removeAutomationAs(userId, standing.value, SERVER_AUTOMATION_SOURCE.MEMBER),
      };
    }),

    run: automations.run.effect(function* ({ input, context }) {
      const { userId } = context;
      const id = yield* pathUuid(input.params.id);
      const key = input.body.idempotencyKey;

      const automation = yield* hostedStoreOrUnavailable(
        readAutomation(userId, id, AUTOMATION_ACCESS.RUN),
      );

      if (Option.isNone(automation)) {
        const readable = yield* hostedStoreOrUnavailable(readAutomation(userId, id));

        return yield* Effect.fail(
          Option.isSome(readable) ? HOSTED_REFUSAL.NOT_PERMITTED : HOSTED_REFUSAL.NOT_FOUND,
        );
      }

      const ran = yield* runAutomationNowAs(
        userId,
        automation.value,
        key,
        () => routedSessions<TypedTurn>(userId),
        memberAskedRun(userId),
        { payload: input.body.payload, replayRunId: input.body.replayRunId },
      );

      return {
        status: ran.made ? HOSTED_HTTP_STATUS.CREATED : HOSTED_HTTP_STATUS.OK,
        body: ran.txid === undefined ? { run: ran.run } : { run: ran.run, txid: ran.txid },
      };
    }),

    runs: automations.runs.effect(function* ({ input, context: { userId } }) {
      const id = yield* pathUuid(input.id);
      const automation = yield* hostedStoreOrUnavailable(readAutomation(userId, id));

      if (Option.isNone(automation)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      const runs = yield* hostedStoreOrUnavailable(
        input.before === undefined
          ? listAutomationRuns(userId, id, AUTOMATION_RUNS_HELD)
          : listAutomationRunsBefore(userId, id, input.before, AUTOMATION_RUNS_HELD),
      );

      return { runs: yield* runSummaries(userId, runs) };
    }),

    workspaceRuns: automations.workspaceRuns.effect(function* ({ input, context: { userId } }) {
      const runs = yield* hostedStoreOrUnavailable(
        listWorkspaceRunsBefore(
          userId,
          input.workspaceId,
          input.before,
          AUTOMATION_BOUNDS.WORKSPACE_RUNS_PAGE,
        ),
      );

      const summaries = yield* runSummaries(userId, runs);

      return {
        runs: Arr.zipWith(runs, summaries, (run, summary) => ({
          ...summary,
          automation: { id: run.automationId, name: run.automationName },
        })),
      };
    }),
  };
}
