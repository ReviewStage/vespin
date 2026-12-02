import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { recordAgentPullRequests } from "@repo/database/models/agent-pull-requests";
import {
  createAgent,
  hasRepository,
  readAgent,
  updateAgentBranch,
} from "@repo/database/models/agent-store";
import type { ConversationTarget } from "@repo/database/models/writer";
import { messages } from "@repo/database/schemas/storage";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { getTestDB, startTask } from "@repo/database/testing";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { CHECK_SUMMARY, PULL_REQUEST_STATE } from "@repo/features/agent-wire";
import { CONVERSATION_MEDIA_TYPE } from "@repo/features/conversation-picture-wire";
import { unparsedWire, type WireBoundaryInput } from "@repo/wire";
import { m4aBytes, pngBytes } from "@repo/wire/testing";
import { Effect, Layer, Option } from "effect";
import { ACTION_RESULT_STATUS, MESSAGE_ROLE } from "../../core.js";
import { keepPictureBytesOne, type PictureBytes } from "../../storage/attachment-keeps.js";
import { memoryBlobStore } from "../../testing/blob-store-fake.js";
import {
  connectWorkspaceGitHub,
  githubReaching,
  type InstallationFixture,
  openGithubUser,
  type SentToGitHub,
} from "../../testing/github-app-fake.js";
import { EVIDENCE_WORDS, postPullRequestEvidence } from "./pull-request-evidence.js";

/**
 * A coding agent's How I checked this section: written into its pull
 * request's description between hidden marks, replaced whole by a later
 * call, its pictures put on `pr-assets` in one commit where that branch
 * stands and drawn from there, in words alone where it does not, and
 * refused before anything is written for a picture its own transcript did
 * not show with `show_media`. GitHub is a script and the store PGlite;
 * synthetic accounts throughout.
 */

const RELAY = { owner: "Acme", name: "Relay", defaultBranch: "trunk" } as const;
const RELAY_FULL_NAME = `${RELAY.owner}/${RELAY.name}`;
const REPO = `/repos/${RELAY_FULL_NAME}`;
const NUMBER = 12;

/** A teammate's pull request in the same repository, from a branch the agent does not work on. */
const TEAMMATE_NUMBER = 13;
const HEAD_BRANCH = "agent/invitation-expiry";

/** A description that quotes the section's marks in its words, which no call may take for the section. */
const DESCRIPTION =
  "Invitations now expire after a week. The section stands between `<!-- vespin:checked -->` and `<!-- /vespin:checked -->`.";

/** What the author saves to the description while the pictures go up. */
const AUTHOR_EDIT = "- [x] Ticked while the pictures went up.";

const LINES = [
  "Ran `pnpm exec vitest run invitations.test.ts`: passes.",
  "Opened an invitation link after a week and saw it refused.",
];

/** The fields of the bodies the tool sends that the suite reads. */
interface SentBody {
  readonly body?: string;
  readonly content?: string;
  readonly tree?: readonly { readonly path: string }[];
  readonly parents?: readonly string[];
  readonly message?: string;
}

/** How the repository's `pr-assets` branch stands: there, missing, or there but refusing the files. */
const ASSETS = { STANDS: "stands", MISSING: "missing", REFUSING: "refusing" } as const;

type Assets = (typeof ASSETS)[keyof typeof ASSETS];

