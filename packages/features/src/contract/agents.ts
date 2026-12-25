import { openapi } from "@orpc/openapi";
import { HTTP_METHOD } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import {
  agentPermissionModeRequestSchema,
  approvalAnswerAnswerSchema,
  approvalAnswerRequestSchema,
} from "../agent-approval-wire.js";
import {
  AGENT_BOUNDS,
  AGENT_LIST_KIND,
  AGENT_LIST_QUERY,
  AGENT_WORKSPACE_QUERY,
  agentAnswerSchema,
  agentArchiveRequestSchema,
  agentChangesAnswerSchema,
  agentChatHoldSchema,
  agentDeleteAnswerSchema,
  agentFaceRequestSchema,
  agentInstructionsRequestSchema,
  agentListAnswerSchema,
  agentPageAnswerSchema,
  agentPinRequestSchema,
  agentReadRequestSchema,
  agentRenameRequestSchema,
  agentReviewOptionsAnswerSchema,
  agentRewindRequestSchema,
  agentServersRequestSchema,
  agentStartRequestSchema,
  agentThreadDoneAnswerSchema,
  agentThreadDoneRequestSchema,
  agentThreadRemindAnswerSchema,
  agentTurnChangesAnswerSchema,
  agentWarmAnswerSchema,
  agentWorkspaceListAnswerSchema,
  MAXIMUM_START_BODY_BYTES,
} from "../agent-wire.js";
import { inboxRemindRequestSchema } from "../inbox-wire.js";
import { MANAGER_CREATE_BODY_BYTES, managerCreateRequestSchema } from "../manager-wire.js";
import { modelChoiceSchema } from "../models-wire.js";
import { replyButtonSentSchema, replyButtonViewSchema } from "../reply-button-wire.js";
import { HOSTED_SERVICE_PATH } from "../service-paths.js";
import { HOSTED_API_ERROR, wireUuidSchema } from "../service-wire.js";
import { taskStatusSchema } from "../task-wire.js";
import {
  runActionOutputAnswerSchema,
  sandboxResumedAnswerSchema,
  terminalCreatedAnswerSchema,
  terminalCreateRequestSchema,
  terminalRenameRequestSchema,
  terminalsAnswerSchema,
} from "../terminal-wire.js";
import {
  defaultMachineRequestSchema,
  workspaceToolsAnswerSchema,
} from "../workspace-tools-wire.js";
import { bodyCap, declaredProcedure, exactBodyInput, exactInput, refuses } from "./base.js";
import { MESSAGE_REFUSALS } from "./messages.js";

const CHOICE_BODY_BYTES = 4_096 + 6 * AGENT_BOUNDS.MAX_INSTRUCTIONS_CHARS;

const REMIND_BODY_BYTES = 1_024;

const TERMINAL_BODY_BYTES = 1_024;

const SANDBOX_REFUSALS = [
  HOSTED_API_ERROR.NOT_FOUND,
  HOSTED_API_ERROR.NOT_PERMITTED,
  HOSTED_API_ERROR.AGENT_RETIRED,
  HOSTED_API_ERROR.SANDBOX_SNAPSHOT_GONE,
  HOSTED_API_ERROR.UPSTREAM_ERROR,
] as const;

const sandboxProcedure = declaredProcedure.errors(refuses(...SANDBOX_REFUSALS));

const shellProcedure = sandboxProcedure.errors(
  refuses(HOSTED_API_ERROR.AGENT_NOT_READY, HOSTED_API_ERROR.SANDBOX_STOPPED),
);

export const STOP_REFUSALS = [
  HOSTED_API_ERROR.NOT_FOUND,
  HOSTED_API_ERROR.NOT_PERMITTED,
  HOSTED_API_ERROR.AGENT_NOT_READY,
  HOSTED_API_ERROR.NATIVE_AGENT_NOT_HERE,
  HOSTED_API_ERROR.AGENT_RETIRED,
  HOSTED_API_ERROR.DEVICE_REMOVED,
  HOSTED_API_ERROR.LOCAL_AGENT_REFUSED,
] as const;

const AGENT_STOP_REFUSALS = [
  HOSTED_API_ERROR.NOT_FOUND,
  HOSTED_API_ERROR.NOT_PERMITTED,
  HOSTED_API_ERROR.NATIVE_AGENT_NOT_HERE,
  HOSTED_API_ERROR.AGENT_RETIRED,
  HOSTED_API_ERROR.DEVICE_REMOVED,
  HOSTED_API_ERROR.LOCAL_AGENT_REFUSED,
] as const;

