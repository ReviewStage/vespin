import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { memberDb } from "@repo/database/core/scoped-db";
import {
  MANAGER_CHAT_OUTCOME,
  writeManagerChatMessage,
} from "@repo/database/models/manager-chat-messages";
import {
  claimSlackThreadChatRoot,
  linkSlackInstallation,
  recordSlackAgentThread,
} from "@repo/database/models/slack-installation-store";
import { writePage } from "@repo/database/models/task-pages";
import { SLACK_THREAD_ORIGIN } from "@repo/database/storage-vocabulary";
import {
  createTask,
  getTestDB,
  openAccount,
  openManagerAgent,
  openWorkspace,
} from "@repo/database/testing";
import { LINK_DESTINATION, linkOf } from "@repo/features/link-grammar";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { PAGE_SANDBOX_ORIGIN } from "@repo/features/page-frame";
import { PAGE_OWNER, PAGE_SHOWER, type PageOwner } from "@repo/features/page-wire";
import { standalonePageDocument } from "@repo/features/standalone-page-document";
import { Effect, Layer, Option, Redacted } from "effect";
import { AGENT_CALLER } from "../agents/agent-tools.js";
import { agentViewer } from "../agents/answer-reach.js";
import { ACTION_RESULT_STATUS, unparsedWire } from "../core.js";
import { PageLinks, type PageSandbox } from "../pages/page-links.js";
import { slackFileTransferFake } from "../testing/slack-file-transfer-fake.js";
import { SlackBot, type SlackWebApi, slackBotOver } from "./slack-bot.js";
import { postChatReplyToSlack } from "./slack-chat-mirror.js";
import { runSendSlackMessage } from "./slack-message-tool.js";
import { slackPageFilesOf } from "./slack-page-files.js";

const SLACK_THREAD = { channelId: "C0001", threadTs: "1700000000.000100" } as const;

const WORKSPACE_STEP = "stage";

const SANDBOX: PageSandbox = {
  origin: PAGE_SANDBOX_ORIGIN,
  key: Redacted.make("synthetic-page-link-key-for-tests-only-0000"),
  appOrigins: [],
};

function recordedSlack() {
  const named: string[] = [];
  const completed: unknown[] = [];
  const sent: string[] = [];
  const said: string[] = [];

  const api: SlackWebApi = (method, args) => {
    switch (method) {
      case "files.getUploadURLExternal":
        named.push(args.filename ?? "");

        return Effect.succeed({
          ok: true,
          upload_url: `https://files.slack.test/${String(named.length)}`,
          file_id: `F${String(named.length)}`,
        });
      case "files.completeUploadExternal":
        completed.push(JSON.parse(args.files ?? "[]"));
        said.push(JSON.stringify(args));

        return Effect.succeed({ ok: true, files: [{ id: "F1" }] });
      case "files.info":
        return Effect.succeed({
          ok: true,
          file: {
            shares: { public: { [SLACK_THREAD.channelId]: [{ ts: "1700000000.000300" }] } },
          },
        });
      case "auth.test":
        return Effect.succeed({ ok: true, team_id: "T0001", team: "Team", user_id: "UBOT" });
      case "conversations.list":
        return Effect.succeed({
          ok: true,
          channels: [{ id: SLACK_THREAD.channelId, name: "release", is_member: true }],
        });
      case "chat.postMessage":
        said.push(args.text ?? "");

        return Effect.succeed({ ok: true, channel: args.channel, ts: "1700000000.000200" });
      default:
        return Effect.succeed({ ok: true });
    }
  };

  const transfer = slackFileTransferFake({}, (_url, body) =>
    Effect.promise(() => new Response(body.stream).text()).pipe(
      Effect.flatMap((words) => Effect.sync(() => void sent.push(words))),
    ),
  );

  return { api, transfer, named, completed, sent, said };
}

