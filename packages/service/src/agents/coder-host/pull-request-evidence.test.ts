import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { recordAgentPullRequests } from "@repo/database/models/agent-pull-requests";
import {
  type Agent,
  createAgent,
  hasRepository,
  readAgent,
  updateAgentBranch,
} from "@repo/database/models/agent-store";
import type { ConversationTarget } from "@repo/database/models/writer";
import type { StoredStartedFrom } from "@repo/database/schemas/agent";
import { messages } from "@repo/database/schemas/storage";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { asMember, getTestDB, startTask } from "@repo/database/testing";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { CHECK_SUMMARY, PULL_REQUEST_STATE } from "@repo/features/agent-wire";
import { CONVERSATION_MEDIA_TYPE } from "@repo/features/conversation-picture-wire";
import { RECORDING_MARK_KIND, type RecordingMark } from "@repo/features/recording-wire";
import { unparsedWire, type WireBoundaryInput } from "@repo/wire";
import { m4aBytes, mp4Bytes, pngBytes } from "@repo/wire/testing";
import { Effect, Layer, Option } from "effect";
import { ACTION_RESULT_STATUS, MESSAGE_ROLE } from "../../core.js";
import { keepPictureBytesOne, type PictureBytes } from "../../storage/attachment-keeps.js";
import { memoryBlobStore, memoryPublicBlobStore } from "../../testing/blob-store-fake.js";
import {
  connectWorkspaceGitHub,
  githubReaching,
  type InstallationFixture,
  openGithubUser,
  type SentToGitHub,
} from "../../testing/github-app-fake.js";
import type { InboxSandboxDoor } from "./inbox-image.js";
import { EVIDENCE_WORDS, postPullRequestEvidence } from "./pull-request-evidence.js";

const RELAY = { owner: "Acme", name: "Relay", defaultBranch: "trunk" } as const;
const RELAY_FULL_NAME = `${RELAY.owner}/${RELAY.name}`;
const REPO = `/repos/${RELAY_FULL_NAME}`;
const NUMBER = 12;

const TEAMMATE_NUMBER = 13;
const HEAD_BRANCH = "agent/invitation-expiry";

const DESCRIPTION =
  "Invitations now expire after a week. The section stands between `<!-- vespin:checked -->` and `<!-- /vespin:checked -->`.";

const AUTHOR_EDIT = "- [x] Ticked while the pictures went up.";

const LINES = [
  "Ran `pnpm exec vitest run invitations.test.ts`: passes.",
  "Opened an invitation link after a week and saw it refused.",
];

interface SentBody {
  readonly body?: string;
  readonly content?: string;
  readonly tree?: readonly { readonly path: string }[];
  readonly parents?: readonly string[];
  readonly message?: string;
}

const ASSETS = { STANDS: "stands", MISSING: "missing", REFUSING: "refusing" } as const;

type Assets = (typeof ASSETS)[keyof typeof ASSETS];