const CHANGE_REFUSALS = [
  ...STOP_REFUSALS,
  HOSTED_API_ERROR.ALREADY_WRITTEN,
  HOSTED_API_ERROR.PERMISSION_MODE_REFUSED,
] as const;

const APPROVAL_ANSWER_REFUSALS = [
  HOSTED_API_ERROR.NOT_FOUND,
  HOSTED_API_ERROR.NOT_PERMITTED,
  HOSTED_API_ERROR.APPROVAL_SETTLED,
  HOSTED_API_ERROR.UNAVAILABLE,
] as const;

const START_REFUSALS = [
  HOSTED_API_ERROR.NOT_FOUND,
  HOSTED_API_ERROR.NOT_PERMITTED,
  HOSTED_API_ERROR.NO_REPOSITORY,
  HOSTED_API_ERROR.BRANCH_NOT_FOUND,
  HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE,
  HOSTED_API_ERROR.GITHUB_UNANSWERED,
  HOSTED_API_ERROR.LOCAL_AGENT_REFUSED,
  HOSTED_API_ERROR.DEVICE_REMOVED,
  HOSTED_API_ERROR.BILLING_REQUIRED,
  HOSTED_API_ERROR.AGENT_CREDENTIAL_MISSING,
  HOSTED_API_ERROR.AGENT_API_KEY_UNREADABLE,
  HOSTED_API_ERROR.AGENT_PLAN_SIGNED_OUT,
  HOSTED_API_ERROR.AGENT_PLAN_UNREACHABLE,
  HOSTED_API_ERROR.AGENT_PLAN_LIMIT_REACHED,
  HOSTED_API_ERROR.AGENT_PLAN_INELIGIBLE,
  HOSTED_API_ERROR.AGENT_RETIRED,
  HOSTED_API_ERROR.NATIVE_AGENT_NOT_HERE,
  HOSTED_API_ERROR.PERMISSION_MODE_REFUSED,
  HOSTED_API_ERROR.ID_TAKEN,
  HOSTED_API_ERROR.UPLOAD_NOT_KEPT,
] as const;

const AGENT_PATH = `${HOSTED_SERVICE_PATH.AGENTS}/{id}` as const;

const TERMINALS_PATH = `${AGENT_PATH}/terminals` as const;

export const AGENT_START_STATUS = { CREATED: 201, STARTED_BEFORE: 200 } as const;

const buttonParams = EffectSchema.Struct({
  id: EffectSchema.String,
  button: EffectSchema.String,
});

const PRESS_REFUSALS = [...new Set([...START_REFUSALS, ...MESSAGE_REFUSALS])];

const idParams = EffectSchema.Struct({ id: EffectSchema.String });

const threadParams = EffectSchema.Struct({
  id: EffectSchema.String,
  thread: EffectSchema.String,
});

const approvalParams = EffectSchema.Struct({
  id: EffectSchema.String,
  approval: EffectSchema.String,
});

const APPROVAL_BODY_BYTES = 32_768;

const terminalParams = EffectSchema.Struct({
  id: EffectSchema.String,
  terminal: EffectSchema.String,
});

const runActionParams = EffectSchema.Struct({
  id: EffectSchema.String,
  action: EffectSchema.String,
});

const RUN_ACTION_PATH = `${AGENT_PATH}/run-actions/{action}` as const;

const offsetQuery = EffectSchema.NumberFromString.pipe(
  EffectSchema.decodeTo(EffectSchema.Int.check(EffectSchema.isGreaterThanOrEqualTo(0))),
);

const archivedQuery = EffectSchema.optionalKey(EffectSchema.String);

const pullRequestNumberQuery = EffectSchema.NumberFromString.pipe(
  EffectSchema.decodeTo(
    EffectSchema.Int.check(
      EffectSchema.isBetween({ minimum: 1, maximum: AGENT_BOUNDS.MAX_PULL_REQUEST_NUMBER }),
    ),
  ),
);

const agentChangeRequestSchema = EffectSchema.Union([
  agentRenameRequestSchema,
  agentArchiveRequestSchema,
  agentPinRequestSchema,
  agentReadRequestSchema,
  agentServersRequestSchema,
  agentPermissionModeRequestSchema,
  agentFaceRequestSchema,
  agentInstructionsRequestSchema,
  modelChoiceSchema,
]);

