import { expect, it } from "@effect/vitest";
import type { WorkspaceTokenRepository } from "@repo/features/github-repositories-wire";
import { declaredWrite, entityPool } from "@repo/sync";
import { Deferred, Effect, Fiber } from "effect";
import type { AppTokenRepositories } from "./app-state.js";
import { tokenRepositoryWrites } from "./token-repository-writes.js";

const ACME = "workspace-acme";

const KEPT: WorkspaceTokenRepository = {
  fullName: "acme/kept",
  addedBy: "user-dana",
  addedAt: 1,
  removable: true,
};

const FETCHED: AppTokenRepositories = { [ACME]: { rows: [KEPT] } };

it.effect(
  "a list change still being sent at sign-out stops drawing, and its answer never reaches the next session's list",
  () =>
    Effect.gen(function* () {
      const answered: string[] = [];
      const sending = yield* Deferred.make<void>();
      const served = yield* Deferred.make<void>();

      const pool = yield* entityPool({
        mintKey: () => "key",
        replayedForMs: Number.POSITIVE_INFINITY,
        replayRefused: Effect.void,
      });

      const writes = yield* tokenRepositoryWrites({
        pool,
        fetched: () => FETCHED,
        tell: Effect.void,
        answered: (workspaceId) => Effect.sync(() => answered.push(workspaceId)),
      });

      const write = declaredWrite(
        pool,
        writes.set(
          () =>
            Deferred.succeed(sending, undefined).pipe(
              Effect.andThen(Deferred.await(served)),
              Effect.as({ answer: "sent", rows: [KEPT] }),
            ),
          "unsent",
        ),
      );

      const drawnNames = () => writes.drawn(FETCHED)[ACME]?.rows?.map((each) => each.fullName);

      const added = {
        workspaceId: ACME,
        repositories: ["acme/new"],
        added: true,
        addedBy: "user-dana",
        addedAt: 2,
        session: writes.session(),
      };

      const sent = yield* Effect.forkChild(write(added));
      yield* Deferred.await(sending);
      expect(drawnNames()).toEqual(["acme/new", "acme/kept"]);

      yield* writes.letGo;
      expect(drawnNames()).toEqual(["acme/kept"]);

      yield* Deferred.succeed(served, undefined);
      expect(yield* Fiber.join(sent)).toBe("sent");
      expect(answered).toEqual([]);
      expect(yield* write(added)).toBe("unsent");
    }),
);
