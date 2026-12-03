/**
 * agents.ts -- a coding agent as the desktop lists, starts, reads, changes, and stops it, answers its asks, its changes and review options, and its shells (`agent-wire.ts`, `agent-approval-wire.ts`, `terminal-wire.ts`).
 *
 * Every path names the task or the agent it is about as `{id}`, and a shell
 * as `{terminal}`, which the handler reads as an id: one that is no UUID
 * names no row and is answered not found. A
 * procedure with a path and a JSON body reads them apart
 * (`inputStructure: "detailed"`), the body exactly. A Start answers 201
 * for the agent it made and 200 for the one a retry under the same key
 * already made, so it answers its status beside its body
 * (`outputStructure: "detailed"`). A Start from an agent is keyed by that
 * agent rather than a task (`POST /api/agents/{id}/agents`), the new agent
 * landing on that agent's task; its body is a Start's,
 * whose `from` names the path's agent. A delete (`DELETE /api/agents/{id}`)
 * takes the agent for good, as a task's delete takes a task. Outputs are the
 * wire schemas flipped (`packages/service/src/orpc/base.ts`).
 *
 * Every procedure declares its own refusals (`declaredProcedure`).
 */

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
  agentMoveRequestSchema,
  agentPageAnswerSchema,
  agentPinRequestSchema,
  agentReadRequestSchema,
  agentRenameRequestSchema,
  agentReviewOptionsAnswerSchema,
  agentRewindRequestSchema,
  agentServersRequestSchema,
  agentStartRequestSchema,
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
import {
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

/** A change names a model, an effort, and a window, a title, an archive, a pin, or a Manager's instructions at JSON's widest escape, at most, so a body past this is no change. */
const CHOICE_BODY_BYTES = 4_096 + 6 * AGENT_BOUNDS.MAX_INSTRUCTIONS_CHARS;

/** A reminder is one instant or none, and room for the keys around it, so a body past this sets none. */
const REMIND_BODY_BYTES = 1_024;

/** A shell's name and a few keys at JSON's widest escape, so a body past this names no shell. */
const TERMINAL_BODY_BYTES = 1_024;

/**
 * What every route in an agent's sandbox refuses (`sandbox-reach.ts`): an
 * agent not found, not the caller's to reach, or archived, and a sandbox
 * Vercel did not answer for or whose snapshot is gone.
 */
const SANDBOX_REFUSALS = [
  HOSTED_API_ERROR.NOT_FOUND,
  HOSTED_API_ERROR.NOT_PERMITTED,
  HOSTED_API_ERROR.AGENT_RETIRED,
  HOSTED_API_ERROR.SANDBOX_SNAPSHOT_GONE,
  HOSTED_API_ERROR.UPSTREAM_ERROR,
] as const;

/** A route in an agent's sandbox, refusing as every one does. */
const sandboxProcedure = declaredProcedure.errors(refuses(...SANDBOX_REFUSALS));

/** A route that acts on a shell, refusing too as a sandbox not yet opened or stopped. */
const shellProcedure = sandboxProcedure.errors(
  refuses(HOSTED_API_ERROR.AGENT_NOT_READY, HOSTED_API_ERROR.SANDBOX_STOPPED),
);

/**
 * What an agent stopped for good before an archive or a delete refuses
 * (`coder-host/stop.ts`'s `stoppedForGood`): an agent not found or not the
 * caller's to write, one still starting or running after the Stop, and
 * why a harness's cancel failed (`runtime-sessions.ts`'s
 * `failedCallRefusal`), its session ended, its host removed or away, or its
 * harness not reached from here.
 */
export const STOP_REFUSALS = [
  HOSTED_API_ERROR.NOT_FOUND,
  HOSTED_API_ERROR.NOT_PERMITTED,
  HOSTED_API_ERROR.AGENT_NOT_READY,
  HOSTED_API_ERROR.NATIVE_AGENT_NOT_HERE,
  HOSTED_API_ERROR.AGENT_RETIRED,
  HOSTED_API_ERROR.DEVICE_REMOVED,
  HOSTED_API_ERROR.LOCAL_AGENT_REFUSED,
] as const;

/**
 * What one agent stopped refuses (`coder-host/stop.ts`'s `stoppedAgent`): as
 * an agent stopped for good does, but that a Stop never waits on a turn
 * still starting, so never answers that the agent is not ready.
 */
const AGENT_STOP_REFUSALS = [
  HOSTED_API_ERROR.NOT_FOUND,
  HOSTED_API_ERROR.NOT_PERMITTED,
  HOSTED_API_ERROR.NATIVE_AGENT_NOT_HERE,
  HOSTED_API_ERROR.AGENT_RETIRED,
  HOSTED_API_ERROR.DEVICE_REMOVED,
  HOSTED_API_ERROR.LOCAL_AGENT_REFUSED,
] as const;

/**
 * What one change of an agent refuses: an archive's Stop, a key already
 * written under (`writeReceiptMiddleware`), and a permission mode that asks for an agent whose
 * harness never asks. A choice the catalog refuses is an invalid request.
 */
const CHANGE_REFUSALS = [
  ...STOP_REFUSALS,
  HOSTED_API_ERROR.ALREADY_WRITTEN,
  HOSTED_API_ERROR.PERMISSION_MODE_REFUSED,
] as const;

/**
 * What an answer to an ask refuses (`coder-host/approval-answer.ts`): an
 * agent or an ask not found or not the caller's to answer, an ask that no
 * longer waits, by how it stands, and a runner the service could not reach
 * just now, to be tried again.
 */
const APPROVAL_ANSWER_REFUSALS = [
  HOSTED_API_ERROR.NOT_FOUND,
  HOSTED_API_ERROR.NOT_PERMITTED,
  HOSTED_API_ERROR.APPROVAL_SETTLED,
  HOSTED_API_ERROR.UNAVAILABLE,
] as const;

/**
 * What a Start refuses, on a task or from an agent (`coder-host/start.ts`,
 * `takeover.ts`): a task or a source agent not found or not the caller's to
 * start from, no repository to check out, a branch gone, a repository out
 * of reach or unread off GitHub, and why the
 * agent's sessions would not take it (`runtime-sessions.ts`'s
 * `failedCallRefusal`): its device away or removed, a plan or a key that
 * cannot pay, its harness not reached, or the agent gone from its routing,
 * and a cloud agent refused for billing (`billing-gate.ts`), and a
 * permission mode its harness cannot honor short of full access.
 * A choice the catalog refuses is an invalid request.
 */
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
] as const;

