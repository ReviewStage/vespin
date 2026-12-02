import { randomUUID } from "node:crypto";
import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { writeAccountPreferences } from "@repo/database/models/account-store";
import {
  createTaskOnce,
  type TaskAssigneeNotMember,
  type TaskManagerRefused,
} from "@repo/database/models/task-store";
import { ensurePersonalWorkspace } from "@repo/database/models/workspace-store";
import { TASK_STATUS } from "@repo/features/task-wire";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { type Cause, Clock, Effect, Option } from "effect";
import {
  type DemoAuth,
  type DemoCredential,
  DemoSeedRefused,
  sealedCredential,
  seedCredential,
} from "./demo-seed.js";

const MEMBER_NAME = "Journey Member";

export interface DemoMemberAsk {
  readonly taskName?: string;
  readonly credential?: DemoCredential;
  readonly setupFinished?: boolean;
}

export interface DemoMemberSeeded {
  readonly userId: string;
  readonly email: string;
  readonly workspaceId: string;
  readonly taskId: string | undefined;
}

function written<A>(step: string, outcome: Option.Option<A>) {
  return Option.match(outcome, {
    onNone: () => Effect.fail(new DemoSeedRefused({ step })),
    onSome: Effect.succeed,
  });
}

export function seedDemoMember(
  auth: DemoAuth,
  ask: DemoMemberAsk,
): Effect.Effect<
  DemoMemberSeeded,
  DemoSeedRefused | Cause.UnknownError | StoreFailure | TaskAssigneeNotMember | TaskManagerRefused,
  DatabaseServices
> {
  return Effect.gen(function* () {
    const userId = randomUUID();
    const email = `${userId}@example.com`;

    const sealed = yield* Effect.transposeOption(
      Option.map(Option.fromNullishOr(ask.credential), (handed) =>
        sealedCredential(handed, userId),
      ),
    );

    const now = new Date(yield* Clock.currentTimeMillis);
    const person = { id: userId, name: MEMBER_NAME, email, role: WORKSPACE_ROLE.OWNER };
    yield* auth.createUser(person, now);

    const workspaceId = yield* written(
      "the member's own workspace",
      yield* ensurePersonalWorkspace(userId, auth.workspaces),
    );

    if (Option.isSome(sealed)) yield* seedCredential(sealed.value);

    if (ask.setupFinished === true) yield* writeAccountPreferences(userId, { setupFinished: true });

    if (ask.taskName === undefined) return { userId, email, workspaceId, taskId: undefined };

    const made = yield* createTaskOnce(userId, {
      id: randomUUID(),
      organizationId: workspaceId,
      name: ask.taskName,
      status: TASK_STATUS.TODO,
      assigneeId: userId,
      text: "",
    });

    const task = yield* written(ask.taskName, made);

    return { userId, email, workspaceId, taskId: task.id };
  });
}
