import type { MemberDatabase } from "@repo/database/core/scoped-db";
import {
  dailyAutomationRuns,
  listAutomationRuns,
  listAutomationRunsBefore,
  listWorkspaceRunsBefore,
  readAutomation,
} from "@repo/database/models/automation-store";
import { AUTOMATION_BOUNDS } from "@repo/features/automation-wire";
import { hostedOperations } from "@repo/features/contract";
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
import { AUTOMATION_RUNS_HELD, automationsServed } from "../live/reads/automations.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";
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

const readableAutomation = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  rawId: string,
) {
  const id = yield* pathUuid(rawId);
  const standing = yield* hostedStoreOrUnavailable(readAutomation(db, id));

  if (Option.isNone(standing)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return standing.value;
});

export interface AutomationsProcedureSeams {
  resolveUserId: UserIdResolver;
}

export function automationsProcedures(seams: AutomationsProcedureSeams) {
  const automations = hosted.automations.use(accountMiddleware(seams.resolveUserId));

  return automations.router({
    list: automationsServed.first,

    create: handle(hostedOperations["automations.create"], function* ({ input: made, db, userId }) {
      const runsOn =
        made.proposal === undefined
          ? null
          : yield* proposedRunsOn(userId, made.workspaceId, made.proposal);

      const created = yield* createAutomationAs(
        db,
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

    read: handle(hostedOperations["automations.read"], function* ({ input, db }) {
      const automation = yield* readableAutomation(db, input.id);

      return { automation: yield* summaryOf(db, automation) };
    }),

    change: handle(
      hostedOperations["automations.change"],
      function* ({ input: { params, body: asked }, db }) {
        const automation = yield* readableAutomation(db, params.id);

        const written = yield* changeAutomationAs(
          db,
          automation,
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
      },
    ),

    remove: handle(hostedOperations["automations.remove"], function* ({ input, db }) {
      const automation = yield* readableAutomation(db, input.id);

      return {
        txid: yield* removeAutomationAs(db, automation, SERVER_AUTOMATION_SOURCE.MEMBER),
      };
    }),

    run: handle(hostedOperations["automations.run"], function* ({ input, db, userId }) {
      const automation = yield* readableAutomation(db, input.params.id);

      const ran = yield* runAutomationNowAs(
        db,
        automation,
        input.body.idempotencyKey,
        () => routedSessions(userId),
        memberAskedRun(userId),
        { payload: input.body.payload, replayRunId: input.body.replayRunId },
      );

      return {
        status: ran.made ? HOSTED_HTTP_STATUS.CREATED : HOSTED_HTTP_STATUS.OK,
        body: ran.txid === undefined ? { run: ran.run } : { run: ran.run, txid: ran.txid },
      };
    }),

    runs: handle(hostedOperations["automations.runs"], function* ({ input, db }) {
      const { id } = yield* readableAutomation(db, input.id);

      const runs = yield* hostedStoreOrUnavailable(
        input.before === undefined
          ? listAutomationRuns(db, id, AUTOMATION_RUNS_HELD)
          : listAutomationRunsBefore(db, id, input.before, AUTOMATION_RUNS_HELD),
      );

      return { runs: yield* runSummaries(db, runs) };
    }),

    runsDaily: handle(hostedOperations["automations.runsDaily"], function* ({ input, db }) {
      const { id } = yield* readableAutomation(db, input.id);

      const now = yield* Clock.currentTimeMillis;
      const today = dayOf(new Date(now));

      const requested =
        input.from !== undefined && input.to !== undefined
          ? cappedRange({ from: input.from, to: input.to }, AUTOMATION_BOUNDS.MAX_RUNS_RANGE_DAYS)
          : lastDays(today, DEFAULT_RUNS_RANGE_DAYS);

      const range = rangeThrough(requested, today);
      const from = dayStart(range.from);
      const to = dayStart(shiftedDay(range.to, 1));
      const days = yield* hostedStoreOrUnavailable(dailyAutomationRuns(db, id, from, to));

      return {
        from: range.from,
        to: range.to,
        generatedAt: now,
        days,
      };
    }),

    workspaceRuns: handle(hostedOperations["automations.workspaceRuns"], function* ({ input, db }) {
      const runs = yield* hostedStoreOrUnavailable(
        listWorkspaceRunsBefore(
          db,
          input.workspaceId,
          input.before,
          AUTOMATION_BOUNDS.WORKSPACE_RUNS_PAGE,
        ),
      );

      const summaries = yield* runSummaries(db, runs);

      return {
        runs: Arr.zipWith(runs, summaries, (run, summary) => ({
          ...summary,
          automation: { id: run.automationId, name: run.automationName },
        })),
      };
    }),
  });
}