/** One agent's path, its id the `{id}` segment. */
const AGENT_PATH = `${HOSTED_SERVICE_PATH.AGENTS}/{id}` as const;

/** One agent's shells. */
const TERMINALS_PATH = `${AGENT_PATH}/terminals` as const;

/** The statuses a Start answers: the agent it made, or the one a retry under the same key already made. */
export const AGENT_START_STATUS = { CREATED: 201, STARTED_BEFORE: 200 } as const;

/** One button in an agent's reply a path names, read as ids by the handler. */
const buttonParams = EffectSchema.Struct({
  id: EffectSchema.String,
  button: EffectSchema.String,
});

/** What a press refuses: a button not found, which a workspace with Reply buttons off answers too, and whatever the start or the send it runs refuses. */
const PRESS_REFUSALS = [...new Set([...START_REFUSALS, ...MESSAGE_REFUSALS])];

/** The task or the agent a path names, read as an id by the handler. */
const idParams = EffectSchema.Struct({ id: EffectSchema.String });

/** One thread of a Manager's chat a path names, by its root message's id. */
const threadParams = EffectSchema.Struct({
  id: EffectSchema.String,
  thread: EffectSchema.String,
});

/** One ask of an agent a path names, read as ids by the handler. */
const approvalParams = EffectSchema.Struct({
  id: EffectSchema.String,
  approval: EffectSchema.String,
});

/** An answer and the words of a denial at their widest escape, so a body past this is no answer. */
const APPROVAL_BODY_BYTES = 32_768;

/** One shell of an agent a path names. */
const terminalParams = EffectSchema.Struct({
  id: EffectSchema.String,
  terminal: EffectSchema.String,
});

/** One of an agent's repository's run actions a path names, read as ids by the handler. */
const runActionParams = EffectSchema.Struct({
  id: EffectSchema.String,
  action: EffectSchema.String,
});

/** One agent's run of one of its repository's run actions. */
const RUN_ACTION_PATH = `${AGENT_PATH}/run-actions/{action}` as const;

/** How many of a workspace's agents a page passes over, as its query carries it: a whole number from zero. */
const offsetQuery = EffectSchema.NumberFromString.pipe(
  EffectSchema.decodeTo(EffectSchema.Int.check(EffectSchema.isGreaterThanOrEqualTo(0))),
);