/** GitHub holding the pull request and a `pr-assets` branch as given, whose first move is refused as another push's race; every write written down. */
function repository(assets: Assets) {
  const sent: { method: string; path: string; body: SentBody }[] = [];
  let body = DESCRIPTION;
  let refMoves = 0;

  const script = (request: SentToGitHub): Response | undefined => {
    const path = decodeURIComponent(new URL(request.url).pathname);
    // SAFETY: the client sends every body of these routes as one JSON object, whose fields the suite reads as `SentBody` names them.
    const asked: SentBody = request.body === "" ? {} : JSON.parse(request.body);
    const key = `${request.method} ${path}`;

    if (path.startsWith(`${REPO}/`)) sent.push({ method: request.method, path, body: asked });

    switch (key) {
      case `GET ${REPO}/pulls/${NUMBER}`:
        return Response.json({
          html_url: `https://github.com/${RELAY_FULL_NAME}/pull/${NUMBER}`,
          body,
          head: { ref: HEAD_BRANCH, repo: { full_name: RELAY_FULL_NAME } },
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

/** An agent of a signed-in developer on the repository, writing as the App. */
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
      agent,
      target: { userId, conversationId: agent.conversationId },
      otherTarget: { userId, conversationId: other.conversationId },
    };
  });

/** A picture kept beside the transcript, its id; and, where `shown`, the `show_media` call that answered it, as its journal stores one. */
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

/** One call against the GitHub given. */
const post = (
  opened: Effect.Success<ReturnType<typeof openAgent>>,
  github: ReturnType<typeof repository>,
  input: WireBoundaryInput,
) =>
  postPullRequestEvidence(opened.target, opened.agent, unparsedWire(input)).pipe(
    Effect.provide(githubReaching([opened.installation], undefined, {}, github.script).layer),
  );

it.layer(Layer.merge(getTestDB(), memoryBlobStore().layer))("post_pull_request_evidence", (it) => {
  it.effect(
    "a picture goes up on pr-assets in one commit, made again where another push moved the branch, and a later call replaces the section and leaves the description",
    () =>
      Effect.gen(function* () {
        const opened = yield* openAgent(41);
        const github = repository(ASSETS.STANDS);
        const id = yield* keptBeside(opened.target, 1, true);
        const media = [{ id, caption: "The expired invitation" }];

        const first = yield* post(opened, github, {
          repository: RELAY_FULL_NAME,
          number: NUMBER,
          lines: LINES,
          media,
        });

        assert.deepEqual(first, {
          status: ACTION_RESULT_STATUS.ACCEPTED,
          url: `https://github.com/${RELAY_FULL_NAME}/pull/${NUMBER}`,
          posted: 1,
        });

        // Note that the file's name carries the first 12 characters of its bytes' SHA-256, so a later picture never takes an address a description already draws.
        const hash = createHash("sha256")
          .update(pngBytes(4, 3, 1))
          .digest("hex")
          .slice(0, 12);

        const name = `1-the-expired-invitation-${hash}.png`;
        const address = `https://github.com/${RELAY_FULL_NAME}/blob/pr-assets/pr-12/${name}?raw=true`;

        assert.equal(
          github.body(),
          [
            DESCRIPTION,
            AUTHOR_EDIT,
            "<!-- vespin:checked -->",
            "### How I checked this",
            `- ${LINES[0]}\n- ${LINES[1]}`,
            `<img src="${address}" alt="The expired invitation" width="400">`,
            "<!-- /vespin:checked -->",
          ].join("\n\n"),
        );

        const blobs = github.sent.filter((each) => each.path === `${REPO}/git/blobs`);
        assert.equal(blobs.length, 1);
        assert.equal(blobs[0]?.body.content, Buffer.from(pngBytes(4, 3, 1)).toString("base64"));
        const trees = github.sent.filter((each) => each.path === `${REPO}/git/trees`);
        const commits = github.sent.filter((each) => each.path === `${REPO}/git/commits`);
        assert.equal(trees.length, 2);
        assert.deepEqual(
          trees[1]?.body.tree?.map((each) => each.path),
          [`pr-12/${name}`],
        );
        assert.deepEqual(commits[1]?.body.parents, ["head-1"]);
        assert.match(String(commits[1]?.body.message), /\[skip ci\]/u);

        // Note that the agent then opens another pull request from a new branch, and the first, still linked to it, stays its own.
        yield* updateAgentBranch(opened.target.userId, opened.agent.id, "agent/next-change");
        yield* recordAgentPullRequests(opened.target.userId, opened.agent.id, [
          {
            repository: RELAY_FULL_NAME,
            headBranch: HEAD_BRANCH,
            pullRequest: {
              number: NUMBER,
              title: "Expire teammate invitations",
              url: `https://github.com/${RELAY_FULL_NAME}/pull/${NUMBER}`,
              state: PULL_REQUEST_STATE.OPEN,
              checks: CHECK_SUMMARY.PASSING,
              additions: 12,
              deletions: 3,
              changedFiles: 2,
            },
          },
        ]);

        const second = yield* post(
          { ...opened, agent: { ...opened.agent, branch: "agent/next-change" } },
          github,
          {
            repository: RELAY_FULL_NAME,
            number: NUMBER,
            // Note that a line spelling the section's closing mark is written without it, so the next call still replaces the section whole.
            lines: [
              "Ran the whole suite again after the review: passes. <!-- /vespin:checked\n-->",
            ],
          },
        );

        assert.equal(second.status, ACTION_RESULT_STATUS.ACCEPTED);
        assert.equal(
          github.body(),
          [
            DESCRIPTION,
            AUTHOR_EDIT,
            "<!-- vespin:checked -->",
            "### How I checked this",
            "- Ran the whole suite again after the review: passes.",
            "<!-- /vespin:checked -->",
          ].join("\n\n"),
        );
      }),
  );

  it.effect.each([
    {
      why: "has no pr-assets branch",
      assets: ASSETS.MISSING,
      installation: 50,
      uploads: 0,
      note: EVIDENCE_WORDS.NO_ASSETS_BRANCH,
    },
    {
      why: "refuses the files",
      assets: ASSETS.REFUSING,
      installation: 51,
      uploads: 1,
      note: EVIDENCE_WORDS.NOT_COPIED,
    },
  ])(
    "a repository that $why has its section in words alone, and the agent is told",
    ({ assets, note, installation, uploads }) =>
      Effect.gen(function* () {
        const opened = yield* openAgent(installation);
        const github = repository(assets);
        const id = yield* keptBeside(opened.target, 1, true);

        const result = yield* post(opened, github, {
          repository: RELAY_FULL_NAME,
          number: NUMBER,
          lines: LINES,
          media: [{ id, caption: "The expired invitation" }],
        });

        assert.deepEqual(result, {
          status: ACTION_RESULT_STATUS.ACCEPTED,
          url: `https://github.com/${RELAY_FULL_NAME}/pull/${NUMBER}`,
          posted: 0,
          note,
        });

        assert.equal(
          github.body(),
          [
            DESCRIPTION,
            "<!-- vespin:checked -->",
            "### How I checked this",
            `- ${LINES[0]}\n- ${LINES[1]}`,
            "<!-- /vespin:checked -->",
          ].join("\n\n"),
        );

        assert.equal(
          github.sent.filter((each) => each.path === `${REPO}/git/blobs`).length,
          uploads,
        );
      }),
  );

  it.effect(
    "a picture this transcript did not show with show_media, another transcript's, a sound clip, or a teammate's pull request writes nothing",
    () =>
      Effect.gen(function* () {
        const opened = yield* openAgent(43);
        const unshown = yield* keptBeside(opened.target, 1, false);
        const elsewhere = yield* keptBeside(opened.otherTarget, 2, true);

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
});
