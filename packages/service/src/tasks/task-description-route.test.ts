import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import {
  DESCRIPTION_REVISION,
  type DescriptionWriter,
  listRevisions,
} from "@repo/database/models/description-revisions";
import { fakeWorkspaceSeams, getTestDB, startTask } from "@repo/database/testing";
import { HOSTED_API_ERROR, IDEMPOTENCY_KEY } from "@repo/features";
import type { DescriptionEditRequest } from "@repo/features/description-edit";
import { DESCRIPTION_ACTOR } from "@repo/features/task-wire";
import { Clock, type Context, Duration, Effect, Layer, Option } from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { sessionSandboxesLayer } from "../agents/session-sandboxes.js";
import type { WebServices } from "../runtime.js";
import { fakeGitHub, GITHUB_APP_WITH_TOKENS, openTokenMember } from "../testing/github-app-fake.js";
import { hostedFetchAsClient } from "../testing/hosted-client.js";
import { keepAwakeDetached } from "../testing/session-sandboxes-fake.js";
import { added } from "../testing/task-contents.js";
import { saveNotes } from "./description-notes.js";
import { tasksProcedures } from "./tasks-procedures.js";

const ORIGIN = "https://app.test";
const BEARER = "Bearer owner";
const DEVELOPER: DescriptionWriter = { actor: DESCRIPTION_ACTOR.DEVELOPER };

const sending = (userId: string) =>
  Effect.gen(function* () {
    const github = fakeGitHub(() => Response.json({}, { status: 404 }), GITHUB_APP_WITH_TOKENS);

    const services = yield* Effect.context<never>().pipe(
      Effect.provide(
        Layer.mergeAll(
          Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
          Layer.succeed(Database, yield* Database),
          Layer.succeed(Clock.Clock, yield* Clock.Clock),
          github.layer,
        ),
      ),
    );

    const handle = hostedFetchAsClient({
      tasks: tasksProcedures({
        resolveUserId: (incoming: Request) =>
          Effect.succeed(
            incoming.headers.get("authorization") === BEARER ? Option.some(userId) : Option.none(),
          ),
        sessionSandboxes: sessionSandboxesLayer,
        keepAwake: keepAwakeDetached,
        workspaces: yield* fakeWorkspaceSeams,
      }),
    });

    // SAFETY: a restore yields the store and the clock alone, which is all a test provides of the web runtime's services.
    const webServices = services as Context.Context<WebServices>;

    return (path: string, key: string, body?: DescriptionEditRequest) =>
      Effect.promise(async () => {
        const response = await handle(
          new Request(new URL(`/api/tasks/${path}`, ORIGIN), {
            method: "POST",
            headers: {
              authorization: BEARER,
              [IDEMPOTENCY_KEY.HEADER]: key,
              ...(body === undefined ? undefined : { "content-type": "application/json" }),
            },
            ...(body === undefined ? undefined : { body: JSON.stringify(body) }),
          }),
          webServices,
        );

        return { status: response.status, body: JSON.parse(await response.text()) };
      });
  });

it.layer(getTestDB())("a description's restore over the route", (it) => {
  it.effect("a restore sent again under its key writes no second revision", () =>
    Effect.gen(function* () {
      const userId = yield* openTokenMember();
      const { id: taskId } = yield* startTask(userId, { name: "Teammate invitations" });

      yield* Effect.forEach(
        [
          ["Context", "Only admins can invite."],
          ["Goal", "Members invite by email."],
        ] as const,
        ([heading, text]) =>
          Effect.andThen(
            saveNotes({ userId, taskId }, [added(heading, text)], DEVELOPER),
            TestClock.adjust(Duration.millis(DESCRIPTION_REVISION.JOIN_WITHIN_MS + 1)),
          ),
        { discard: true },
      );

      const send = yield* sending(userId);
      const restore = `${taskId}/description/revisions/1/restore`;
      const first = yield* send(restore, "restore-once");
      yield* TestClock.adjust(Duration.millis(DESCRIPTION_REVISION.JOIN_WITHIN_MS + 1));
      const again = yield* send(restore, "restore-once");
      const { revisions } = yield* listRevisions(userId, taskId);

      assert.equal(first.status, 200);
      assert.deepEqual(again, { status: 409, body: { error: HOSTED_API_ERROR.ALREADY_WRITTEN } });
      assert.deepEqual(
        revisions.map((revision) => revision.seq),
        [3, 2, 1],
      );
    }),
  );

  it.effect("a restore whose receipt was lost is undone, so its replay writes it once", () =>
    Effect.gen(function* () {
      const userId = yield* openTokenMember();
      const { id: taskId } = yield* startTask(userId, { name: "Teammate invitations" });

      yield* Effect.forEach(
        [
          ["Context", "Only admins can invite."],
          ["Goal", "Members invite by email."],
        ] as const,
        ([heading, text]) =>
          Effect.andThen(
            saveNotes({ userId, taskId }, [added(heading, text)], DEVELOPER),
            TestClock.adjust(Duration.millis(DESCRIPTION_REVISION.JOIN_WITHIN_MS + 1)),
          ),
        { discard: true },
      );

      const sql = yield* SqlClient.SqlClient;
      yield* sql.unsafe(`
        CREATE FUNCTION receipt_lost() RETURNS trigger AS $$
        BEGIN RAISE EXCEPTION 'the receipt was lost'; END;
        $$ LANGUAGE plpgsql`);
      yield* sql.unsafe(
        "CREATE TRIGGER receipt_lost BEFORE INSERT ON write_receipt FOR EACH ROW EXECUTE FUNCTION receipt_lost()",
      );
      const send = yield* sending(userId);
      const restore = `${taskId}/description/revisions/1/restore`;
      const lost = yield* send(restore, "restore-lost");
      yield* sql.unsafe("DROP TRIGGER receipt_lost ON write_receipt");
      yield* TestClock.adjust(Duration.millis(DESCRIPTION_REVISION.JOIN_WITHIN_MS + 1));
      const replayed = yield* send(restore, "restore-lost");
      const { revisions } = yield* listRevisions(userId, taskId);

      assert.notEqual(lost.status, 200);
      assert.equal(replayed.status, 200);
      assert.deepEqual(
        revisions.map((revision) => revision.seq),
        [3, 2, 1],
      );
    }),
  );

  it.effect(
    "an edit that conflicts answers its conflict again under its key, and one that saved is written once",
    () =>
      Effect.gen(function* () {
        const userId = yield* openTokenMember();
        const { id: taskId } = yield* startTask(userId, { name: "Teammate invitations" });
        yield* saveNotes(
          { userId, taskId },
          [added("Context", "Only admins can invite.")],
          DEVELOPER,
        );
        const send = yield* sending(userId);
        const edit = { description: { base: "A stale body.", value: "" } };

        const first = yield* send(`${taskId}/description`, "edit-once", edit);
        const again = yield* send(`${taskId}/description`, "edit-once", edit);

        assert.equal(first.status, 200);
        assert.ok("conflict" in first.body);
        assert.deepEqual(again, first);

        const current = first.body.conflict.current;
        const fixed = { description: { base: current, value: `${current}\n\nInvites expire.` } };
        const saved = yield* send(`${taskId}/description`, "edit-once", fixed);
        const resent = yield* send(`${taskId}/description`, "edit-once", fixed);

        assert.equal(saved.status, 200);
        assert.ok("task" in saved.body);
        assert.deepEqual(resent, {
          status: 409,
          body: { error: HOSTED_API_ERROR.ALREADY_WRITTEN },
        });
      }),
  );
});
