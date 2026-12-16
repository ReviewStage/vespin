import { WORKSPACE_RULE_QUERY } from "@repo/features/workspace-rule-wire";
import type { UserIdResolver } from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import {
  addRule,
  approveRule,
  deleteRule,
  dismissRule,
  editRule,
  readWorkspaceRules,
} from "./workspace-rules.js";

export interface WorkspaceRulesProcedureSeams {
  resolveUserId: UserIdResolver;
}

export function workspaceRulesProcedures(seams: WorkspaceRulesProcedureSeams) {
  const signedIn = hosted.workspaceRules.use(accountMiddleware(seams.resolveUserId));

  return {
    list: signedIn.list.effect(function* ({ context, input }) {
      return yield* readWorkspaceRules(context.userId, input.workspaceId);
    }),

    add: signedIn.add.effect(function* ({ context, input }) {
      return yield* addRule(context.userId, input.workspaceId, input.text);
    }),

    edit: signedIn.edit.effect(function* ({ context, input }) {
      return yield* editRule(context.userId, input.workspaceId, input.id, input.text);
    }),

    delete: signedIn.delete.effect(function* ({ context, input }) {
      return yield* deleteRule(
        context.userId,
        input.query[WORKSPACE_RULE_QUERY.WORKSPACE_ID],
        input.query[WORKSPACE_RULE_QUERY.ID],
      );
    }),

    approve: signedIn.approve.effect(function* ({ context, input }) {
      return yield* approveRule(context.userId, input.workspaceId, input.id, input.text);
    }),

    dismiss: signedIn.dismiss.effect(function* ({ context, input }) {
      return yield* dismissRule(context.userId, input.workspaceId, input.id);
    }),
  };
}
