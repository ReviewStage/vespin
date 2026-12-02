import {
  readAccountAccess,
  readAccountCreatedAt,
  readAccountPreferences,
  writeAccountPreferences,
} from "@repo/database/models/account-store";
import { accountFastOffer } from "../agents/coder-host/agent-runtime-choice.js";
import { resolveHostedUserId } from "../auth/bearer.js";
import type { AccountProcedureSeams } from "./account-procedures.js";

export function accountProcedureSeams(): AccountProcedureSeams {
  return {
    resolveUserId: resolveHostedUserId,
    readPreferences: readAccountPreferences,
    readCreatedAt: readAccountCreatedAt,
    readAccess: readAccountAccess,
    accountFastOffer,
    writePreferences: writeAccountPreferences,
  };
}