function repository(
  assets: Assets,
  description = DESCRIPTION,
  visibility?: { readonly private: boolean },
) {
  const sent: { method: string; path: string; body: SentBody }[] = [];
  let body = description;
  let refMoves = 0;

  const script = (request: SentToGitHub): Response | undefined => {
    const path = decodeURIComponent(new URL(request.url).pathname);
    const asked: SentBody = request.body === "" ? {} : JSON.parse(request.body);
    const key = `${request.method} ${path}`;

    if (path.startsWith(`${REPO}/`)) sent.push({ method: request.method, path, body: asked });

    switch (key) {
      case `GET ${REPO}/pulls/${NUMBER}`:
        return Response.json({
          html_url: `https://github.com/${RELAY_FULL_NAME}/pull/${NUMBER}`,
          body,
          head: {
            ref: HEAD_BRANCH,
            repo: {
              full_name: RELAY_FULL_NAME,
              ...(visibility === undefined ? undefined : { private: visibility.private }),
            },
          },
          ...(visibility === undefined
            ? undefined
            : { base: { repo: { private: visibility.private } } }),
        });
      case `GET ${REPO}/pulls/${TEAMMATE_NUMBER}`:
        return Response.json({
          html_url: `https://github.com/${RELAY_FULL_NAME}/pull/${TEAMMATE_NUMBER}`,
          body: "A teammate's change.",
          head: { ref: "luke/teammate-change", repo: { full_name: RELAY_FULL_NAME } },
        });
      case `PATCH ${REPO}/pulls/${NUMBER}`:
        body = asked.body ?? body;

        return Response.json({});
      case `GET ${REPO}/git/ref/heads/pr-assets`:
        return assets !== ASSETS.MISSING
          ? Response.json({ object: { sha: `head-${refMoves}` } })
          : Response.json({ message: "Not Found" }, { status: 404 });
      case `POST ${REPO}/git/blobs`:
        if (assets === ASSETS.REFUSING) {
          return Response.json(
            { message: "Resource not accessible by integration" },
            { status: 403 },
          );
        }

        body = `${body}\n\n${AUTHOR_EDIT}`;

        return Response.json({ sha: "blob-1" }, { status: 201 });
      case `POST ${REPO}/git/trees`:
        return Response.json({ sha: "tree-1" }, { status: 201 });
      case `POST ${REPO}/git/commits`:
        return Response.json({ sha: "commit-1" }, { status: 201 });
      case `PATCH ${REPO}/git/refs/heads/pr-assets`:
        refMoves += 1;

        return refMoves === 1
          ? Response.json({ message: "Update is not a fast forward" }, { status: 422 })
          : Response.json({ object: { sha: "commit-1" } });
      default:
        return path.startsWith(`${REPO}/git/commits/`)
          ? Response.json({ tree: { sha: "tree-0" } })
          : undefined;
    }
  };

  return { sent, script, body: () => body };
}

const openAgent = (installationId: number) =>
  Effect.gen(function* () {
    const installation: InstallationFixture = {
      id: installationId,
      login: RELAY.owner,
      repositories: [RELAY],
    };

    const userId = yield* openGithubUser();
    const task = yield* startTask(userId, { name: "Invitations", repository: RELAY_FULL_NAME });
    yield* connectWorkspaceGitHub(task.workspaceId, installation);

    const start = (key: string) =>
      Effect.map(
        createAgent(userId, {
          taskId: task.id,
          idempotencyKey: key,
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          descriptionSnapshot: "# Invitations\n",
          prompt: null,
          repository: RELAY_FULL_NAME,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        }),
        (started) => Option.getOrThrow(started).agent,
      );

    const started = yield* start("start-1");
    yield* updateAgentBranch(userId, started.id, HEAD_BRANCH);
    const agent = Option.getOrThrow(yield* readAgent(userId, started.id));
    const other = yield* start("start-2");
    assert.ok(hasRepository(agent));

    return {
      installation,
      task,
      agent,
      other,
      target: { userId, conversationId: agent.conversationId },
      otherTarget: { userId, conversationId: other.conversationId },
    };
  });

const linkPullRequest = (opened: Effect.Success<ReturnType<typeof openAgent>>) =>
  asMember(opened.target.userId, (db) =>
    recordAgentPullRequests(db, opened.agent.id, [
      {
        repository: RELAY_FULL_NAME,
        headBranch: HEAD_BRANCH,
        pullRequest: {
          number: NUMBER,
          title: "Expire invitations",
          url: `https://github.com/${RELAY_FULL_NAME}/pull/${NUMBER}`,
          state: PULL_REQUEST_STATE.OPEN,
          checks: CHECK_SUMMARY.PASSING,
          additions: 12,
          deletions: 3,
          changedFiles: 2,
        },
        failedChecks: [],
      },
    ]),
  );

const messageIdOf = (pictureId: string) => `${pictureId.slice(0, -12)}000000000000`;

