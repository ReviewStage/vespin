import { type MemberDatabase, memberDb } from "@repo/database/core/scoped-db";
import { MEMBER_MCP_TOOL } from "@repo/features/member-mcp-tool";
import { Effect } from "effect";
import { listAgentEnvironment } from "../agents/agent-environment.js";
import { agentToolRejected } from "../agents/agent-tools.js";
import {
  addManagerMemberAsked,
  listManagerMembersAsked,
  managerMadePrivateAsked,
  managerServersAllowed,
  managerServersAsked,
  removeManagerMemberAsked,
} from "../agents/manager-members.js";
import { ACTION_RESULT_STATUS, HOSTED_API_ERROR } from "../core.js";
import type { HostedRefusal } from "../http/http-effect.js";
import { AdmittedMember } from "./admission.js";

const NO_MANAGER = "no Manager the member can see has that id, or it is a Chief of Staff";

const NO_SUCH_PERSON = `${MEMBER_MCP_TOOL.LIST_WORKSPACE_MEMBERS} names the workspace's members`;

const UNANSWERED =
  "Not confirmed: the Manager could not be read or changed just now. Read it back before calling " +
  "again.";

interface ManagerRefusalWords {
  readonly notFound: string;
  readonly notPermitted?: string;
}

const READ_REFUSAL: ManagerRefusalWords = { notFound: `Not read: ${NO_MANAGER}.` };

const ADD_REFUSAL: ManagerRefusalWords = {
  notFound:
    `Not added: ${NO_MANAGER}, or the person is not in its workspace; ` + `${NO_SUCH_PERSON}.`,
};

const REMOVE_REFUSAL: ManagerRefusalWords = {
  notFound:
    `Not removed: ${NO_MANAGER}, or the person is not one of its members; ` +
    `${MEMBER_MCP_TOOL.LIST_MANAGER_MEMBERS} names them.`,
  notPermitted:
    "Not removed: nobody removes a Manager's owner but the owner, by leaving one with limited access.",
};

const MAKE_PRIVATE_REFUSAL: ManagerRefusalWords = {
  notFound: "Not changed: no Manager the member can see has that id, or it is a Chief of Staff.",
  notPermitted:
    "Not changed: a Manager whose owner left the workspace can't have its access limited.",
};

const SERVERS_REFUSAL: ManagerRefusalWords = {
  notFound: `Not changed: ${NO_MANAGER}.`,
  notPermitted: "Not changed: only the Manager's owner chooses the connections it may use.",
};

const managerAsMember = <A extends object, R>(
  words: ManagerRefusalWords,
  work: (db: MemberDatabase) => Effect.Effect<A, HostedRefusal, R>,
) =>
  Effect.gen(function* () {
    const { userId } = yield* AdmittedMember;

    return yield* work(yield* memberDb(userId)).pipe(
      Effect.map((answer) => ({ status: ACTION_RESULT_STATUS.ACCEPTED, ...answer })),
      Effect.catch(({ error }) =>
        Effect.succeed(
          agentToolRejected(
            error === HOSTED_API_ERROR.NOT_FOUND
              ? words.notFound
              : error === HOSTED_API_ERROR.NOT_PERMITTED && words.notPermitted !== undefined
                ? words.notPermitted
                : UNANSWERED,
          ),
        ),
      ),
    );
  });

export const listManagerMembersAsMember = (agentId: string) =>
  managerAsMember(READ_REFUSAL, (db) => listManagerMembersAsked(db, agentId));

export const addManagerMemberAsMember = (agentId: string, addedId: string) =>
  managerAsMember(ADD_REFUSAL, (db) => addManagerMemberAsked(db, agentId, addedId));

export const removeManagerMemberAsMember = (agentId: string, removedId: string) =>
  managerAsMember(REMOVE_REFUSAL, (db) => removeManagerMemberAsked(db, agentId, removedId));

export const managerMadePrivateAsMember = (agentId: string) =>
  managerAsMember(MAKE_PRIVATE_REFUSAL, (db) => managerMadePrivateAsked(db, agentId));

export const listManagerServersAsMember = (agentId: string) =>
  managerAsMember(READ_REFUSAL, (db) => managerServersAsked(db, agentId));

export const setManagerServersAsMember = (agentId: string, allowedServers: readonly string[]) =>
  managerAsMember(SERVERS_REFUSAL, (db) => managerServersAllowed(db, agentId, allowedServers));

export const listManagerVariablesAsMember = (agentId: string) =>
  managerAsMember(READ_REFUSAL, (db) =>
    Effect.map(listAgentEnvironment(undefined, db, agentId), ({ variables }) => ({
      agentId,
      variables: variables.map(({ value: _value, ...variable }) => variable),
    })),
  );
