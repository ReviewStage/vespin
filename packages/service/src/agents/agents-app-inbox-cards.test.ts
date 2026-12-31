import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { memberDb } from "@repo/database/core/scoped-db";
import { readAgent } from "@repo/database/models/agent-store";
import {
  automationRunsOn,
  listAutomations,
  readAutomation,
} from "@repo/database/models/automation-store";
import { registerDevice } from "@repo/database/models/device-store";
import { listManagerMembers } from "@repo/database/models/manager-member-store";
import { linkSlackInstallation } from "@repo/database/models/slack-installation-store";
import { readAccountNames } from "@repo/database/models/workspace-store";
import { storeWriter } from "@repo/database/models/writer";
import { inboxItem } from "@repo/database/schemas/inbox";
import {
  DEVICE_LAYOUT,
  getTestDB,
  joinWorkspace,
  madeChiefOfStaffInPlace,
  openWorkspace,
  updateTask,
} from "@repo/database/testing";
import { HOSTED_SERVICE_PATH } from "@repo/features";
import { AGENT_MACHINE, agentAnswerSchema } from "@repo/features/agent-wire";
import { SCHEDULE_PRESET } from "@repo/features/automation-schedule";
import {
  AUTOMATION_ACTION,
  AUTOMATION_SCOPE,
  AUTOMATION_TRIGGER,
  GITHUB_TRIGGER_EVENT,
} from "@repo/features/automation-wire";
import { CLIENT_HEADER, CLIENT_PLATFORM, HOSTED_API_VERSION } from "@repo/features/client-identity";
import {
  INBOX_ASK,
  INBOX_REPLY,
  INBOX_STATUS,
  SETUP_CARD,
  setupSettleRefusal,
} from "@repo/features/inbox-wire";
import { AGENT_DEFAULT_CHOICE } from "@repo/features/models-wire";
import {
  PROPOSAL_SETUP_KEY,
  type ProposalSetupKey,
  SETUP_PROPOSAL_KIND,
  setupProposalOf,
} from "@repo/features/setup-proposal-wire";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { APP_SETTING_SCHEMA, WORKING_STYLE } from "@repo/settings";
import { SETTINGS_SEARCH_ROW } from "@repo/settings/settings-anchors";
import type { WireBoundaryInput, WireValue } from "@repo/wire";
import { and, eq } from "drizzle-orm";
import { Cause, Context, Effect, Layer, Option, Result, Schema } from "effect";
import { HttpRouter } from "effect/http";
import { expect } from "vitest";
import { writeOwnPreferences } from "../accounts/account-preferences.js";
import { accountProcedureSeams } from "../accounts/account-seams.js";
import { authApp } from "../auth/auth-app.js";
import { authDatabaseHooks } from "../auth/auth-counts.js";
import { ACTION_RESULT_STATUS, unparsedWire } from "../core.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { readOpenAsk } from "../inbox/inbox-store.js";
import { answeredAsMember } from "../inbox/member-answer.js";
import { settleSetupAsks, settleWorkspaceSetupAsks } from "../inbox/setup-asks.js";
import type { WebServices } from "../runtime.js";
import { SlackBot, SlackBotFailure, type SlackWebApi, slackBotOver } from "../slack/slack-bot.js";
import { managerOpened } from "../testing/agents-app-inbox-rig.js";
import {
  openAskOf,
  openInbox,
  readAnswer,
  request,
  TASK_INBOX,
} from "../testing/agents-app-support.js";
import { CONNECT_GMAIL, managerCall } from "../testing/inbox-asks.js";
import { AUTOMATION_TOOL_REFUSAL, runSaveOrProposeAutomation } from "./automation-tools.js";
import { CREATE_MANAGER_REFUSAL, runCreateOrProposeManager } from "./coder-host/manager-create.js";
import { NativeAgentSessions } from "./coder-host/runtime-sessions.js";
import { CODER_TOOL_SET } from "./coder-host/tool-set.js";

const readMade = Schema.decodeUnknownSync(
  Schema.Struct({ automation: Schema.Struct({ id: Schema.String }) }),
);