const keptBeside = (
  target: ConversationTarget,
  mark: number,
  shown: boolean,
  picture: PictureBytes = {
    bytes: pngBytes(4, 3, mark),
    contentType: CONVERSATION_MEDIA_TYPE.PNG,
    width: 4,
    height: 3,
  },
) =>
  Effect.gen(function* () {
    const kept = Option.getOrThrow(yield* keepPictureBytesOne(target, picture));

    if (shown) {
      const db = yield* Database;
      yield* db.insert(messages).values({
        id: messageIdOf(kept.id),
        ...target,
        seq: mark,
        clientId: randomUUID(),
        role: MESSAGE_ROLE.ASSISTANT,
        // SAFETY: the part is the stored vocabulary's, spelled as the relay writes a tool's call.
        parts: [
          {
            type: `tool-${AGENT_TOOL.SHOW_MEDIA}`,
            toolCallId: `call-${mark}`,
            state: "output-available",
            input: { images: [{ path: "shots/invite.png", caption: "The invite" }] },
            output: { status: ACTION_RESULT_STATUS.ACCEPTED, pictures: [{ ...kept }] },
          },
        ] as never,
        placedAt: new Date(),
      });
    }

    return kept.id;
  });

const post = (
  opened: Effect.Success<ReturnType<typeof openAgent>>,
  github: ReturnType<typeof repository>,
  input: WireBoundaryInput,
  sandbox?: InboxSandboxDoor,
) =>
  postPullRequestEvidence(opened.target, opened.agent, unparsedWire(input), sandbox).pipe(
    Effect.provide(githubReaching([opened.installation], undefined, {}, github.script).layer),
  );

