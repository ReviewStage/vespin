import { memberDb } from "@repo/database/core/scoped-db";
import { readVisibleAgent } from "@repo/database/models/agent-store";
import {
  INBOX_ASK,
  INBOX_REPLY,
  type InboxAnswers,
  type InboxAsk,
} from "@repo/features/inbox-wire";
import { Effect, Option } from "effect";
import { MACHINE_COMMANDS_CONFIRMS } from "../accounts/machine-commands-setting.js";
import { confirmedSettingWrite } from "../accounts/setting-writes.js";
import { WORKSPACE_SETUP_CONFIRMS } from "../accounts/workspace-setup-confirms.js";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../http/http-effect.js";
import { SKILL_CONFIRMS } from "../installed-skills/skill-confirms.js";
import { PROPOSAL_CONFIRMS } from "./proposal-confirms.js";
import type { SetupConfirm, SetupConfirmWrite } from "./setup-confirm.js";

const CONFIRMS: ReadonlyMap<string, SetupConfirm> = new Map([
  ...SKILL_CONFIRMS,
  ...WORKSPACE_SETUP_CONFIRMS,
  ...PROPOSAL_CONFIRMS,
  ...MACHINE_COMMANDS_CONFIRMS,
]);

export const confirmedSetupWrite = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agentId: string,
  ask: InboxAsk,
  answers: InboxAnswers,
) {
  if (ask.type !== INBOX_ASK.SETUP || answers.reply !== INBOX_REPLY.APPROVED) {
    return Effect.void satisfies SetupConfirmWrite;
  }

  const agent = yield* hostedStoreOrUnavailable(readVisibleAgent(userId, agentId));

  if (Option.isNone(agent)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  const reach = { db: yield* memberDb(userId), workspaceId: agent.value.organizationId };
  const confirm = CONFIRMS.get(ask.key);

  const write: SetupConfirmWrite =
    confirm === undefined ? yield* confirmedSettingWrite(reach, ask) : yield* confirm(reach, ask);

  return write;
});
