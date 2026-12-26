import { Schema as EffectSchema } from "effect";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { inboxRemindRequestSchema } from "../inbox/inbox-wire.js";
import { HTTP_METHOD } from "../json.js";
import { MESSAGE_REFUSALS } from "../messages/refusals.js";
import { exactBodyInput, exactInput } from "../operation/exact-input.js";
import {
  call,
  mutation,
  OPERATION_SCOPE,
  OPERATION_STRUCTURE,
  query,
} from "../operation/operation.js";
import {
  agentChangesAnswerSchema,
  agentReviewOptionsAnswerSchema,
} from "../pull-requests/pull-request-wire.js";
import { TASKS_PATH } from "../tasks/paths.js";
import { taskStatusSchema } from "../tasks/task-wire.js";
import { wireUuidSchema } from "../wire-uuid.js";
import {
  agentPermissionModeRequestSchema,
  approvalAnswerAnswerSchema,
  approvalAnswerRequestSchema,
} from "./agent-approval.js";
import { AGENT_BOUNDS } from "./agent-bounds.js";
import { agentStartRequestSchema, MAXIMUM_START_BODY_BYTES } from "./agent-start.js";
import {
  AGENT_LIST_KIND,
  AGENT_LIST_QUERY,
  AGENT_WORKSPACE_QUERY,
  agentAnswerSchema,
  agentArchiveRequestSchema,
  agentChatHoldSchema,
  agentDeleteAnswerSchema,
  agentFaceRequestSchema,
  agentListAnswerSchema,
  agentPageAnswerSchema,
  agentPinRequestSchema,
  agentReadRequestSchema,
  agentRenameRequestSchema,
  agentRewindRequestSchema,
  agentServersRequestSchema,
  agentThreadDoneAnswerSchema,
  agentThreadDoneRequestSchema,
  agentThreadRemindAnswerSchema,
  agentTurnChangesAnswerSchema,
  agentWarmAnswerSchema,
  agentWorkspaceListAnswerSchema,
  managerChangeRequestSchema,
} from "./agents-wire.js";
import { MANAGER_CREATE_BODY_BYTES, managerCreateRequestSchema } from "./manager-wire.js";
import { modelChoiceSchema } from "./model-choice.js";
import { AGENTS_PATH, MANAGERS_PATH } from "./paths.js";
import { replyButtonSentSchema, replyButtonViewSchema } from "./reply-button-wire.js";
import { STOP_REFUSALS } from "./stop-refusals.js";
import {
  runActionOutputAnswerSchema,
  sandboxResumedAnswerSchema,
  terminalCreatedAnswerSchema,
  terminalCreateRequestSchema,
  terminalRenameRequestSchema,
  terminalsAnswerSchema,
} from "./terminal-wire.js";
import { defaultMachineRequestSchema, workspaceToolsAnswerSchema } from "./workspace-tools-wire.js";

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

const SHELL_REFUSALS = [
  ...SANDBOX_REFUSALS,
  HOSTED_API_ERROR.AGENT_NOT_READY,
  HOSTED_API_ERROR.SANDBOX_STOPPED,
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

const AGENT_PATH = `${AGENTS_PATH}/{id}` as const;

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
  managerChangeRequestSchema,
  modelChoiceSchema,
]);

const startAnswerSchema = EffectSchema.Struct({
  status: EffectSchema.Literals(Object.values(AGENT_START_STATUS)),
  body: agentAnswerSchema,
});

const SINCE = 36;

