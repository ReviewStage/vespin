import { it } from "@effect/vitest";
import { createAgent } from "@repo/database/models/agent-store";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { getTestDB, startTask } from "@repo/database/testing";
import { CONVERSATION_MEDIA_TYPE } from "@repo/features/conversation-picture-wire";
import { INBOX_BOUNDS } from "@repo/features/inbox-wire";
import { unparsedWire, type WireBoundaryInput } from "@repo/wire";
import { pngBytes } from "@repo/wire/testing";
import { Effect, Layer, Option } from "effect";
import { expect } from "vitest";
import { ACTION_RESULT_STATUS } from "../../core.js";
import { BlobStore } from "../../storage/blob-store.js";
import { memoryBlobStore } from "../../testing/blob-store-fake.js";
import {
  connectWorkspaceGitHub,
  githubReaching,
  type InstallationFixture,
  openGithubUser,
  type SentToGitHub,
} from "../../testing/github-app-fake.js";
import { runAgentShowMedia } from "./agent-doors.js";
import type { InboxSandboxDoor } from "./inbox-image.js";

const RELAY = { owner: "Acme", name: "Relay", defaultBranch: "trunk" } as const;
const RELAY_FULL_NAME = `${RELAY.owner}/${RELAY.name}`;
const CONTENTS = `/repos/${RELAY_FULL_NAME}/contents/`;
const SHOT = "pr-12/1-invite-1a2b3c.png";

const NO_SANDBOX: InboxSandboxDoor = () => Promise.reject(new Error("the sandbox was opened"));

function raw(bytes: Uint8Array): Response {
  return new Response(new Uint8Array(bytes), {
    headers: {
      "content-type": "application/vnd.github.raw",
      "content-length": String(bytes.byteLength),
    },
  });
}

function repository(files: ReadonlyMap<string, Uint8Array>) {
  const asked: { path: string; ref: string | null }[] = [];

  const script = (request: SentToGitHub): Response | undefined => {
    const url = new URL(request.url);
    const path = decodeURIComponent(url.pathname);

    if (request.method !== "GET" || !path.startsWith(CONTENTS)) return undefined;
    const file = path.slice(CONTENTS.length);
    asked.push({ path: file, ref: url.searchParams.get("ref") });
    const bytes = files.get(file);

    return bytes === undefined
      ? Response.json({ message: "Not Found" }, { status: 404 })
      : raw(bytes);
  };

  return { asked, script };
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

    const started = yield* createAgent(userId, {
      taskId: task.id,
      idempotencyKey: "start-1",
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      descriptionSnapshot: "# Invitations\n",
      prompt: null,
      repository: RELAY_FULL_NAME,
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
    });

    const agent = Option.getOrThrow(started).agent;

    return {
      installation,
      admitted: {
        caller: userId,
        target: { userId, conversationId: agent.conversationId },
        runtimeSessionId: undefined,
        timeZone: undefined,
      },
    };
  });

const show = (
  opened: Effect.Success<ReturnType<typeof openAgent>>,
  github: ReturnType<typeof repository>,
  input: WireBoundaryInput,
) =>
  runAgentShowMedia(opened.admitted, unparsedWire(input), NO_SANDBOX).pipe(
    Effect.provide(githubReaching([opened.installation], undefined, {}, github.script).layer),
  );

it.layer(Layer.merge(getTestDB(), memoryBlobStore().layer))(
  "show_media from a repository",
  (it) => {
    it.effect("a file on pr-assets, read by its path, is kept and answers an id", () =>
      Effect.gen(function* () {
        const opened = yield* openAgent(61);
        const github = repository(new Map([[SHOT, pngBytes(4, 3, 1)]]));

        const shown = yield* show(opened, github, {
          images: [{ repository: RELAY_FULL_NAME, path: SHOT, caption: "The invite" }],
        });

        expect(shown).toMatchObject({
          status: ACTION_RESULT_STATUS.ACCEPTED,
          pictures: [{ mediaType: CONVERSATION_MEDIA_TYPE.PNG, width: 4, height: 3 }],
        });

        expect(github.asked).toEqual([{ path: SHOT, ref: "pr-assets" }]);
      }),
    );

    it.effect("a file on a server without file storage is refused with no retry offered", () =>
      Effect.gen(function* () {
        const opened = yield* openAgent(63);
        const github = repository(new Map([[SHOT, pngBytes(4, 3, 1)]]));

        const shown = yield* show(opened, github, {
          images: [{ repository: RELAY_FULL_NAME, path: SHOT, caption: "The invite" }],
        }).pipe(Effect.provideService(BlobStore, BlobStore.defaultValue()));

        expect(shown).toEqual({
          status: ACTION_RESULT_STATUS.REJECTED,
          reason:
            "Not shown: file storage is not configured on this server, so no file can be shown. Do not retry; say in plain text what the files show.",
        });
      }),
    );

    it.effect(
      "a missing path, an oversized picture, a file of another type, and a repository the agent does not work in are each refused by name",
      () =>
        Effect.gen(function* () {
          const opened = yield* openAgent(62);
          const oversized = new Uint8Array(INBOX_BOUNDS.MAX_IMAGE_BYTES + 1);
          oversized.set(pngBytes(4, 3, 2));

          const github = repository(
            new Map([
              ["pr-12/huge.png", oversized],
              ["pr-12/notes.txt", new TextEncoder().encode("Not a picture at all, only words.")],
            ]),
          );

          const reasonOf = (image: Readonly<Record<string, string>>) =>
            Effect.map(
              show(opened, github, { images: [{ caption: "A screen", ...image }] }),
              (shown) => {
                expect(shown.status).toBe(ACTION_RESULT_STATUS.REJECTED);

                return shown.reason;
              },
            );

          expect(
            yield* reasonOf({ repository: RELAY_FULL_NAME, ref: "main", path: "pr-12/gone.png" }),
          ).toBe(
            "Not shown: no such file in that repository at that ref: pr-12/gone.png (in Acme/Relay at main)",
          );

          expect(yield* reasonOf({ repository: RELAY_FULL_NAME, path: "pr-12/huge.png" })).toMatch(
            /^Not shown: a picture is kept up to 1\.5 MB, .* pr-12\/huge\.png \(in Acme\/Relay at pr-assets\)$/u,
          );

          expect(yield* reasonOf({ repository: RELAY_FULL_NAME, path: "pr-12/notes.txt" })).toMatch(
            /^Not shown: that file is not a PNG, JPEG, or WebP image.* pr-12\/notes\.txt \(in Acme\/Relay at pr-assets\)$/u,
          );

          expect(yield* reasonOf({ repository: "Acme/Vault", path: SHOT })).toBe(
            "Not shown: name repository as one you work in: `Acme/Relay`.",
          );

          expect(github.asked.map((each) => each.path)).not.toContain(SHOT);
        }),
    );
  },
);