const startAnswerSchema = EffectSchema.Struct({
  status: EffectSchema.Literals(Object.values(AGENT_START_STATUS)),
  body: agentAnswerSchema,
});

export const agentsContract = {
  listOfWorkspace: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.AGENTS }))
    .input(
      EffectSchema.Struct({
        [AGENT_WORKSPACE_QUERY.WORKSPACE_ID]: EffectSchema.optionalKey(EffectSchema.String),
        [AGENT_WORKSPACE_QUERY.REPOSITORY]: EffectSchema.optionalKey(EffectSchema.String),
        [AGENT_WORKSPACE_QUERY.WORDS]: EffectSchema.optionalKey(EffectSchema.String),
        [AGENT_WORKSPACE_QUERY.ARCHIVED]: archivedQuery,
        [AGENT_WORKSPACE_QUERY.KIND]: EffectSchema.optionalKey(
          EffectSchema.Literals(Object.values(AGENT_LIST_KIND)),
        ),
        [AGENT_WORKSPACE_QUERY.STARTED_BY]: EffectSchema.optionalKey(EffectSchema.String),
        [AGENT_WORKSPACE_QUERY.TASK_STATUS]: EffectSchema.optionalKey(taskStatusSchema),
        [AGENT_WORKSPACE_QUERY.PULL_REQUEST_REPOSITORY]: EffectSchema.optionalKey(
          EffectSchema.String,
        ),
        [AGENT_WORKSPACE_QUERY.PULL_REQUEST_NUMBER]:
          EffectSchema.optionalKey(pullRequestNumberQuery),
        [AGENT_WORKSPACE_QUERY.OFFSET]: EffectSchema.optionalKey(offsetQuery),
      }),
    )
    .output(EffectSchema.flip(agentWorkspaceListAnswerSchema)),
  listOfTask: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.GET, path: `${HOSTED_SERVICE_PATH.TASKS}/{id}/agents` }))
    .input(
      EffectSchema.Struct({
        id: EffectSchema.String,
        [AGENT_LIST_QUERY.ARCHIVED]: archivedQuery,
      }),
    )
    .output(EffectSchema.flip(agentListAnswerSchema)),
  start: declaredProcedure
    .errors(refuses(...START_REFUSALS))
    .meta(bodyCap(MAXIMUM_START_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: `${HOSTED_SERVICE_PATH.TASKS}/{id}/agents`,
        inputStructure: "detailed",
        outputStructure: "detailed",
      }),
    )
    .input(exactBodyInput(idParams, agentStartRequestSchema))
    .output(EffectSchema.flip(startAnswerSchema)),
  createManager: declaredProcedure
    .errors(refuses(...START_REFUSALS))
    .meta(bodyCap(MANAGER_CREATE_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: HOSTED_SERVICE_PATH.MANAGERS,
        outputStructure: "detailed",
      }),
    )
    .input(exactInput(managerCreateRequestSchema))
    .output(EffectSchema.flip(startAnswerSchema)),
  startFrom: declaredProcedure
    .errors(refuses(...START_REFUSALS))
    .meta(bodyCap(MAXIMUM_START_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: `${AGENT_PATH}/agents`,
        inputStructure: "detailed",
        outputStructure: "detailed",
      }),
    )
    .input(exactBodyInput(idParams, agentStartRequestSchema))
    .output(EffectSchema.flip(startAnswerSchema)),
  readButton: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.GET, path: `${AGENT_PATH}/buttons/{button}` }))
    .input(buttonParams)
    .output(EffectSchema.flip(replyButtonViewSchema)),
  pressButton: declaredProcedure
    .errors(refuses(...PRESS_REFUSALS))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: `${AGENT_PATH}/buttons/{button}/press`,
        inputStructure: "detailed",
      }),
    )
    .input(exactBodyInput(buttonParams, replyButtonSentSchema))
    .output(EffectSchema.flip(replyButtonViewSchema)),
  read: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.GET, path: AGENT_PATH }))
    .input(idParams)
    .output(EffectSchema.flip(agentPageAnswerSchema)),
  change: declaredProcedure
    .errors(refuses(...CHANGE_REFUSALS))
    .meta(bodyCap(CHOICE_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.PATCH, path: AGENT_PATH, inputStructure: "detailed" }))
    .input(exactBodyInput(idParams, agentChangeRequestSchema))
    .output(EffectSchema.flip(agentAnswerSchema)),
  remindThread: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.ALREADY_WRITTEN))
    .meta(bodyCap(REMIND_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.PUT,
        path: `${AGENT_PATH}/chat-threads/{thread}/remind`,
        inputStructure: "detailed",
      }),
    )
    .input(exactBodyInput(threadParams, inboxRemindRequestSchema))
    .output(EffectSchema.flip(agentThreadRemindAnswerSchema)),
  doneThread: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.ALREADY_WRITTEN))
    .meta(bodyCap(REMIND_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.PUT,
        path: `${AGENT_PATH}/chat-threads/{thread}/done`,
        inputStructure: "detailed",
      }),
    )
    .input(exactBodyInput(threadParams, agentThreadDoneRequestSchema))
    .output(EffectSchema.flip(agentThreadDoneAnswerSchema)),
  answerApproval: declaredProcedure
    .errors(refuses(...APPROVAL_ANSWER_REFUSALS))
    .meta(bodyCap(APPROVAL_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: `${AGENT_PATH}/approvals/{approval}`,
        inputStructure: "detailed",
      }),
    )
    .input(exactBodyInput(approvalParams, approvalAnswerRequestSchema))
    .output(EffectSchema.flip(approvalAnswerAnswerSchema)),
  delete: declaredProcedure
    .errors(refuses(...STOP_REFUSALS))
    .meta(openapi({ method: HTTP_METHOD.DELETE, path: AGENT_PATH }))
    .input(idParams)
    .output(EffectSchema.flip(agentDeleteAnswerSchema)),
  stop: declaredProcedure
    .errors(refuses(...AGENT_STOP_REFUSALS))
    .meta(openapi({ method: HTTP_METHOD.POST, path: `${AGENT_PATH}/stop` }))
    .input(idParams)
    .output(EffectSchema.flip(agentAnswerSchema)),
  clear: declaredProcedure
    .errors(
      refuses(
        HOSTED_API_ERROR.NOT_FOUND,
        HOSTED_API_ERROR.NOT_PERMITTED,
        HOSTED_API_ERROR.AGENT_NOT_READY,
        HOSTED_API_ERROR.INVALID_REQUEST,
      ),
    )
    .meta(openapi({ method: HTTP_METHOD.POST, path: `${AGENT_PATH}/clear` }))
    .input(idParams)
    .output(EffectSchema.flip(agentAnswerSchema)),
  boot: declaredProcedure
    .errors(
      refuses(
        HOSTED_API_ERROR.NOT_FOUND,
        HOSTED_API_ERROR.NOT_PERMITTED,
        HOSTED_API_ERROR.INVALID_REQUEST,
      ),
    )
    .meta(openapi({ method: HTTP_METHOD.POST, path: `${AGENT_PATH}/boot` }))
    .input(idParams)
    .output(EffectSchema.flip(agentAnswerSchema)),
  warm: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.POST, path: `${AGENT_PATH}/warm` }))
    .input(
      EffectSchema.Struct({
        ...idParams.fields,
        chat: EffectSchema.optionalKey(agentChatHoldSchema.fields.chat),
        holder: EffectSchema.optionalKey(agentChatHoldSchema.fields.holder),
      }),
    )
    .output(EffectSchema.flip(agentWarmAnswerSchema)),
  rewind: declaredProcedure
    .errors(
      refuses(
        HOSTED_API_ERROR.NOT_FOUND,
        HOSTED_API_ERROR.NOT_PERMITTED,
        HOSTED_API_ERROR.CHECKOUT_SNAPSHOT_MISSING,
        HOSTED_API_ERROR.LOCAL_AGENT_REFUSED,
        HOSTED_API_ERROR.DEVICE_REMOVED,
      ),
    )
    .meta(bodyCap(CHOICE_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: `${AGENT_PATH}/rewind`,
        inputStructure: "detailed",
      }),
    )
    .input(exactBodyInput(idParams, agentRewindRequestSchema))
    .output(EffectSchema.flip(agentAnswerSchema)),
  changes: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE))
    .meta(openapi({ method: HTTP_METHOD.GET, path: `${AGENT_PATH}/changes` }))
    .input(
      EffectSchema.Struct({
        id: EffectSchema.String,
        number: EffectSchema.optionalKey(EffectSchema.String),
      }),
    )
    .output(EffectSchema.flip(agentChangesAnswerSchema)),
  turnChanges: declaredProcedure
    .errors(
      refuses(
        HOSTED_API_ERROR.NOT_FOUND,
        HOSTED_API_ERROR.CHECKOUT_SNAPSHOT_MISSING,
        HOSTED_API_ERROR.LOCAL_AGENT_REFUSED,
        HOSTED_API_ERROR.DEVICE_REMOVED,
      ),
    )
    .meta(openapi({ method: HTTP_METHOD.GET, path: `${AGENT_PATH}/turn-changes` }))
    .input(EffectSchema.Struct({ id: EffectSchema.String, messageId: wireUuidSchema }))
    .output(EffectSchema.flip(agentTurnChangesAnswerSchema)),
  reviewOptions: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE))
    .meta(openapi({ method: HTTP_METHOD.GET, path: `${AGENT_PATH}/review-options` }))
    .input(idParams)
    .output(EffectSchema.flip(agentReviewOptionsAnswerSchema)),
  workspaceTools: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.GET, path: `${AGENT_PATH}/workspace-tools` }))
    .input(idParams)
    .output(EffectSchema.flip(workspaceToolsAnswerSchema)),
  setDefaultMachine: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED))
    .meta(bodyCap(CHOICE_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.PUT,
        path: `${AGENT_PATH}/default-machine`,
        inputStructure: "detailed",
      }),
    )
    .input(exactBodyInput(idParams, defaultMachineRequestSchema))
    .output(EffectSchema.flip(workspaceToolsAnswerSchema)),
  sandboxResume: sandboxProcedure
    .meta(openapi({ method: HTTP_METHOD.POST, path: `${AGENT_PATH}/sandbox/resume` }))
    .input(idParams)
    .output(EffectSchema.flip(sandboxResumedAnswerSchema)),
  sandboxReset: declaredProcedure
    .errors(
      refuses(
        HOSTED_API_ERROR.NOT_FOUND,
        HOSTED_API_ERROR.AGENT_NOT_READY,
        HOSTED_API_ERROR.INVALID_REQUEST,
      ),
    )
    .meta(openapi({ method: HTTP_METHOD.POST, path: `${AGENT_PATH}/sandbox/reset` }))
    .input(idParams)
    .output(EffectSchema.flip(agentAnswerSchema)),
  terminals: sandboxProcedure
    .meta(openapi({ method: HTTP_METHOD.GET, path: TERMINALS_PATH }))
    .input(idParams)
    .output(EffectSchema.flip(terminalsAnswerSchema)),
  openTerminal: shellProcedure
    .meta(bodyCap(TERMINAL_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: TERMINALS_PATH,
        inputStructure: "detailed",
        successStatus: 201,
      }),
    )
    .input(exactBodyInput(idParams, terminalCreateRequestSchema))
    .output(EffectSchema.flip(terminalCreatedAnswerSchema)),
  renameTerminal: shellProcedure
    .meta(bodyCap(TERMINAL_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.PATCH,
        path: `${TERMINALS_PATH}/{terminal}`,
        inputStructure: "detailed",
      }),
    )
    .input(exactBodyInput(terminalParams, terminalRenameRequestSchema))
    .output(EffectSchema.flip(terminalsAnswerSchema)),
  runAction: shellProcedure
    .meta(openapi({ method: HTTP_METHOD.POST, path: RUN_ACTION_PATH }))
    .input(runActionParams)
    .output(EffectSchema.flip(terminalCreatedAnswerSchema)),
  stopRunAction: shellProcedure
    .meta(openapi({ method: HTTP_METHOD.POST, path: `${RUN_ACTION_PATH}/stop` }))
    .input(runActionParams)
    .output(EffectSchema.flip(terminalsAnswerSchema)),
  runActionOutput: shellProcedure
    .meta(openapi({ method: HTTP_METHOD.GET, path: `${RUN_ACTION_PATH}/output` }))
    .input(
      EffectSchema.Struct({
        ...runActionParams.fields,
        at: EffectSchema.optionalKey(offsetQuery),
      }),
    )
    .output(EffectSchema.flip(runActionOutputAnswerSchema)),
  endTerminal: shellProcedure
    .meta(openapi({ method: HTTP_METHOD.DELETE, path: `${TERMINALS_PATH}/{terminal}` }))
    .input(terminalParams)
    .output(EffectSchema.flip(terminalsAnswerSchema)),
};