it.layer(Layer.merge(getTestDB(), memoryBlobStore().layer))("post_pull_request_evidence", (it) => {
  it.effect("a 500-character line is written, and a longer one is refused by its place", () =>
    Effect.gen(function* () {
      const opened = yield* openAgent(44);
      const github = repository(ASSETS.STANDS);

      const written = yield* post(opened, github, {
        repository: RELAY_FULL_NAME,
        number: NUMBER,
        lines: [LINES[0], "a".repeat(500)],
      });

      assert.equal(written.status, ACTION_RESULT_STATUS.ACCEPTED);

      const refused = yield* post(opened, repository(ASSETS.STANDS), {
        repository: RELAY_FULL_NAME,
        number: NUMBER,
        lines: [LINES[0], "a".repeat(501)],
      });

      assert.deepEqual(refused, {
        status: ACTION_RESULT_STATUS.REJECTED,
        reason:
          "Not written: line 2 is 501 characters, past the 500 a line may hold. Shorten it to fit.",
      });
    }),
  );

  it.effect(
    "the section is written above the line saying where the work started, which stays last",
    () =>
      Effect.gen(function* () {
        const opened = yield* openAgent(45);

        const footer = [
          "<!-- vespin:started -->",
          "<sub>[Agent in Vespin](https://vespin.dev/acme/agent/a) · Requested by Ada Lovelace</sub>",
          "<!-- /vespin:started -->",
        ].join("\n");

        const github = repository(ASSETS.STANDS, `Invitations now expire.\n\n${footer}`);

        const section = (lines: readonly string[]) =>
          [
            "<!-- vespin:checked -->",
            "### How I checked this",
            lines.map((line) => `- ${line}`).join("\n"),
            "<!-- /vespin:checked -->",
          ].join("\n\n");

        yield* post(opened, github, { repository: RELAY_FULL_NAME, number: NUMBER, lines: LINES });

        assert.equal(github.body(), `Invitations now expire.\n\n${section(LINES)}\n\n${footer}`);

        yield* post(opened, github, {
          repository: RELAY_FULL_NAME,
          number: NUMBER,
          lines: LINES.slice(0, 1),
        });

        assert.equal(
          github.body(),
          `Invitations now expire.\n\n${section(LINES.slice(0, 1))}\n\n${footer}`,
        );

        const quoted = `An example:\n\n\`\`\`\n${footer}\n\`\`\`\n\nMore words.`;
        const example = repository(ASSETS.STANDS, quoted);

        yield* post(opened, example, { repository: RELAY_FULL_NAME, number: NUMBER, lines: LINES });

        assert.equal(example.body(), `${quoted}\n\n${section(LINES)}`);
      }),
  );

  it.effect(
    "a picture no agent showed with show_media, another workspace's, a sound clip, or a teammate's pull request writes nothing",
    () =>
      Effect.gen(function* () {
        const opened = yield* openAgent(43);
        const unshown = yield* keptBeside(opened.target, 1, false);
        const foreign = yield* openAgent(143);
        const elsewhere = yield* keptBeside(foreign.target, 2, true);

        const clip = yield* keptBeside(opened.target, 3, true, {
          bytes: m4aBytes(),
          contentType: CONVERSATION_MEDIA_TYPE.M4A,
          width: 0,
          height: 0,
        });

        const refused = [
          { id: unshown, reason: EVIDENCE_WORDS.NOT_SHOWN },
          { id: elsewhere, reason: EVIDENCE_WORDS.NOT_SHOWN },
          { id: clip, reason: EVIDENCE_WORDS.SOUND },
        ];

        for (const { id, reason } of refused) {
          const github = repository(ASSETS.STANDS);

          const result = yield* post(opened, github, {
            repository: RELAY_FULL_NAME,
            number: NUMBER,
            lines: LINES,
            media: [{ id, caption: "A screen" }],
          });

          assert.deepEqual(result, {
            status: ACTION_RESULT_STATUS.REJECTED,
            reason: `${reason} ${id}`,
          });

          assert.ok(github.sent.every((each) => each.method === "GET"));
        }

        const github = repository(ASSETS.STANDS);

        const teammates = yield* post(opened, github, {
          repository: RELAY_FULL_NAME,
          number: TEAMMATE_NUMBER,
          lines: LINES,
        });

        assert.deepEqual(teammates, {
          status: ACTION_RESULT_STATUS.REJECTED,
          reason: EVIDENCE_WORDS.NOT_YOURS,
        });

        assert.ok(github.sent.every((each) => each.method === "GET"));
      }),
  );

  it.effect(
    "writes on a pull request another agent on its task opened, and refuses one of another task or of no task",
    () =>
      Effect.gen(function* () {
        const opened = yield* openAgent(53);
        const { userId } = opened.target;
        yield* linkPullRequest(opened);

        const elsewhere = yield* startTask(userId, {
          name: "Reminders",
          repository: RELAY_FULL_NAME,
        });

        const startOn = (
          place:
            | { readonly taskId: string }
            | { readonly taskId: null; readonly workspaceId: string },
          startedFrom?: StoredStartedFrom,
        ) =>
          Effect.map(
            createAgent(userId, {
              ...place,
              idempotencyKey: randomUUID(),
              model: "anthropic/claude-opus-5.5",
              effort: "high",
              descriptionSnapshot: null,
              prompt: "Check the invitations",
              repository: RELAY_FULL_NAME,
              runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
              startedFrom,
            }),
            (started) => Option.getOrThrow(started).agent,
          );

        const continuation = yield* startOn(
          { taskId: opened.task.id },
          { agentId: opened.agent.id, steps: 1, totalSteps: 1 },
        );

        const otherTask = yield* startOn({ taskId: elsewhere.id });
        const taskless = yield* startOn({ taskId: null, workspaceId: opened.task.workspaceId });

        const postAs = (agent: Agent, number: number) => {
          assert.ok(hasRepository(agent));

          return post(
            { ...opened, agent, target: { userId, conversationId: agent.conversationId } },
            repository(ASSETS.STANDS),
            { repository: RELAY_FULL_NAME, number, lines: LINES },
          );
        };

        for (const agent of [opened.other, continuation]) {
          expect(yield* postAs(agent, NUMBER)).toMatchObject({
            status: ACTION_RESULT_STATUS.ACCEPTED,
          });
        }

        const refused = {
          status: ACTION_RESULT_STATUS.REJECTED,
          reason: EVIDENCE_WORDS.NOT_YOURS,
        };

        expect(yield* postAs(continuation, TEAMMATE_NUMBER)).toEqual(refused);
        expect(yield* postAs(otherTask, NUMBER)).toEqual(refused);
        expect(yield* postAs(taskless, NUMBER)).toEqual(refused);

        yield* updateAgentBranch(userId, taskless.id, HEAD_BRANCH);
        const branched = Option.getOrThrow(yield* readAgent(userId, taskless.id));
        expect(yield* postAs(branched, NUMBER)).toMatchObject({
          status: ACTION_RESULT_STATUS.ACCEPTED,
        });
      }),
  );

  it.effect(
    "a picture given a before_id is refused, and the two posted as two items are drawn side by side",
    () =>
      Effect.gen(function* () {
        const opened = yield* openAgent(52);
        const beforeId = yield* keptBeside(opened.target, 1, true);
        const afterId = yield* keptBeside(opened.target, 2, true);
        const refusing = repository(ASSETS.STANDS);

        const refused = yield* post(opened, refusing, {
          repository: RELAY_FULL_NAME,
          number: NUMBER,
          lines: LINES,
          media: [{ id: afterId, before_id: beforeId, caption: "Invite screen" }],
        });

        expect(refused).toEqual({
          status: ACTION_RESULT_STATUS.REJECTED,
          reason: `${EVIDENCE_WORDS.NOT_VIDEO_PAIR} ${afterId}`,
        });
        expect(refusing.sent.every((each) => each.method === "GET")).toBe(true);

        const github = repository(ASSETS.STANDS);

        const written = yield* post(opened, github, {
          repository: RELAY_FULL_NAME,
          number: NUMBER,
          lines: LINES,
          media: [
            { id: beforeId, caption: "Invite screen before" },
            { id: afterId, caption: "Invite screen after" },
          ],
        });

        expect(written).toMatchObject({ status: ACTION_RESULT_STATUS.ACCEPTED, posted: 2 });
        expect(github.body()).toMatch(
          /<img [^\n]*alt="Invite screen before"[^\n]*> <img [^\n]*alt="Invite screen after"/u,
        );
      }),
  );

  it.effect("uploads a GIF and steps for another agent's recording, linked to its message", () =>
    Effect.gen(function* () {
      const opened = yield* openAgent(46);
      const github = repository(ASSETS.STANDS);

      const marks: readonly RecordingMark[] = [
        { kind: RECORDING_MARK_KIND.CHAPTER, timeMs: 0, text: "Invite flow" },
        { kind: RECORDING_MARK_KIND.STEP, timeMs: 0, text: "Open invite link" },
        { kind: RECORDING_MARK_KIND.STEP, timeMs: 2_000, text: "See expiry notice" },
      ];

      const videoId = yield* keptBeside(opened.otherTarget, 1, true, {
        bytes: mp4Bytes(16, 12),
        contentType: CONVERSATION_MEDIA_TYPE.MP4,
        width: 16,
        height: 12,
        marks,
      });

      const fakeGif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x01, 0x00]);
      let passedMarks: readonly RecordingMark[] = [];

      const sandbox: InboxSandboxDoor = () =>
        Promise.resolve({
          checkout: "/workspace/repository",
          readFile: () => Promise.resolve(null),
          renderRecordingGif: (options) => {
            passedMarks = options.marks;

            return Promise.resolve(fakeGif);
          },
        });

      const written = yield* post(
        opened,
        github,
        {
          repository: RELAY_FULL_NAME,
          number: NUMBER,
          lines: LINES,
          media: [{ id: videoId, caption: "Expired invite walkthrough" }],
        },
        sandbox,
      );

      assert.equal(written.status, ACTION_RESULT_STATUS.ACCEPTED);
      assert.deepEqual(passedMarks, marks);

      const treeCall = github.sent.find((each) => each.path.endsWith("/git/trees"));
      const uploadedPath = treeCall?.body.tree?.[0]?.path ?? "";

      assert.match(uploadedPath, /^pr-12\/1-expired-invite-walkthrough-[0-9a-f]{12}\.gif$/u);
      assert.ok(github.body().includes("**Expired invite walkthrough**"));
      assert.ok(github.body().includes(`width="920"`));
      assert.ok(
        github
          .body()
          .includes(
            `(https://vespin.dev/workspace-${opened.task.workspaceId}/task/${opened.task.id}/agent/${opened.other.id}/message/${messageIdOf(videoId)})`,
          ),
      );
      assert.ok(github.body().includes("<summary>2 steps · open in Vespin</summary>"));
      assert.ok(github.body().includes("- **Invite flow** (`0:00`)"));
      assert.ok(github.body().includes("  - `0:02` See expiry notice"));
    }),
  );

  it.effect(
    "puts the comparison MP4 and its GIF preview on pr-assets, the preview linking to the MP4, when before_id is given",
    () =>
      Effect.gen(function* () {
        const opened = yield* openAgent(47);
        const github = repository(ASSETS.STANDS);

        const beforeMarks: readonly RecordingMark[] = [
          { kind: RECORDING_MARK_KIND.CHAPTER, timeMs: 0, text: "Open invite" },
          {
            kind: RECORDING_MARK_KIND.STEP,
            timeMs: 1_000,
            text: "Click Accept invite",
            note: "This invite has expired",
          },
        ];

        const afterMarks: readonly RecordingMark[] = [
          { kind: RECORDING_MARK_KIND.CHAPTER, timeMs: 0, text: "Open invite" },
          {
            kind: RECORDING_MARK_KIND.STEP,
            timeMs: 1_000,
            text: "Click Accept invite",
            note: "Hunter Park joined Acme",
          },
        ];

        const beforeId = yield* keptBeside(opened.target, 1, true, {
          bytes: mp4Bytes(16, 12),
          contentType: CONVERSATION_MEDIA_TYPE.MP4,
          width: 16,
          height: 12,
          marks: beforeMarks,
        });

        const afterId = yield* keptBeside(opened.target, 2, true, {
          bytes: mp4Bytes(24, 12),
          contentType: CONVERSATION_MEDIA_TYPE.MP4,
          width: 24,
          height: 12,
          marks: afterMarks,
        });

        const fakeVideo = mp4Bytes(48, 12);
        const fakeGif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x02, 0x00]);
        let passedBeforeMarks: readonly RecordingMark[] = [];
        let passedAfterMarks: readonly RecordingMark[] = [];

        const sandbox: InboxSandboxDoor = () =>
          Promise.resolve({
            checkout: "/workspace/repository",
            readFile: () => Promise.resolve(null),
            renderComparison: (options) => {
              passedBeforeMarks = options.beforeMarks;
              passedAfterMarks = options.afterMarks;

              return Promise.resolve({ video: fakeVideo, preview: fakeGif });
            },
          });

        const written = yield* post(
          opened,
          github,
          {
            repository: RELAY_FULL_NAME,
            number: NUMBER,
            lines: LINES,
            media: [
              {
                id: afterId,
                before_id: beforeId,
                before_label: "main",
                after_label: "this PR",
                caption: "Invite acceptance fix",
              },
            ],
          },
          sandbox,
        );

        assert.equal(written.status, ACTION_RESULT_STATUS.ACCEPTED);
        assert.deepEqual(passedBeforeMarks, beforeMarks);
        assert.deepEqual(passedAfterMarks, afterMarks);

        const treeCall = github.sent.find((each) => each.path.endsWith("/git/trees"));

        const [videoPath = "", previewPath = ""] = (treeCall?.body.tree ?? []).map(
          (each) => each.path,
        );

        assert.match(videoPath, /^pr-12\/1-invite-acceptance-fix-[0-9a-f]{12}\.mp4$/u);
        assert.match(previewPath, /^pr-12\/1-invite-acceptance-fix-[0-9a-f]{12}\.gif$/u);
        assert.ok(github.body().includes("**Invite acceptance fix**"));
        assert.ok(
          github
            .body()
            .includes(
              `<a href="https://github.com/${RELAY_FULL_NAME}/blob/pr-assets/${videoPath}?raw=true"><img src="https://github.com/${RELAY_FULL_NAME}/blob/pr-assets/${previewPath}?raw=true"`,
            ),
        );
        assert.ok(
          github.body().includes("<summary>1 step · before vs after · open in Vespin</summary>"),
        );
        assert.ok(github.body().includes("| Time | Step | Before · main | After · this PR |"));
        assert.ok(
          github
            .body()
            .includes(
              "| `0:01` | Click Accept invite | This invite has expired | Hunter Park joined Acme |",
            ),
        );
      }),
  );

  it.effect(
    "a line or caption with a closing keyword before a reference writes nothing, and names the phrase",
    () =>
      Effect.gen(function* () {
        const opened = yield* openAgent(48);

        const refusals = [
          {
            lines: [LINES[0], "Fails shared with main (fix #15358/#15359)."],
            reason:
              'Not written: line 2 says "fix #15358", which GitHub reads as closing #15358 when this pull request merges. Write "see #15358" to refer to it.',
          },
          {
            lines: LINES,
            media: [
              { id: yield* keptBeside(opened.target, 1, true), caption: "Closes: Acme/Relay#9" },
            ],
            reason:
              'Not written: the caption of media 1 says "Closes: Acme/Relay#9", which GitHub reads as closing Acme/Relay#9 when this pull request merges. Write "see Acme/Relay#9" to refer to it.',
          },
        ];

        for (const { reason, ...asked } of refusals) {
          const github = repository(ASSETS.STANDS);

          const result = yield* post(opened, github, {
            repository: RELAY_FULL_NAME,
            number: NUMBER,
            ...asked,
          });

          expect(result).toEqual({ status: ACTION_RESULT_STATUS.REJECTED, reason });
          expect(github.sent).toEqual([]);
        }

        const written = yield* post(opened, repository(ASSETS.STANDS), {
          repository: RELAY_FULL_NAME,
          number: NUMBER,
          lines: ["Fails shared with main, see #15358; the prefix #3 stays."],
        });

        expect(written.status).toBe(ACTION_RESULT_STATUS.ACCEPTED);
      }),
  );

  it.effect(
    "uploads media to public blob storage and embeds public URLs on a public repository without touching pr-assets",
    () =>
      Effect.gen(function* () {
        const opened = yield* openAgent(49);
        const github = repository(ASSETS.MISSING, DESCRIPTION, { private: false });
        const publicBlobs = memoryPublicBlobStore();

        const stillId = yield* keptBeside(opened.target, 1, true);

        const beforeId = yield* keptBeside(opened.target, 2, true, {
          bytes: mp4Bytes(16, 12),
          contentType: CONVERSATION_MEDIA_TYPE.MP4,
          width: 16,
          height: 12,
        });

        const afterId = yield* keptBeside(opened.target, 3, true, {
          bytes: mp4Bytes(24, 12),
          contentType: CONVERSATION_MEDIA_TYPE.MP4,
          width: 24,
          height: 12,
        });

        const fakeVideo = mp4Bytes(48, 12);
        const fakeGif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x03, 0x00]);

        const sandbox: InboxSandboxDoor = () =>
          Promise.resolve({
            checkout: "/workspace/repository",
            readFile: () => Promise.resolve(null),
            renderComparison: () => Promise.resolve({ video: fakeVideo, preview: fakeGif }),
          });

        const written = yield* post(
          opened,
          github,
          {
            repository: RELAY_FULL_NAME,
            number: NUMBER,
            lines: LINES,
            media: [
              { id: stillId, caption: "Expired invite screen" },
              {
                id: afterId,
                before_id: beforeId,
                caption: "Invite acceptance fix",
              },
            ],
          },
          sandbox,
        ).pipe(Effect.provide(publicBlobs.layer));

        expect(written).toEqual({
          status: ACTION_RESULT_STATUS.ACCEPTED,
          url: `https://github.com/${RELAY_FULL_NAME}/pull/${NUMBER}`,
          posted: 2,
        });

        const paths = [...publicBlobs.objects.keys()];

        expect(paths).toHaveLength(3);

        const stillPath = paths.find((path) => path.endsWith(".png")) ?? "";
        const videoPath = paths.find((path) => path.endsWith(".mp4")) ?? "";
        const previewPath = paths.find((path) => path.endsWith(".gif")) ?? "";

        expect(stillPath).toMatch(
          /^pr-evidence\/Acme\/Relay\/pr-12\/expired-invite-screen\.[0-9a-f]{12}\.png$/u,
        );
        expect(videoPath).toMatch(
          /^pr-evidence\/Acme\/Relay\/pr-12\/invite-acceptance-fix\.[0-9a-f]{12}\.mp4$/u,
        );
        expect(previewPath).toMatch(
          /^pr-evidence\/Acme\/Relay\/pr-12\/invite-acceptance-fix\.[0-9a-f]{12}\.gif$/u,
        );

        expect(publicBlobs.objects.get(stillPath)?.contentType).toBe(CONVERSATION_MEDIA_TYPE.PNG);
        expect(publicBlobs.objects.get(videoPath)?.contentType).toBe(CONVERSATION_MEDIA_TYPE.MP4);
        expect(publicBlobs.objects.get(previewPath)?.contentType).toBe("image/gif");

        const stillUrl = publicBlobs.objects.get(stillPath)?.url ?? "";
        const videoUrl = publicBlobs.objects.get(videoPath)?.url ?? "";
        const previewUrl = publicBlobs.objects.get(previewPath)?.url ?? "";

        expect(github.body()).toContain(`<img src="${stillUrl}" alt="Expired invite screen"`);
        expect(github.body()).toContain(`<a href="${videoUrl}"><img src="${previewUrl}"`);
        expect(github.body()).not.toContain("/blob/pr-assets/");
        expect(github.sent.some((each) => each.path.includes("/git/"))).toBe(false);
      }),
  );

  it.effect(
    "keeps using pr-assets and never touches public blob storage on a private repository",
    () =>
      Effect.gen(function* () {
        const opened = yield* openAgent(50);
        const github = repository(ASSETS.STANDS, DESCRIPTION, { private: true });
        const publicBlobs = memoryPublicBlobStore();
        const stillId = yield* keptBeside(opened.target, 1, true);

        const written = yield* post(opened, github, {
          repository: RELAY_FULL_NAME,
          number: NUMBER,
          lines: LINES,
          media: [{ id: stillId, caption: "Private dashboard" }],
        }).pipe(Effect.provide(publicBlobs.layer));

        expect(written).toEqual({
          status: ACTION_RESULT_STATUS.ACCEPTED,
          url: `https://github.com/${RELAY_FULL_NAME}/pull/${NUMBER}`,
          posted: 1,
        });

        expect(publicBlobs.objects.size).toBe(0);
        expect(github.sent.some((each) => each.path.endsWith("/git/trees"))).toBe(true);
        expect(github.body()).toContain(
          `https://github.com/${RELAY_FULL_NAME}/blob/pr-assets/pr-12/1-private-dashboard-`,
        );
      }),
  );

  it.effect(
    "falls back to pr-assets on a public repository when public blob storage is not configured",
    () =>
      Effect.gen(function* () {
        const opened = yield* openAgent(51);
        const github = repository(ASSETS.STANDS, DESCRIPTION, { private: false });
        const stillId = yield* keptBeside(opened.target, 1, true);

        const written = yield* post(opened, github, {
          repository: RELAY_FULL_NAME,
          number: NUMBER,
          lines: LINES,
          media: [{ id: stillId, caption: "Fallback screenshot" }],
        });

        expect(written).toEqual({
          status: ACTION_RESULT_STATUS.ACCEPTED,
          url: `https://github.com/${RELAY_FULL_NAME}/pull/${NUMBER}`,
          posted: 1,
        });

        expect(github.sent.some((each) => each.path.endsWith("/git/trees"))).toBe(true);
        expect(github.body()).toContain(
          `https://github.com/${RELAY_FULL_NAME}/blob/pr-assets/pr-12/1-fallback-screenshot-`,
        );
      }),
  );
});
