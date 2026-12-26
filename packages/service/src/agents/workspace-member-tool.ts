import type { DatabaseServices } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { MENTION_KIND } from "@repo/features/mention-link";
import type { WireRecord } from "@repo/wire";
import { Effect, Option, Schema } from "effect";
import { workspaceMembersRead } from "../accounts/workspace-operations.js";
import { ACTION_RESULT_STATUS, type UnparsedWireValue } from "../core.js";
import {
  type AgentReadCall,
  agentToolRejected,
  callerUserId,
  callerWorkspace,
  orStoreRefusal,
} from "./agent-tools.js";
import { workspaceStepOf, writtenMention } from "./written-mentions.js";

const WORKSPACE_MEMBERS_REFUSAL = {
  NO_WORKSPACE:
    "Not listed: the member you work for is no longer a member of your workspace, so its " +
    "members are not read for them.",
  UNREAD: "Not listed: the members could not be read just now. The call may be made again.",
} as const;

const LIST_WORKSPACE_MEMBERS_INPUT = Schema.Struct({});

export const LIST_WORKSPACE_MEMBERS_TOOL = {
  name: AGENT_TOOL.LIST_WORKSPACE_MEMBERS,
  description:
    "List the members of your workspace, owners first, then admins, then members: each with " +
    "their account id (`userId`), name, role (owner, admin, or member), and `mention`, their " +
    `mention link, which ${AGENT_TOOL.POST_THREAD}'s \`to\` and a task's \`assignee\` take as ` +
    "it is written. Answers `accepted` with them, or `rejected` and why.",
  inputSchema: LIST_WORKSPACE_MEMBERS_INPUT,
} as const;

export function runListWorkspaceMembers(
  call: AgentReadCall,
  _input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, DatabaseServices> {
  const { caller } = call;
  const userId = callerUserId(caller);

  return orStoreRefusal(
    Effect.gen(function* () {
      const workspace = yield* callerWorkspace(caller);

      if (Option.isNone(workspace)) {
        return agentToolRejected(WORKSPACE_MEMBERS_REFUSAL.NO_WORKSPACE);
      }

      const step = yield* workspaceStepOf(userId, workspace.value);

      return yield* workspaceMembersRead(yield* memberDb(userId), workspace.value).pipe(
        Effect.map(
          ({ members }): WireRecord => ({
            status: ACTION_RESULT_STATUS.ACCEPTED,
            members: members.map((member) => ({
              userId: member.userId,
              name: member.name,
              role: member.role,
              mention: writtenMention(
                { kind: MENTION_KIND.PERSON, userId: member.userId },
                member.name,
                step,
              ),
            })),
          }),
        ),
        Effect.catch(() => Effect.succeed(agentToolRejected(WORKSPACE_MEMBERS_REFUSAL.UNREAD))),
      );
    }),
  );
}
