import {
  AUTOMATION_ACCESS,
  dailyAutomationRuns,
  listAutomationRuns,
  listAutomationRunsBefore,
  listAutomations,
  listWorkspaceRunsBefore,
  readAutomation,
} from "@repo/database/models/automation-store";
import { AUTOMATION_BOUNDS } from "@repo/features/automation-wire";
import {
  cappedRange,
  dayOf,
  dayStart,
  lastDays,
  rangeThrough,
  shiftedDay,
} from "@repo/features/day-range";
import { PROPOSAL_SETUP_KEY } from "@repo/features/setup-proposal-wire";
import { Array as Arr, Clock, Effect, Option } from "effect";
import { routedSessions } from "../agents/coder-host/runtime-sessions.js";
import type { TypedTurn } from "../agents/sessions/agent-sessions.js";
import { SERVER_AUTOMATION_SOURCE } from "../events/server-events.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import {
  HOSTED_REFUSAL,
  hostedStoreOrUnavailable,
  pathUuid,
  type UserIdResolver,
} from "../http/http-effect.js";
import { proposedRunsOn } from "../inbox/proposal-confirms.js";
import { settleProposalAsk } from "../inbox/setup-asks.js";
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

const DEFAULT_RUNS_RANGE_DAYS = 30;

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
      const runsOn =
        made.proposal === undefined
          ? null
          : yield* proposedRunsOn(userId, made.workspaceId, made.proposal);

      const created = yield* createAutomationAs(
        userId,
        made,
        SERVER_AUTOMATION_SOURCE.MEMBER,
        runsOn,
        null,
      );

      yield* settleProposalAsk(
        userId,
        made.workspaceId,
        PROPOSAL_SETUP_KEY.AUTOMATION,
        made.proposal,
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
      context: { userId },
    }) {
      const id = yield* pathUuid(params.id);
      const standing = yield* hostedStoreOrUnavailable(readAutomation(userId, id));

      if (Option.isNone(standing)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      const written = yield* changeAutomationAs(
        userId,
        standing.value,
        asked,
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

    runsDaily: automations.runsDaily.effect(function* ({ input, context: { userId } }) {
      const id = yield* pathUuid(input.id);
      const automation = yield* hostedStoreOrUnavailable(readAutomation(userId, id));

      if (Option.isNone(automation)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      const now = yield* Clock.currentTimeMillis;
      const today = dayOf(new Date(now));

      const requested =
        input.from !== undefined && input.to !== undefined
          ? cappedRange({ from: input.from, to: input.to }, AUTOMATION_BOUNDS.MAX_RUNS_RANGE_DAYS)
          : lastDays(today, DEFAULT_RUNS_RANGE_DAYS);

      const range = rangeThrough(requested, today);
      const from = dayStart(range.from);
      const to = dayStart(shiftedDay(range.to, 1));
      const days = yield* hostedStoreOrUnavailable(dailyAutomationRuns(userId, id, from, to));

      return {
        from: range.from,
        to: range.to,
        generatedAt: now,
        days,
      };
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