it.layer(getTestDB())("the developer's inbox: setup and proposal cards", (it) => {
  it.effect(
    "a setup card's X declines it through the answer path and its agent hears it, though it takes no other answer from the member",
    () =>
      Effect.gen(function* () {
        const { post, message, read, transcript } = yield* openInbox();
        const asked = yield* post(CONNECT_GMAIL);
        assert.ok(Result.isSuccess(asked));
        const { id } = asked.success;
        const askId = openAskOf(asked.success);

        const sent = (reply: string) =>
          Effect.map(
            message(id, { text: "", clientKey: randomUUID(), answers: { ask: askId, reply } }),
            (answered) => answered.status,
          );

        assert.deepEqual(
          [yield* sent(INBOX_REPLY.DONE), yield* sent(INBOX_REPLY.DECLINED)],
          [HOSTED_HTTP_STATUS.BAD_REQUEST, HOSTED_HTTP_STATUS.OK],
        );
        assert.equal(
          (yield* read()).items.find((each) => each.id === id)?.status,
          INBOX_STATUS.ANSWERED,
        );
        assert.ok(
          (yield* transcript()).lines.some((line) =>
            line?.includes(" chose Not now, so nothing changed."),
          ),
        );
      }),
  );

  it.effect(
    "a setup card is pressed by its addressee alone, never an outsider or a teammate, a workspace admin included",
    () =>
      Effect.gen(function* () {
        const { owner, other, task, ask, post, read, message } = yield* openInbox();

        const asked = yield* post({
          key: "rename-workspace",
          title: "Rename the workspace",
          body: "Rename the workspace to Acme.",
          ask: {
            type: INBOX_ASK.SETUP,
            card: SETUP_CARD.CONFIRM,
            key: SETTINGS_SEARCH_ROW.WORKSPACE_RENAME,
            title: "Rename the workspace",
            change: { from: "Old", to: "Acme" },
          },
          needsReply: false,
        });

        assert.ok(Result.isSuccess(asked));
        const { id } = asked.success;
        const askId = openAskOf(asked.success);

        const press = (reply: string, bearer: string) =>
          Effect.map(
            message(
              id,
              { text: "", clientKey: randomUUID(), answers: { ask: askId, reply } },
              bearer,
            ),
            (answered) => answered.status,
          );

        const { NOT_FOUND, FORBIDDEN, OK } = HOSTED_HTTP_STATUS;
        const seen = yield* ask(request(TASK_INBOX, other, { id: task.id }));

        assert.deepEqual(
          [seen.status, yield* press(INBOX_REPLY.APPROVED, other)],
          [NOT_FOUND, NOT_FOUND],
        );

        yield* joinWorkspace(task.workspaceId, other, WORKSPACE_ROLE.ADMIN);

        assert.deepEqual(
          [
            yield* press(INBOX_REPLY.APPROVED, other),
            yield* press(INBOX_REPLY.DECLINED, other),
            (yield* read()).items.find((each) => each.id === id)?.status,
            yield* press(INBOX_REPLY.APPROVED, owner),
          ],
          [FORBIDDEN, FORBIDDEN, INBOX_STATUS.OPEN, OK],
        );
      }),
  );

  it.effect("linking GitHub to the account settles its open GitHub setup card", () =>
    Effect.gen(function* () {
      const { owner, post, read, run } = yield* openInbox();

      const asked = yield* post({
        ...CONNECT_GMAIL,
        key: "connect-github",
        ask: { ...CONNECT_GMAIL.ask, key: "github", title: "Connect GitHub" },
      });

      assert.ok(Result.isSuccess(asked));

      const linkGitHub = async () => {
        await authDatabaseHooks.account.create.after({ userId: owner, providerId: "github" });

        return new Response(null);
      };

      const noWorkspaces = {
        createOrganization: () => Effect.fail(new Cause.UnknownError("no workspace is made here")),
      };

      const services = yield* run(Effect.context<WebServices>());

      const { handler, dispose } = HttpRouter.toWebHandler(
        authApp(linkGitHub, noWorkspaces).pipe(
          HttpRouter.provideRequest(Layer.succeedContext(services)),
        ),
        { disableLogger: true },
      );

      yield* Effect.promise(() =>
        handler(new Request("https://app.test/api/auth/link-social", { method: "POST" })),
      );
      yield* Effect.promise(() => dispose());

      assert.equal(
        (yield* read()).items.find((each) => each.id === asked.success.id)?.status,
        INBOX_STATUS.ANSWERED,
      );
    }),
  );

  it.effect(
    "a connect settles the open setup card for that provider only as the member it waits on, and its agent hears it connected",
    () =>
      Effect.gen(function* () {
        const { owner, other, task, post, read, transcript, run } = yield* openInbox();
        const asked = yield* post(CONNECT_GMAIL);
        assert.ok(Result.isSuccess(asked));
        yield* joinWorkspace(task.workspaceId, other);
        yield* updateTask(owner, task.id, { assigneeId: other });

        const status = Effect.map(
          read(),
          ({ items }) => items.find((each) => each.id === asked.success.id)?.status,
        );

        yield* run(settleSetupAsks(owner, "gmail"));
        const afterOwner = yield* status;
        yield* run(settleSetupAsks(other, "gmail"));

        assert.deepEqual([afterOwner, yield* status], [INBOX_STATUS.OPEN, INBOX_STATUS.ANSWERED]);
        assert.ok((yield* transcript()).lines.some((line) => line?.includes(" connected Gmail.")));
      }),
  );

  it.effect(
    "a setup card's answer stands, sent again or not, where the agent cannot be woken from that route",
    () =>
      Effect.gen(function* () {
        const { owner, post, read, run } = yield* openInbox();
        const asked = yield* post({ ...CONNECT_GMAIL, needsReply: true });
        assert.ok(Result.isSuccess(asked));
        const itemId = asked.success.id;
        const askId = Option.getOrThrow(yield* readOpenAsk(yield* memberDb(owner), itemId)).id;
        const services = yield* run(Effect.context<WebServices>());

        const answer = {
          text: "",
          clientKey: randomUUID(),
          attachments: [],
          answers: { ask: askId, reply: INBOX_REPLY.DONE },
          refusalOf: setupSettleRefusal,
        };

        const sent = Effect.provideContext(
          answeredAsMember(
            storeWriter({ tools: CODER_TOOL_SET }),
            yield* memberDb(owner),
            itemId,
            answer,
          ).pipe(Effect.ignore),
          Context.omit(NativeAgentSessions)(services),
        );

        const status = Effect.map(
          read(),
          ({ items }) => items.find((each) => each.id === itemId)?.status,
        );

        yield* sent;
        const once = yield* status;
        yield* sent;

        assert.deepEqual([once, yield* status], [INBOX_STATUS.ANSWERED, INBOX_STATUS.ANSWERED]);
      }),
  );

  it.effect(
    "a workspace setting's write settles that workspace's open setup card and leaves another workspace's open",
    () =>
      Effect.gen(function* () {
        const { owner, task, post, read, run } = yield* openInbox();

        const asked = yield* post({
          key: "rename-workspace",
          title: "Rename the workspace",
          body: "Rename the workspace to Acme.",
          ask: {
            type: INBOX_ASK.SETUP,
            card: SETUP_CARD.CONFIRM,
            key: SETTINGS_SEARCH_ROW.WORKSPACE_RENAME,
            title: "Rename the workspace",
            change: { from: "Old", to: "Acme" },
          },
          needsReply: false,
        });

        assert.ok(Result.isSuccess(asked));

        const statusNow = () =>
          Effect.map(
            read(),
            (page) => page.items.find((each) => each.id === asked.success.id)?.status,
          );

        const elsewhere = yield* openWorkspace(owner);
        yield* run(
          settleWorkspaceSetupAsks(owner, elsewhere, SETTINGS_SEARCH_ROW.WORKSPACE_RENAME),
        );
        const afterElsewhere = yield* statusNow();
        yield* run(
          settleWorkspaceSetupAsks(owner, task.workspaceId, SETTINGS_SEARCH_ROW.WORKSPACE_RENAME),
        );

        assert.deepEqual(
          [afterElsewhere, yield* statusNow()],
          [INBOX_STATUS.OPEN, INBOX_STATUS.ANSWERED],
        );
      }),
  );

  it.effect(
    "a working style saved in one workspace settles that workspace's open setup card and leaves another workspace's open",
    () =>
      Effect.gen(function* () {
        const { owner, task, post, read, run } = yield* openInbox();

        const asked = yield* post({
          key: "working-style",
          title: "Pick a working style",
          body: "Let agents work on their own.",
          ask: {
            type: INBOX_ASK.SETUP,
            card: SETUP_CARD.CONFIRM,
            key: APP_SETTING_SCHEMA.workingStyle.field,
            title: "Pick a working style",
            change: { from: WORKING_STYLE.BALANCED, to: WORKING_STYLE.AUTONOMOUS },
          },
          needsReply: false,
        });

        assert.ok(Result.isSuccess(asked));

        const statusNow = () =>
          Effect.map(
            read(),
            (page) => page.items.find((each) => each.id === asked.success.id)?.status,
          );

        const write = (workspaceId: string) =>
          run(
            Effect.flatMap(memberDb(owner), (db) =>
              writeOwnPreferences(accountProcedureSeams(), db, {
                workspaceId,
                workingStyle: WORKING_STYLE.AUTONOMOUS,
              }),
            ),
          );

        yield* write(yield* openWorkspace(owner));
        const afterElsewhere = yield* statusNow();
        yield* write(task.workspaceId);

        assert.deepEqual(
          [afterElsewhere, yield* statusNow()],
          [INBOX_STATUS.OPEN, INBOX_STATUS.ANSWERED],
        );
      }),
  );

  it.effect(
    "approving a change card for a setting Vespin no longer has is refused and leaves the card open",
    () =>
      Effect.gen(function* () {
        const { owner, post, read, message } = yield* openInbox();

        const asked = yield* post({
          key: "pull-request-footer",
          title: "Turn off the pull request footer",
          body: "Stop adding the Vespin footer to pull requests.",
          ask: {
            type: INBOX_ASK.SETUP,
            card: SETUP_CARD.CONFIRM,
            key: "workspace-pull-requests",
            title: "Say where an agent's work started",
            change: { from: "on", to: "off" },
          },
          needsReply: false,
        });

        assert.ok(Result.isSuccess(asked));
        const itemId = asked.success.id;

        const approved = yield* message(itemId, {
          text: "",
          clientKey: randomUUID(),
          answers: {
            ask: Option.getOrThrow(yield* readOpenAsk(yield* memberDb(owner), itemId)).id,
            reply: INBOX_REPLY.APPROVED,
          },
        });

        const page = yield* read();

        expect([approved.status, page.items.find((each) => each.id === itemId)?.status]).toEqual([
          HOSTED_HTTP_STATUS.BAD_REQUEST,
          INBOX_STATUS.OPEN,
        ]);
      }),
  );

  it.effect(
    "a proposal card's Create makes the automation it proposes but refuses a webhook's, and a Manager created from the editor settles its card",
    () =>
      Effect.gen(function* () {
        const { owner, task, post, read, message, ask } = yield* openInbox();

        const automation = {
          repositories: [],
          name: "Morning triage",
          trigger: {
            kind: AUTOMATION_TRIGGER.SCHEDULE,
            cron: SCHEDULE_PRESET.WEEKDAYS,
            timezone: "America/New_York",
          },
          action: { kind: AUTOMATION_ACTION.AGENT, prompt: "Triage new issues." },
        };

        const manager = {
          name: "Release desk",
          runsOn: { machine: AGENT_MACHINE.VERCEL },
          model: AGENT_DEFAULT_CHOICE.model,
          effort: "high",
        };

        const proposals = {
          [PROPOSAL_SETUP_KEY.AUTOMATION]: {
            kind: SETUP_PROPOSAL_KIND.AUTOMATION,
            request: automation,
            runsOn: null,
          },
          [PROPOSAL_SETUP_KEY.MANAGER]: { kind: SETUP_PROPOSAL_KIND.MANAGER, request: manager },
        };

        const proposed = (
          key: ProposalSetupKey,
          subject: string,
          proposal: WireValue = proposals[key],
        ) =>
          Effect.gen(function* () {
            const asked = yield* post({
              key: `propose-${subject}`,
              title: "A proposal",
              body: "Approve it to create it.",
              ask: {
                type: INBOX_ASK.SETUP,
                card: SETUP_CARD.CONFIRM,
                key,
                title: "A proposal",
                change: { from: "", to: "created" },
                subject,
                proposal,
              },
              needsReply: false,
            });

            assert.ok(Result.isSuccess(asked));

            return asked.success.id;
          });

        const statusOf = (itemId: string) =>
          Effect.map(read(), (page) => page.items.find((each) => each.id === itemId)?.status);

        const pressedSubject = randomUUID();
        const pressedItem = yield* proposed(PROPOSAL_SETUP_KEY.AUTOMATION, pressedSubject);
        const askId = Option.getOrThrow(yield* readOpenAsk(yield* memberDb(owner), pressedItem)).id;

        const pressed = yield* message(pressedItem, {
          text: "",
          clientKey: randomUUID(),
          answers: { ask: askId, reply: INBOX_REPLY.APPROVED },
        });

        const webhookSubject = randomUUID();

        const webhookItem = yield* proposed(PROPOSAL_SETUP_KEY.AUTOMATION, webhookSubject, {
          ...proposals[PROPOSAL_SETUP_KEY.AUTOMATION],
          request: { ...automation, trigger: { kind: AUTOMATION_TRIGGER.WEBHOOK } },
        });

        const webhookPressed = yield* message(webhookItem, {
          text: "",
          clientKey: randomUUID(),
          answers: {
            ask: Option.getOrThrow(yield* readOpenAsk(yield* memberDb(owner), webhookItem)).id,
            reply: INBOX_REPLY.APPROVED,
          },
        });

        const editedSubject = randomUUID();
        const editedItem = yield* proposed(PROPOSAL_SETUP_KEY.MANAGER, editedSubject);
        const before = yield* statusOf(editedItem);

        const made = yield* ask(
          request(HOSTED_SERVICE_PATH.MANAGERS, owner, {
            method: "POST",
            body: {
              ...manager,
              idempotencyKey: randomUUID(),
              workspaceId: task.workspaceId,
              name: "Release desk, edited",
              proposal: editedSubject,
            },
          }),
        );

        const madeOnPress = yield* readAutomation(yield* memberDb(owner), pressedSubject);

        assert.deepEqual(
          {
            pressed: pressed.status,
            made: Option.map(madeOnPress, (one) => one.name),
            webhook: [
              webhookPressed.status,
              yield* statusOf(webhookItem),
              Option.isSome(yield* readAutomation(yield* memberDb(owner), webhookSubject)),
            ],
            edited: [before, made.status, yield* statusOf(editedItem)],
          },
          {
            pressed: HOSTED_HTTP_STATUS.OK,
            made: Option.some("Morning triage"),
            webhook: [HOSTED_HTTP_STATUS.BAD_REQUEST, INBOX_STATUS.OPEN, false],
            edited: [INBOX_STATUS.OPEN, HOSTED_HTTP_STATUS.CREATED, INBOX_STATUS.ANSWERED],
          },
        );
      }),
  );

  it.effect(
    "an automation created from a proposal's editor runs on the machine the proposal named, when the member owns it and only one open card names it",
    () =>
      Effect.gen(function* () {
        const { owner, task, post, ask } = yield* openInbox();
        const studio = randomUUID();
        yield* registerDevice(owner, { id: studio, name: "Studio", ...DEVICE_LAYOUT });

        const automation = {
          repositories: [],
          name: "Morning triage",
          trigger: {
            kind: AUTOMATION_TRIGGER.SCHEDULE,
            cron: SCHEDULE_PRESET.WEEKDAYS,
            timezone: "America/New_York",
          },
          action: { kind: AUTOMATION_ACTION.AGENT, prompt: "Triage new issues." },
        };

        const editedOn = (deviceId: string, cards = 1) =>
          Effect.gen(function* () {
            const subject = randomUUID();

            for (const copy of Array.from({ length: cards }, (_, index) => index)) {
              const posted = yield* post({
                key: `propose-${subject}-${copy}`,
                title: "A proposal",
                body: "Approve it to create it.",
                ask: {
                  type: INBOX_ASK.SETUP,
                  card: SETUP_CARD.CONFIRM,
                  key: PROPOSAL_SETUP_KEY.AUTOMATION,
                  title: "A proposal",
                  change: { from: "", to: "created" },
                  subject,
                  proposal: {
                    kind: SETUP_PROPOSAL_KIND.AUTOMATION,
                    request: automation,
                    runsOn: { machine: AGENT_MACHINE.DEVICE, deviceId },
                  },
                },
                needsReply: false,
              });

              assert.ok(Result.isSuccess(posted));
            }

            const made = yield* ask(
              request(HOSTED_SERVICE_PATH.AUTOMATIONS, owner, {
                method: "POST",
                body: {
                  ...automation,
                  workspaceId: task.workspaceId,
                  name: "Morning triage, edited",
                  proposal: subject,
                },
              }),
            );

            return Option.map(
              yield* readAutomation(yield* memberDb(owner), readMade(made.body).automation.id),
              automationRunsOn,
            );
          });

        assert.deepEqual(
          {
            owned: yield* editedOn(studio),
            unowned: yield* editedOn(randomUUID()),
            twoCards: yield* editedOn(studio, 2),
          },
          {
            owned: Option.some({ machine: AGENT_MACHINE.DEVICE, deviceId: studio }),
            unowned: Option.some(null),
            twoCards: Option.some(null),
          },
        );
      }),
  );

  it.effect(
    "saving an automation on Slack channels is refused until the workspace connects Slack, and saving or resuming one joins the bot to a public one and says which need an invite",
    () =>
      Effect.gen(function* () {
        const { owner, manager, run } = yield* managerOpened;
        const joined: (string | undefined)[] = [];

        const slack: SlackWebApi = (method, args) => {
          if (method === "conversations.join") {
            joined.push(args.channel);

            return Effect.succeed({ ok: true });
          }

          return method === "conversations.list"
            ? Effect.succeed({
                ok: true,
                channels: [
                  { id: "C0001", name: "release", is_member: true },
                  { id: "C0002", name: "feedback", is_member: false },
                  { id: "G0001", name: "founders", is_member: true, is_private: true },
                ],
              })
            : Effect.fail(new SlackBotFailure({ method }));
        };

        const save = run(
          runSaveOrProposeAutomation(
            { ...managerCall(manager), clientKey: randomUUID() },
            unparsedWire({
              name: "Feedback triage",
              prompt: "Triage the post.",
              trigger: {
                kind: AUTOMATION_TRIGGER.INTEGRATION,
                provider: "slack",
                event: "message-posted",
                filters: { channel: ["#release", "#Feedback", "founders", "elsewhere"] },
              },
              repositories: [],
              model: AGENT_DEFAULT_CHOICE.model,
              effort: AGENT_DEFAULT_CHOICE.effort,
              scope: AUTOMATION_SCOPE.PERSONAL,
              archiveSuccessful: false,
              runsOn: { machine: AGENT_MACHINE.VERCEL },
            }),
            () => assert.fail("the sandbox was opened"),
          ).pipe(Effect.provideService(SlackBot, slackBotOver(slack))),
        );

        expect(yield* save).toEqual({
          status: ACTION_RESULT_STATUS.REJECTED,
          reason: AUTOMATION_TOOL_REFUSAL.SLACK_TRIGGER_NOT_CONNECTED,
        });

        yield* linkSlackInstallation({
          organizationId: manager.organizationId,
          teamId: "T0001",
          teamName: "Team",
          teamUrl: "https://team.slack.com/",
          userId: owner,
        });

        const saved = yield* save;

        expect(saved).toMatchObject({
          status: ACTION_RESULT_STATUS.ACCEPTED,
          slackChannels: [
            { channel: "#release", status: "joined" },
            { channel: "#Feedback", status: "joined" },
            { channel: "founders", status: "needs-invite" },
            { channel: "elsewhere", status: "needs-invite" },
          ],
        });
        expect(joined).toEqual(["C0002"]);

        yield* run(
          runSaveOrProposeAutomation(
            { ...managerCall(manager), clientKey: randomUUID() },
            unparsedWire({ automationId: readMade(saved).automation.id, enabled: true }),
            () => assert.fail("the sandbox was opened"),
          ).pipe(Effect.provideService(SlackBot, slackBotOver(slack))),
        );
        expect(joined).toEqual(["C0002", "C0002"]);
      }),
  );

  it.effect(
    "an automation the Manager proposes is made only when the member presses Create on its card, as its card's one line named it, one creation would refuse posts no card, and a proposed Manager's card stays a title alone",
    () =>
      Effect.gen(function* () {
        const { owner, manager, db, message, run } = yield* managerOpened;

        const triage = {
          name: "Morning triage",
          prompt: "Triage the issues opened overnight.",
          trigger: {
            kind: AUTOMATION_TRIGGER.SCHEDULE,
            cron: SCHEDULE_PRESET.WEEKDAYS,
            timezone: "UTC",
          },
          repositories: [],
          model: AGENT_DEFAULT_CHOICE.model,
          effort: AGENT_DEFAULT_CHOICE.effort,
          scope: AUTOMATION_SCOPE.PERSONAL,
          archiveSuccessful: false,
          runsOn: { machine: AGENT_MACHINE.VERCEL },
        };

        const propose = (input: WireBoundaryInput) =>
          run(
            runSaveOrProposeAutomation(
              { ...managerCall(manager), clientKey: randomUUID() },
              unparsedWire(input),
              () => assert.fail("the sandbox was opened"),
            ),
          );

        const refused = [
          yield* propose({
            ...triage,
            trigger: {
              kind: AUTOMATION_TRIGGER.GITHUB,
              event: GITHUB_TRIGGER_EVENT.ISSUE_OPENED,
              senders: ["people"],
            },
            propose: true,
          }),
          yield* propose({ ...triage, propose: "true" }),
        ];

        const cardsBefore = yield* db
          .select({ id: inboxItem.id })
          .from(inboxItem)
          .where(eq(inboxItem.agentId, manager.id));

        assert.deepEqual(
          {
            refused: refused.map((answer) => answer.status),
            cards: cardsBefore.length,
            made: (yield* listAutomations(yield* memberDb(owner))).length,
          },
          {
            refused: [ACTION_RESULT_STATUS.REJECTED, ACTION_RESULT_STATUS.REJECTED],
            cards: 0,
            made: 0,
          },
        );

        const proposed = yield* propose({ ...triage, propose: true });

        assert.equal(proposed.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(proposed));

        const items = yield* db
          .select({ id: inboxItem.id })
          .from(inboxItem)
          .where(eq(inboxItem.agentId, manager.id));

        const itemId = items[0]?.id ?? assert.fail("no card was posted");
        const open = Option.getOrThrow(yield* readOpenAsk(yield* memberDb(owner), itemId));
        assert.ok(open.ask.type === INBOX_ASK.SETUP && open.ask.subject !== undefined);
        const subject = open.ask.subject;
        const before = Option.isSome(yield* readAutomation(yield* memberDb(owner), subject));

        const pressed = yield* message(itemId, {
          text: "",
          clientKey: randomUUID(),
          answers: { ask: open.id, reply: INBOX_REPLY.APPROVED },
        });

        assert.deepEqual(
          {
            key: open.ask.key,
            title: open.ask.title,
            detail: open.ask.detail,
            facts: open.ask.facts,
            before,
            pressed: pressed.status,
            made: Option.map(
              yield* readAutomation(yield* memberDb(owner), subject),
              (one) => one.name,
            ),
          },
          {
            key: PROPOSAL_SETUP_KEY.AUTOMATION,
            title: "New automation: Morning triage",
            detail: "Weekdays at 9:00 AM",
            facts: undefined,
            before: false,
            pressed: HOSTED_HTTP_STATUS.OK,
            made: Option.some("Morning triage"),
          },
        );

        const studio = randomUUID();
        yield* registerDevice(owner, { id: studio, name: "Studio", ...DEVICE_LAYOUT });

        const proposedOn = (deviceId: string) =>
          run(
            runCreateOrProposeManager(
              { ...managerCall(manager), clientKey: randomUUID() },
              unparsedWire({
                name: "Release desk",
                personalName: "Ada",
                instructions: "Own the desktop and iOS releases.",
                model: AGENT_DEFAULT_CHOICE.model,
                effort: AGENT_DEFAULT_CHOICE.effort,
                runsOn: { machine: AGENT_MACHINE.DEVICE, deviceId },
                propose: true,
              }),
              () => assert.fail("the sandbox was opened"),
            ),
          );

        assert.equal(
          (yield* proposedOn(randomUUID())).reason,
          CREATE_MANAGER_REFUSAL.NOT_OWN_DEVICE,
        );

        const managerProposed = yield* proposedOn(studio);

        assert.equal(
          managerProposed.status,
          ACTION_RESULT_STATUS.ACCEPTED,
          JSON.stringify(managerProposed),
        );

        const cards = yield* db
          .select({ id: inboxItem.id })
          .from(inboxItem)
          .where(eq(inboxItem.agentId, manager.id));

        const managerCard = cards.find((card) => card.id !== itemId) ?? assert.fail("no card");

        const asked = Option.getOrThrow(
          yield* readOpenAsk(yield* memberDb(owner), managerCard.id),
        ).ask;

        assert.ok(asked.type === INBOX_ASK.SETUP);

        const proposal = setupProposalOf(asked);
        assert.ok(proposal?.kind === SETUP_PROPOSAL_KIND.MANAGER);

        assert.deepEqual(
          [asked.key, asked.title, asked.detail, proposal.request.personalName],
          [PROPOSAL_SETUP_KEY.MANAGER, "New Manager: Release desk", undefined, "Ada"],
        );
        assert.deepEqual(proposal.request.runsOn, {
          machine: AGENT_MACHINE.DEVICE,
          deviceId: studio,
        });
      }),
  );

  it.effect(
    "a private Manager a Chief of Staff proposes says who it is for, and stays private to them when the member creates it, but not when they make it public",
    () =>
      Effect.gen(function* () {
        const { owner, other, manager, db, ask, message, run } = yield* managerOpened;
        yield* joinWorkspace(manager.organizationId, other);

        yield* madeChiefOfStaffInPlace(manager.id);
        const chief = Option.getOrThrow(yield* readAgent(owner, manager.id));

        const choice = { model: AGENT_DEFAULT_CHOICE.model, effort: AGENT_DEFAULT_CHOICE.effort };

        const proposed = (name: string) =>
          Effect.gen(function* () {
            const answered = yield* run(
              runCreateOrProposeManager(
                { ...managerCall(chief), clientKey: randomUUID() },
                unparsedWire({ name, ...choice, sharedWith: [other], propose: true }),
                () => assert.fail("the sandbox was opened"),
              ),
            );

            assert.equal(answered.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(answered));

            const cards = yield* db
              .select({ id: inboxItem.id })
              .from(inboxItem)
              .where(
                and(eq(inboxItem.agentId, manager.id), eq(inboxItem.title, `New Manager: ${name}`)),
              );

            const itemId = cards[0]?.id ?? assert.fail("no card was posted");
            const open = Option.getOrThrow(yield* readOpenAsk(yield* memberDb(owner), itemId));
            assert.ok(open.ask.type === INBOX_ASK.SETUP && open.ask.subject !== undefined);

            return { itemId, askId: open.id, subject: open.ask.subject, asked: open.ask };
          });

        const membersOf = (agentId: string) =>
          Effect.map(listManagerMembers(agentId), (members) =>
            members.map(({ userId }) => userId).sort(),
          );

        const both = [owner, other].sort();
        const pressed = yield* proposed("Fundraise");
        const names = yield* readAccountNames([other]);
        assert.equal(pressed.asked.detail, `Only you and ${names.get(other)}`);

        const approved = yield* message(pressed.itemId, {
          text: "",
          clientKey: randomUUID(),
          answers: { ask: pressed.askId, reply: INBOX_REPLY.APPROVED },
        });

        assert.equal(approved.status, HOSTED_HTTP_STATUS.OK, JSON.stringify(approved.body));
        assert.deepEqual(yield* membersOf(pressed.subject), both);

        const createdFrom = (name: string, subject: string) => {
          const creating = request(HOSTED_SERVICE_PATH.MANAGERS, owner, {
            method: "POST",
            body: {
              ...choice,
              name,
              runsOn: { machine: AGENT_MACHINE.VERCEL },
              idempotencyKey: randomUUID(),
              workspaceId: manager.organizationId,
              proposal: subject,
            },
          });

          const headers = new Headers(creating.headers);
          headers.set(CLIENT_HEADER.CLIENT, `${CLIENT_PLATFORM.DESKTOP}/0.24.0`);
          headers.set(CLIENT_HEADER.API_VERSION, String(HOSTED_API_VERSION));

          return ask(new Request(creating, { headers }));
        };

        const edited = (name: string) =>
          Effect.gen(function* () {
            const { subject } = yield* proposed(name);
            const made = yield* createdFrom(name, subject);
            const { agent } = readAnswer(agentAnswerSchema, HOSTED_HTTP_STATUS.CREATED, made);

            return yield* membersOf(agent.id);
          });

        assert.deepEqual(yield* edited("Hiring"), []);
      }),
  );
});