export const agentOperations = [
  query({
    name: "agents.listOfWorkspace",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: AGENTS_PATH,
    input: EffectSchema.Struct({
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
      [AGENT_WORKSPACE_QUERY.PULL_REQUEST_NUMBER]: EffectSchema.optionalKey(pullRequestNumberQuery),
      [AGENT_WORKSPACE_QUERY.OFFSET]: EffectSchema.optionalKey(offsetQuery),
    }),
    output: agentWorkspaceListAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  query({
    name: "agents.listOfTask",
    scope: OPERATION_SCOPE.TASK,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${TASKS_PATH}/{id}/agents`,
    input: EffectSchema.Struct({
      id: EffectSchema.String,
      [AGENT_LIST_QUERY.ARCHIVED]: archivedQuery,
    }),
    output: agentListAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "agents.start",
    scope: OPERATION_SCOPE.TASK,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${TASKS_PATH}/{id}/agents`,
    input: exactBodyInput(idParams, agentStartRequestSchema),
    output: startAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    outputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: MAXIMUM_START_BODY_BYTES,
    refuses: START_REFUSALS,
  }),
  mutation({
    name: "agents.createManager",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: MANAGERS_PATH,
    input: exactInput(managerCreateRequestSchema),
    output: startAnswerSchema,
    outputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: MANAGER_CREATE_BODY_BYTES,
    refuses: START_REFUSALS,
  }),
  mutation({
    name: "agents.startFrom",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${AGENT_PATH}/agents`,
    input: exactBodyInput(idParams, agentStartRequestSchema),
    output: startAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    outputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: MAXIMUM_START_BODY_BYTES,
    refuses: START_REFUSALS,
  }),
  query({
    name: "agents.readButton",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${AGENT_PATH}/buttons/{button}`,
    input: buttonParams,
    output: replyButtonViewSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "agents.pressButton",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${AGENT_PATH}/buttons/{button}/press`,
    input: exactBodyInput(buttonParams, replyButtonSentSchema),
    output: replyButtonViewSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    refuses: PRESS_REFUSALS,
  }),
  query({
    name: "agents.read",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: AGENT_PATH,
    input: idParams,
    output: agentPageAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "agents.change",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.PATCH,
    path: AGENT_PATH,
    input: exactBodyInput(idParams, agentChangeRequestSchema),
    output: agentAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: CHOICE_BODY_BYTES,
    refuses: CHANGE_REFUSALS,
  }),
  mutation({
    name: "agents.remindThread",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.PUT,
    path: `${AGENT_PATH}/chat-threads/{thread}/remind`,
    input: exactBodyInput(threadParams, inboxRemindRequestSchema),
    output: agentThreadRemindAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: REMIND_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.ALREADY_WRITTEN],
  }),
  mutation({
    name: "agents.doneThread",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.PUT,
    path: `${AGENT_PATH}/chat-threads/{thread}/done`,
    input: exactBodyInput(threadParams, agentThreadDoneRequestSchema),
    output: agentThreadDoneAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: REMIND_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.ALREADY_WRITTEN],
  }),
  mutation({
    name: "agents.answerApproval",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${AGENT_PATH}/approvals/{approval}`,
    input: exactBodyInput(approvalParams, approvalAnswerRequestSchema),
    output: approvalAnswerAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: APPROVAL_BODY_BYTES,
    refuses: APPROVAL_ANSWER_REFUSALS,
  }),
  mutation({
    name: "agents.delete",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.DELETE,
    path: AGENT_PATH,
    input: idParams,
    output: agentDeleteAnswerSchema,
    refuses: STOP_REFUSALS,
  }),
  mutation({
    name: "agents.stop",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${AGENT_PATH}/stop`,
    input: idParams,
    output: agentAnswerSchema,
    refuses: AGENT_STOP_REFUSALS,
  }),
  mutation({
    name: "agents.clear",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${AGENT_PATH}/clear`,
    input: idParams,
    output: agentAnswerSchema,
    refuses: [
      HOSTED_API_ERROR.NOT_FOUND,
      HOSTED_API_ERROR.NOT_PERMITTED,
      HOSTED_API_ERROR.AGENT_NOT_READY,
      HOSTED_API_ERROR.INVALID_REQUEST,
    ],
  }),
  mutation({
    name: "agents.boot",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${AGENT_PATH}/boot`,
    input: idParams,
    output: agentAnswerSchema,
    refuses: [
      HOSTED_API_ERROR.NOT_FOUND,
      HOSTED_API_ERROR.NOT_PERMITTED,
      HOSTED_API_ERROR.INVALID_REQUEST,
    ],
  }),
  call({
    name: "agents.warm",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${AGENT_PATH}/warm`,
    input: EffectSchema.Struct({
      ...idParams.fields,
      chat: EffectSchema.optionalKey(agentChatHoldSchema.fields.chat),
      holder: EffectSchema.optionalKey(agentChatHoldSchema.fields.holder),
    }),
    output: agentWarmAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "agents.rewind",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${AGENT_PATH}/rewind`,
    input: exactBodyInput(idParams, agentRewindRequestSchema),
    output: agentAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: CHOICE_BODY_BYTES,
    refuses: [
      HOSTED_API_ERROR.NOT_FOUND,
      HOSTED_API_ERROR.NOT_PERMITTED,
      HOSTED_API_ERROR.CHECKOUT_SNAPSHOT_MISSING,
      HOSTED_API_ERROR.LOCAL_AGENT_REFUSED,
      HOSTED_API_ERROR.DEVICE_REMOVED,
    ],
  }),
  query({
    name: "agents.changes",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${AGENT_PATH}/changes`,
    input: EffectSchema.Struct({
      id: EffectSchema.String,
      number: EffectSchema.optionalKey(EffectSchema.String),
    }),
    output: agentChangesAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE],
  }),
  query({
    name: "agents.turnChanges",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${AGENT_PATH}/turn-changes`,
    input: EffectSchema.Struct({ id: EffectSchema.String, messageId: wireUuidSchema }),
    output: agentTurnChangesAnswerSchema,
    refuses: [
      HOSTED_API_ERROR.NOT_FOUND,
      HOSTED_API_ERROR.CHECKOUT_SNAPSHOT_MISSING,
      HOSTED_API_ERROR.LOCAL_AGENT_REFUSED,
      HOSTED_API_ERROR.DEVICE_REMOVED,
    ],
  }),
  query({
    name: "agents.reviewOptions",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${AGENT_PATH}/review-options`,
    input: idParams,
    output: agentReviewOptionsAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE],
  }),
  query({
    name: "agents.workspaceTools",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${AGENT_PATH}/workspace-tools`,
    input: idParams,
    output: workspaceToolsAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "agents.setDefaultMachine",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.PUT,
    path: `${AGENT_PATH}/default-machine`,
    input: exactBodyInput(idParams, defaultMachineRequestSchema),
    output: workspaceToolsAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: CHOICE_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
  }),
  mutation({
    name: "agents.sandboxResume",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${AGENT_PATH}/sandbox/resume`,
    input: idParams,
    output: sandboxResumedAnswerSchema,
    refuses: SANDBOX_REFUSALS,
  }),
  mutation({
    name: "agents.sandboxReset",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${AGENT_PATH}/sandbox/reset`,
    input: idParams,
    output: agentAnswerSchema,
    refuses: [
      HOSTED_API_ERROR.NOT_FOUND,
      HOSTED_API_ERROR.AGENT_NOT_READY,
      HOSTED_API_ERROR.INVALID_REQUEST,
    ],
  }),
  query({
    name: "agents.terminals",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: TERMINALS_PATH,
    input: idParams,
    output: terminalsAnswerSchema,
    refuses: SANDBOX_REFUSALS,
  }),
  mutation({
    name: "agents.openTerminal",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: TERMINALS_PATH,
    input: exactBodyInput(idParams, terminalCreateRequestSchema),
    output: terminalCreatedAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    successStatus: 201,
    bodyCapBytes: TERMINAL_BODY_BYTES,
    refuses: SHELL_REFUSALS,
  }),
  mutation({
    name: "agents.renameTerminal",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.PATCH,
    path: `${TERMINALS_PATH}/{terminal}`,
    input: exactBodyInput(terminalParams, terminalRenameRequestSchema),
    output: terminalsAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: TERMINAL_BODY_BYTES,
    refuses: SHELL_REFUSALS,
  }),
  mutation({
    name: "agents.runAction",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: RUN_ACTION_PATH,
    input: runActionParams,
    output: terminalCreatedAnswerSchema,
    refuses: SHELL_REFUSALS,
  }),
  mutation({
    name: "agents.stopRunAction",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${RUN_ACTION_PATH}/stop`,
    input: runActionParams,
    output: terminalsAnswerSchema,
    refuses: SHELL_REFUSALS,
  }),
  query({
    name: "agents.runActionOutput",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${RUN_ACTION_PATH}/output`,
    input: EffectSchema.Struct({
      ...runActionParams.fields,
      at: EffectSchema.optionalKey(offsetQuery),
    }),
    output: runActionOutputAnswerSchema,
    refuses: SHELL_REFUSALS,
  }),
  mutation({
    name: "agents.endTerminal",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.DELETE,
    path: `${TERMINALS_PATH}/{terminal}`,
    input: terminalParams,
    output: terminalsAnswerSchema,
    refuses: SHELL_REFUSALS,
  }),
] as const;