it("a standalone page wears the light and dark themes and puts its policy first, ahead of anything the page leads with", () => {
  const fragment = standalonePageDocument("Plan <draft>", "<h1>Plan</h1>");

  const whole = standalonePageDocument(
    "Plan",
    "\u00a0<!DOCTYPE html><html><body><p>Hi</p></body></html>",
  );

  expect({
    opens: fragment.startsWith('<!doctype html><meta charset="utf-8">'),
    title: fragment.includes("<title>Plan &lt;draft&gt;</title>"),
    light: fragment.includes("--app-background:#ffffff"),
    dark: /@media \(prefers-color-scheme:dark\)\{:root\{--app-background:#0a0a0a/u.test(fragment),
    sealed:
      fragment.includes("connect-src 'none'") && fragment.includes("https://cdnjs.cloudflare.com"),
    body: fragment.endsWith("</style><h1>Plan</h1>"),
    whole: whole.startsWith(
      '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy"',
    ),
    wholeBody: whole.endsWith("</style><html><body><p>Hi</p></body></html>"),
  }).toEqual({
    opens: true,
    title: true,
    light: true,
    dark: true,
    sealed: true,
    body: true,
    whole: true,
    wholeBody: true,
  });
});

it.layer(getTestDB())("a Manager's Slack reply linking Pages", (it) => {
  it.effect(
    "attaches each page of its workspace once as a standalone .html file, skipping a missing or foreign page",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const workspaceId = yield* openWorkspace(owner);
        const elsewhere = yield* openWorkspace(owner);
        const manager = yield* openManagerAgent(owner, workspaceId);
        const shown = { kind: PAGE_SHOWER.AGENT, agentId: manager.id } as const;
        const task = yield* createTask(owner, { organizationId: workspaceId, name: "Q3" });
        const foreignTask = yield* createTask(owner, { organizationId: elsewhere, name: "Other" });

        const page = (home: PageOwner, title: string, html: string) =>
          Effect.map(writePage(owner, home, { title, html }, shown), (written) =>
            Option.getOrThrow(written),
          );

        const onTask = yield* page(
          { kind: PAGE_OWNER.TASK, taskId: task.id },
          "Q3 plan",
          "<h1>Plan</h1>",
        );

        const onAgent = yield* page(
          { kind: PAGE_OWNER.AGENT, agentId: manager.id },
          "Q3 plan",
          "<h1>Notes</h1>",
        );

        const foreign = yield* page(
          { kind: PAGE_OWNER.TASK, taskId: foreignTask.id },
          "Secret",
          "<h1>Elsewhere</h1>",
        );

        const taskLink = linkOf(
          { kind: LINK_DESTINATION.PAGE, taskId: task.id, pageId: onTask.id },
          WORKSPACE_STEP,
        );

        const agentLink = linkOf(
          { kind: LINK_DESTINATION.PAGE, agentId: manager.id, pageId: onAgent.id },
          WORKSPACE_STEP,
        );

        const missingLink = linkOf(
          { kind: LINK_DESTINATION.PAGE, taskId: task.id, pageId: randomUUID() },
          WORKSPACE_STEP,
        );

        const foreignLink = linkOf(
          { kind: LINK_DESTINATION.PAGE, taskId: foreignTask.id, pageId: foreign.id },
          WORKSPACE_STEP,
        );

        const text =
          `The plan: [@Q3 plan](${taskLink}), again [@Q3 plan](${taskLink}), ` +
          `notes [@Q3 plan](${agentLink}), [@Gone](${missingLink}), [@Secret](${foreignLink}).`;

        const { api, transfer, named, completed, sent } = recordedSlack();

        yield* linkSlackInstallation({
          organizationId: workspaceId,
          teamId: "T0001",
          teamName: "Team",
          teamUrl: "https://team.slack.com/",
          userId: owner,
        });
        yield* recordSlackAgentThread({
          organizationId: workspaceId,
          ...SLACK_THREAD,
          agentId: manager.id,
          userId: owner,
          origin: SLACK_THREAD_ORIGIN.START,
        });

        for (const [id, inReplyTo] of [
          ["r0r0r0r0", null],
          ["a1b2c3d4", "r0r0r0r0"],
        ] as const) {
          const outcome = yield* writeManagerChatMessage(yield* memberDb(owner), {
            agentId: manager.id,
            id,
            clientKey: randomUUID(),
            authorKind: inReplyTo === null ? MANAGER_CHAT_AUTHOR.PERSON : MANAGER_CHAT_AUTHOR.AGENT,
            authorUserId: inReplyTo === null ? owner : null,
            authorName: "Ada Lovelace",
            text: inReplyTo === null ? "Plan Q3" : text,
            attachments: [],
            inReplyTo,
            broadcast: false,
            turnId: null,
            lineId: null,
            now: new Date("2026-12-14T12:00:00Z"),
          });

          expect(outcome.status).toBe(MANAGER_CHAT_OUTCOME.DONE);
        }

        yield* claimSlackThreadChatRoot({
          organizationId: workspaceId,
          ...SLACK_THREAD,
          agentId: manager.id,
          root: "r0r0r0r0",
        });

        const posted = yield* postChatReplyToSlack(manager, "r0r0r0r0", text, {
          manager: true,
          messageId: "a1b2c3d4",
        }).pipe(Effect.provide(Layer.succeed(SlackBot, slackBotOver(api, transfer))));

        expect({
          posted,
          named,
          completed,
          plan: sent[0]?.endsWith("</style><h1>Plan</h1>"),
          notes: sent[1]?.endsWith("</style><h1>Notes</h1>"),
          leaked: sent.some((words) => words.includes("Elsewhere")),
        }).toEqual({
          posted: true,
          named: ["q3-plan.html", "q3-plan-2.html"],
          completed: [
            [
              { id: "F1", title: "Q3 plan" },
              { id: "F2", title: "Q3 plan" },
            ],
          ],
          plan: true,
          notes: true,
          leaked: false,
        });
      }),
  );

  it.effect(
    "a Slack message an agent sends naming a page of its workspace carries a signed view-only link and the page as a standalone .html file",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const workspaceId = yield* openWorkspace(owner);
        const manager = yield* openManagerAgent(owner, workspaceId);
        const task = yield* createTask(owner, { organizationId: workspaceId, name: "Q3" });

        const plan = Option.getOrThrow(
          yield* writePage(
            owner,
            { kind: PAGE_OWNER.TASK, taskId: task.id },
            { title: "Q3 plan", html: "<h1>Plan</h1>" },
            { kind: PAGE_SHOWER.AGENT, agentId: manager.id },
          ),
        );

        const link = linkOf(
          { kind: LINK_DESTINATION.PAGE, taskId: task.id, pageId: plan.id },
          WORKSPACE_STEP,
        );

        const { api, transfer, named, sent, said } = recordedSlack();
        yield* linkSlackInstallation({
          organizationId: workspaceId,
          teamId: "T0001",
          teamName: "Team",
          teamUrl: "https://team.slack.com/",
          userId: owner,
        });

        const answer = yield* runSendSlackMessage(
          { caller: { kind: AGENT_CALLER.AGENT, agent: manager }, clientKey: randomUUID() },
          unparsedWire({
            text: `The plan: [@Q3 plan](${link})`,
            channel: SLACK_THREAD.channelId,
            thread: "new",
          }),
          () => Promise.reject(new Error("the sandbox was opened")),
        ).pipe(
          Effect.provide(Layer.succeed(SlackBot, slackBotOver(api, transfer))),
          Effect.provideService(PageLinks, { sandbox: SANDBOX }),
        );

        expect({
          status: answer.status,
          linked: said.some((text) => text.includes(`${PAGE_SANDBOX_ORIGIN}/p/`)),
          signIn: said.some((text) => text.includes(link)),
          named,
          plan: sent[0]?.endsWith("</style><h1>Plan</h1>"),
        }).toEqual({
          status: ACTION_RESULT_STATUS.ACCEPTED,
          linked: true,
          signIn: false,
          named: ["q3-plan.html"],
          plan: true,
        });
      }),
  );

  it.effect(
    "attaches a page written as a plain Markdown link or a bare address, but not one inside code, for a private Manager too",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const workspaceId = yield* openWorkspace(owner);
        const manager = yield* openManagerAgent(owner, workspaceId);
        const task = yield* createTask(owner, { organizationId: workspaceId, name: "Q3" });

        const linkTo = (title: string) =>
          Effect.map(
            writePage(
              owner,
              { kind: PAGE_OWNER.TASK, taskId: task.id },
              { title, html: `<h1>${title}</h1>` },
              { kind: PAGE_SHOWER.AGENT, agentId: manager.id },
            ),
            (written) =>
              linkOf(
                {
                  kind: LINK_DESTINATION.PAGE,
                  taskId: task.id,
                  pageId: Option.getOrThrow(written).id,
                },
                WORKSPACE_STEP,
              ),
          );

        const plain = yield* linkTo("Plain");
        const bare = yield* linkTo("Bare");
        const spanned = yield* linkTo("Spanned");
        const fenced = yield* linkTo("Fenced");

        const text =
          `See [the plan](${plain}) and ${bare}. Not \`${spanned}\`.\n\n` +
          `\`\`\`\n${fenced}\n\`\`\``;

        const viewer = agentViewer(manager);
        const side = { ...viewer.side, privateManagerId: manager.id };

        for (const reader of [viewer, { ...viewer, side }]) {
          const uploads = yield* slackPageFilesOf(owner, workspaceId, text, reader);

          expect(uploads.map((upload) => upload.name)).toEqual(["plain.html", "bare.html"]);
        }
      }),
  );
});