/** What a list's `archived` query may say, `include`, or anything else for none. */
const archivedQuery = EffectSchema.optionalKey(EffectSchema.String);

/**
 * One change of an agent (PATCH): its title, its archive, its pin, the
 * reader's read mark, its MCP servers, its permission mode, a Manager's
 * face or instructions, or its model and effort, tried in that order.
 */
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

/** A Start's answer: its status, and the agent. */
const startAnswerSchema = EffectSchema.Struct({
  status: EffectSchema.Literals(Object.values(AGENT_START_STATUS)),
  body: agentAnswerSchema,
});

export const agentsContract = {
  /** A page of a workspace's agents, newest started first, narrowed as the query asks, from its `offset`. */
  listOfWorkspace: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.AGENTS }))
    .input(
      EffectSchema.Struct({
        [AGENT_WORKSPACE_QUERY.WORKSPACE_ID]: EffectSchema.optionalKey(EffectSchema.String),
        [AGENT_WORKSPACE_QUERY.REPOSITORY]: EffectSchema.optionalKey(EffectSchema.String),
        [AGENT_WORKSPACE_QUERY.WORDS]: EffectSchema.optionalKey(EffectSchema.String),
        [AGENT_WORKSPACE_QUERY.ARCHIVED]: archivedQuery,
        [AGENT_WORKSPACE_QUERY.OFFSET]: EffectSchema.optionalKey(offsetQuery),
      }),
    )
    .output(EffectSchema.flip(agentWorkspaceListAnswerSchema)),
  /** One task's agents with their status. */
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
  /** An agent started on the task, or the one a retry under the same key already started. */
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
  /** A Manager made in the workspace the body names, or the one a retry under the same key already made. */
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
  /** An agent started from the one the path names, continuing it or forking it, in that agent's own place, its task. */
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
  /** One button in the agent's reply as the window draws it, where its workspace has Reply buttons on. */
  readButton: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.GET, path: `${AGENT_PATH}/buttons/{button}` }))
    .input(buttonParams)
    .output(EffectSchema.flip(replyButtonViewSchema)),
  /** One suggestion in the agent's reply sent from its draft, as the member asking: run once, and answered as it then stands, the first send's answer to every send after it. */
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
  /** One agent as its own page. */
  read: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.GET, path: AGENT_PATH }))
    .input(idParams)
    .output(EffectSchema.flip(agentPageAnswerSchema)),
  /** One change of an agent, answering it as it then stands. */
  change: declaredProcedure
    .errors(refuses(...CHANGE_REFUSALS))
    .meta(bodyCap(CHOICE_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.PATCH, path: AGENT_PATH, inputStructure: "detailed" }))
    .input(exactBodyInput(idParams, agentChangeRequestSchema))
    .output(EffectSchema.flip(agentAnswerSchema)),
  /**
   * The asking member's own reminder on one thread of a Manager's chat set
   * for an instant, or cleared where none is named, as an Inbox item's is
   * (`inbox.remindItem`): whether the thread is read is left alone, and a
   * change to the thread after it was set ends it. Refused as not found
   * where the member reaches no such thread.
   */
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
  /** One ask of an agent answered, and the answer written to its runner. */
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
  /** One agent deleted for good, stopped first where it still works. */
  delete: declaredProcedure
    .errors(refuses(...STOP_REFUSALS))
    .meta(openapi({ method: HTTP_METHOD.DELETE, path: AGENT_PATH }))
    .input(idParams)
    .output(EffectSchema.flip(agentDeleteAnswerSchema)),
  /** One agent stopped. */
  stop: declaredProcedure
    .errors(refuses(...AGENT_STOP_REFUSALS))
    .meta(openapi({ method: HTTP_METHOD.POST, path: `${AGENT_PATH}/stop` }))
    .input(idParams)
    .output(EffectSchema.flip(agentAnswerSchema)),
  /**
   * One agent's harness started on a fresh session in the same agent
   * (`coder-host/clear.ts`), its transcript kept; refused while the agent
   * works, and for one on no harness.
   */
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
  /**
   * Refused for every agent as not permitted: Move agents was removed, and
   * the procedure stands only for released builds that still offer it, which
   * say they could not move the agent. It goes once `HOSTED_API_FLOOR`
   * passes every such build.
   */
  move: declaredProcedure
    .errors(
      refuses(
        HOSTED_API_ERROR.NOT_FOUND,
        HOSTED_API_ERROR.NOT_PERMITTED,
        HOSTED_API_ERROR.AGENT_NOT_READY,
        HOSTED_API_ERROR.INVALID_REQUEST,
        HOSTED_API_ERROR.LOCAL_AGENT_REFUSED,
        HOSTED_API_ERROR.DEVICE_REMOVED,
      ),
    )
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: `${AGENT_PATH}/move`,
        inputStructure: "detailed",
      }),
    )
    .input(exactBodyInput(idParams, agentMoveRequestSchema))
    .output(EffectSchema.flip(agentAnswerSchema)),
  /** One agent's failed first launch booted again (`coder-host/boot.ts`), its queued messages going once its machine is up. */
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
  /** One agent on screen, kept warm for the next message while it stays there (`agentWarmAnswerSchema`). */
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
  /** One agent taken back to just before one of the developer's lines, stopped first where it still works, its files put back too where asked and a snapshot of them stands. */
  rewind: declaredProcedure
    .errors(
      refuses(
        HOSTED_API_ERROR.NOT_FOUND,
        HOSTED_API_ERROR.NOT_PERMITTED,
        HOSTED_API_ERROR.CHECKOUT_SNAPSHOT_MISSING,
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
  /** One agent's changes, or those of the pull request of its repository the query numbers. */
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
  /**
   * The files one of the agent's turns changed, the turn one of the
   * developer's lines opened, between the checkout its runner recorded
   * before it and the next one recorded, or the checkout as it stands; read
   * on the agent's machine, so refused as a line to an away or removed Mac
   * is, and where no snapshot of the turn stands any more.
   */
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
  /** What the reviewer and label pickers of one agent's Pull request tab offer. */
  reviewOptions: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE))
    .meta(openapi({ method: HTTP_METHOD.GET, path: `${AGENT_PATH}/review-options` }))
    .input(idParams)
    .output(EffectSchema.flip(agentReviewOptionsAnswerSchema)),
  /** Whose Mac one agent's `run_on_mac` runs on, and whether it would run there now, as its composer reads it. */
  workspaceTools: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.GET, path: `${AGENT_PATH}/workspace-tools` }))
    .input(idParams)
    .output(EffectSchema.flip(workspaceToolsAnswerSchema)),
  /** One agent's default machine set, where its terminal commands and computer use go when a call names none, answering its tools as they then stand; refused for a machine its task's agents may not use. */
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
  /** One agent's stopped sandbox resumed, on the developer's click. */
  sandboxResume: sandboxProcedure
    .meta(openapi({ method: HTTP_METHOD.POST, path: `${AGENT_PATH}/sandbox/resume` }))
    .input(idParams)
    .output(EffectSchema.flip(sandboxResumedAnswerSchema)),
  /** One agent's shells and where its sandbox stands. */
  terminals: sandboxProcedure
    .meta(openapi({ method: HTTP_METHOD.GET, path: TERMINALS_PATH }))
    .input(idParams)
    .output(EffectSchema.flip(terminalsAnswerSchema)),
  /** A shell started in one agent's sandbox. */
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
  /** One shell named anew, answering the shells as they stand after. */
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
  /**
   * One of the agent's repository's run actions run in its running
   * sandbox, answering its shell: the one
   * already running it, or one it was typed into or started in now. A
   * stopped sandbox is refused, never woken.
   */
  runAction: shellProcedure
    .meta(openapi({ method: HTTP_METHOD.POST, path: RUN_ACTION_PATH }))
    .input(runActionParams)
    .output(EffectSchema.flip(terminalCreatedAnswerSchema)),
  /** What one run action's shell runs interrupted, the shell left standing, answering the shells as they stand after. */
  stopRunAction: shellProcedure
    .meta(openapi({ method: HTTP_METHOD.POST, path: `${RUN_ACTION_PATH}/stop` }))
    .input(runActionParams)
    .output(EffectSchema.flip(terminalsAnswerSchema)),
  /** One shell ended, answering the shells as they stand after. */
  endTerminal: shellProcedure
    .meta(openapi({ method: HTTP_METHOD.DELETE, path: `${TERMINALS_PATH}/{terminal}` }))
    .input(terminalParams)
    .output(EffectSchema.flip(terminalsAnswerSchema)),
};
