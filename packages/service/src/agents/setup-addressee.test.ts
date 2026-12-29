import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { type Agent, readAgent } from "@repo/database/models/agent-store";
import { member } from "@repo/database/schemas/auth";
import {
  getTestDB,
  joinManager,
  joinWorkspace,
  openAccount,
  openManagerAgent,
  openPrivateManager,
  openRunningTurn,
  openWorkspace,
  takeChatLine,
} from "@repo/database/testing";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { and, eq } from "drizzle-orm";
import { Effect, Option, Result } from "effect";
import { expect } from "vitest";
import { HOSTED_REFUSAL } from "../http/http-effect.js";
import { setupAddresseeOf } from "./setup-addressee.js";

const { ADMIN, MEMBER, OWNER } = WORKSPACE_ROLE;

const opened = Effect.gen(function* () {
  const creator = yield* openAccount;
  const workspaceId = yield* openWorkspace(creator);
  const { id } = yield* openManagerAgent(creator, workspaceId);
  const manager = Option.getOrThrow(yield* readAgent(creator, id));

  const joined = (role: typeof ADMIN | typeof MEMBER) =>
    Effect.gen(function* () {
      const userId = yield* openAccount;
      yield* joinWorkspace(workspaceId, userId, role);

      return userId;
    });

  return { creator, workspaceId, manager, joined };
});

const askedBy = (manager: Agent, ...members: readonly string[]) =>
  Effect.gen(function* () {
    const turnId = yield* openRunningTurn(
      { userId: manager.userId, conversationId: manager.conversationId },
      [],
    );

    return yield* Effect.forEach(members, (userId) =>
      Effect.gen(function* () {
        const chatId = randomUUID().slice(0, 8);
        yield* takeChatLine(manager, { member: userId, chatId, turnId });

        return chatId;
      }),
    );
  });

const demoted = (userId: string, workspaceId: string) =>
  Database.use((db) =>
    db
      .update(member)
      .set({ role: MEMBER })
      .where(and(eq(member.userId, userId), eq(member.organizationId, workspaceId))),
  );

const addressed = (manager: Agent, role?: typeof ADMIN | typeof OWNER, fromMessage?: string) =>
  Effect.map(
    setupAddresseeOf(manager, fromMessage, role),
    (found) => Result.getOrThrow(found).userId,
  );

it.layer(getTestDB())("who a setup card is addressed to", (it) => {
  it.effect("the admin who asked takes the card, whichever role below owner it needs", () =>
    Effect.gen(function* () {
      const { creator, manager, joined } = yield* opened;
      const admin = yield* joined(ADMIN);
      yield* askedBy(manager, admin);

      expect(yield* addressed(manager)).toBe(admin);
      expect(yield* addressed(manager, ADMIN)).toBe(admin);
      expect(yield* addressed(manager, OWNER)).toBe(creator);
    }),
  );

  it.effect(
    "a member who asked takes a personal card, and an admin-only one goes to the creator, else another admin, else no one",
    () =>
      Effect.gen(function* () {
        const { creator, workspaceId, manager, joined } = yield* opened;
        const asker = yield* joined(MEMBER);
        yield* joined(MEMBER);
        yield* askedBy(manager, asker);

        expect(yield* addressed(manager)).toBe(asker);
        expect(yield* addressed(manager, ADMIN)).toBe(creator);

        yield* demoted(creator, workspaceId);
        expect(yield* Effect.flip(setupAddresseeOf(manager, undefined, ADMIN))).toEqual(
          HOSTED_REFUSAL.NOT_PERMITTED,
        );

        const admin = yield* joined(ADMIN);
        expect(yield* addressed(manager, ADMIN)).toBe(admin);
      }),
  );

  it.effect("a turn no member asked for addresses the creator, or an admin once they are not", () =>
    Effect.gen(function* () {
      const { creator, workspaceId, manager, joined } = yield* opened;
      const admin = yield* joined(ADMIN);
      yield* askedBy(manager);

      expect(yield* addressed(manager)).toBe(creator);
      expect(yield* addressed(manager, ADMIN)).toBe(creator);

      yield* demoted(creator, workspaceId);
      expect(yield* addressed(manager)).toBe(creator);
      expect(yield* addressed(manager, ADMIN)).toBe(admin);
    }),
  );

  it.effect(
    "neither someone outside the workspace nor an admin outside a private manager is addressed",
    () =>
      Effect.gen(function* () {
        const { creator, workspaceId, manager, joined } = yield* opened;
        const outsider = yield* openAccount;
        yield* openWorkspace(outsider);
        yield* askedBy(manager, outsider);

        expect(yield* addressed(manager)).toBe(creator);
        expect(yield* addressed(manager, ADMIN)).toBe(creator);

        const { id } = yield* openPrivateManager(creator, workspaceId);
        const kept = Option.getOrThrow(yield* readAgent(creator, id));
        const admin = yield* joined(ADMIN);
        yield* askedBy(kept, admin);
        expect(yield* addressed(kept)).toBe(creator);

        yield* demoted(creator, workspaceId);
        expect(yield* Effect.flip(setupAddresseeOf(kept, undefined, ADMIN))).toEqual(
          HOSTED_REFUSAL.NOT_PERMITTED,
        );

        yield* joinManager(kept.id, admin);
        expect(yield* addressed(kept, ADMIN)).toBe(admin);
      }),
  );

  it.effect("a turn two members asked in addresses the one named, and neither unnamed", () =>
    Effect.gen(function* () {
      const { manager, joined } = yield* opened;
      const one = yield* joined(MEMBER);
      const two = yield* joined(MEMBER);
      const [first = "", second = ""] = yield* askedBy(manager, one, two);
      const unnamed = yield* setupAddresseeOf(manager, undefined);

      expect(Result.isFailure(unnamed) && unnamed.failure).toContain(`${first}, ${second}`);
      expect(yield* addressed(manager, undefined, second)).toBe(two);
    }),
  );
});
