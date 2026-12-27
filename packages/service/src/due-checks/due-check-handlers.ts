import { DUE_CHECK_KIND } from "@repo/database/models/due-checks";
import { chiefOfStaffRoundDueCheck } from "../agents/chief-of-staff-rounds.js";
import { agentWakeupDueCheck } from "../agents/coder-host/agent-wakeups.js";
import { bootAskedAgain, bootFailureReported } from "../agents/coder-host/boot.js";
import { agentBootChecks, turnDeadlineChecks } from "../agents/coder-host/reconcile.js";
import {
  SANDBOX_DELETE_CHECK,
  SANDBOX_IDLE_CHECK,
  SANDBOX_SAVE_CHECK,
  SANDBOX_SNAPSHOT_CHECK,
} from "../agents/coder-host/sandbox-put-away.js";
import { WAITED_TURN_DUE_CHECK } from "../agents/coder-host/waited-turn-due-check.js";
import { WORKFLOW_START_DUE_CHECK } from "../agents/durable-agent/due-check-outbox.js";
import { HOST_VM_IDLE_CHECK } from "../agents/machine/host-sandbox.js";
import { unqueuedPullRequestDueCheck } from "../github/unqueued-pull-requests.js";
import { inboxCloseNoticeDueCheck } from "../inbox/close-notices.js";
import { heldPushDueCheck, laterReminderDueCheck } from "../push/inbox-pushes.js";
import { liveActivityDueCheck } from "../push/live-activities.js";
import { attachmentBlobPurgeDueCheck } from "../storage/attachment-blob-purge.js";
import { quietTaskDueCheck } from "../tasks/quiet-task-nudges.js";
import { COMMANDS_AWAY_CHECK, HOST_AWAY_CHECK } from "./device-away-checks.js";
import type { DueCheckHandlers } from "./due-check-handler.js";

export const DUE_CHECK_HANDLERS: DueCheckHandlers = {
  [DUE_CHECK_KIND.TURN_DEADLINE]: turnDeadlineChecks,
  [DUE_CHECK_KIND.AGENT_BOOT]: agentBootChecks(
    (agent, boot) => bootFailureReported(agent, boot),
    (agent, attempt) => bootAskedAgain(agent, attempt),
  ),
  [DUE_CHECK_KIND.AGENT_WAKEUP]: agentWakeupDueCheck,
  [DUE_CHECK_KIND.WAITED_TURN]: WAITED_TURN_DUE_CHECK,
  [DUE_CHECK_KIND.HOST_AWAY]: HOST_AWAY_CHECK,
  [DUE_CHECK_KIND.COMMANDS_AWAY]: COMMANDS_AWAY_CHECK,
  [DUE_CHECK_KIND.LIVE_ACTIVITY]: liveActivityDueCheck,
  [DUE_CHECK_KIND.HELD_PUSH]: heldPushDueCheck,
  [DUE_CHECK_KIND.ATTACHMENT_BLOB_PURGE]: attachmentBlobPurgeDueCheck,
  [DUE_CHECK_KIND.LATER_REMINDER]: laterReminderDueCheck,
  [DUE_CHECK_KIND.INBOX_CLOSE_NOTICE]: inboxCloseNoticeDueCheck,
  [DUE_CHECK_KIND.QUIET_TASK]: quietTaskDueCheck,
  [DUE_CHECK_KIND.HOST_VM_IDLE]: HOST_VM_IDLE_CHECK,
  [DUE_CHECK_KIND.UNQUEUED_PULL_REQUEST]: unqueuedPullRequestDueCheck,
  [DUE_CHECK_KIND.CHIEF_OF_STAFF_ROUND]: chiefOfStaffRoundDueCheck,
  [DUE_CHECK_KIND.SANDBOX_IDLE]: SANDBOX_IDLE_CHECK,
  [DUE_CHECK_KIND.SANDBOX_SNAPSHOT]: SANDBOX_SNAPSHOT_CHECK,
  [DUE_CHECK_KIND.SANDBOX_SAVE]: SANDBOX_SAVE_CHECK,
  [DUE_CHECK_KIND.SANDBOX_DELETE]: SANDBOX_DELETE_CHECK,
  [DUE_CHECK_KIND.WORKFLOW_START]: WORKFLOW_START_DUE_CHECK,
};
