import {
  accountWideWrite,
  readAccountAccess,
  readAccountCreatedAt,
  readAccountPreferences,
  readMemberPreferences,
  writeAccountPreferences,
  writeMemberPreferences,
} from "@repo/database/models/account-store";
import { homeWorkspaceOf } from "@repo/database/models/home-workspace";
import { reachesWorkspace } from "@repo/database/models/workspace-store";
import { Effect } from "effect";
import { accountFastOffer } from "../agents/coder-host/agent-runtime-choice.js";
import { resolveHostedUserId } from "../auth/bearer.js";
import type { AccountProcedureSeams } from "./account-procedures.js";

export function accountProcedureSeams(): AccountProcedureSeams {
  return {
    resolveUserId: resolveHostedUserId,
    readPreferences: (db, workspaceId) =>
      workspaceId === undefined
        ? Effect.map(readAccountPreferences(db), (row) =>
            row === undefined ? undefined : { ...row, agent: undefined },
          )
        : readMemberPreferences(db, workspaceId),
    homeWorkspaceOf,
    reachesWorkspace,
    readCreatedAt: readAccountCreatedAt,
    readAccess: readAccountAccess,
    accountFastOffer,
    writePreferences: (db, workspaceId, write) => {
      if (workspaceId !== undefined) return writeMemberPreferences(db, workspaceId, write);
      const accountWide = accountWideWrite(write);

      return accountWide === undefined
        ? Effect.die("a workspace preference written with no workspace")
        : Effect.map(writeAccountPreferences(db, accountWide), (row) => ({
            ...row,
            agent: undefined,
          }));
    },
  };
}
