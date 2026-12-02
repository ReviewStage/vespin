/**
 * agents.ts -- the Tasks tab's core asks of the host about a task's coding agents: the plain ones declared, and the procedures of the holds beside them.
 *
 * A kind that carries nothing takes `undefined` alone, so a window calls it
 * with no payload and one sent anything is refused.
 * Each output is its view schema flipped, so oRPC's output check encodes the
 * row's value into what crosses the port, as every act contract's does. What an
 * agent published is read here too: its pull request, its changes, its Pull
 * request tab's overview, an image that overview names, and a change made to
 * the pull request on GitHub. A box's pairing is read, approved, and denied
 * here too, by the code its link named, as Settings › Hosts asks. Only a
 * panel draws a task's agents, so every ask is the panel's alone, and a
 * refusal or a defect of the host's is drawn as the ask's unanswered
 * failure. Every hold and its Try
 * again is a live follow, declared once (`live-follow.ts`); the notes of
 * which agent is shown and seen stay procedures of their own.
 */

import {
  agentFollowerMachinesParamsSchema,
  agentFollowerParamsSchema,
  agentFollowersAnswerViewSchema,
  agentFollowersParamsSchema,
} from "@repo/features/agent-followers-view";
import {
  AGENT_CALL_FAILURE,
  agentAgentAnswerSchema,
  agentApprovalAnswerParamsSchema,
  agentApprovalAnswerViewSchema,
  agentArchiveParamsSchema,
  agentChatSendAnswerViewSchema,
  agentChatSendParamsSchema,
  agentChooseParamsSchema,
  agentDefaultAnswerViewSchema,
  agentDefaultMachineAnswerViewSchema,
  agentDefaultMachineParamsSchema,
  agentDefaultWriteParamsSchema,
  agentDeleteAnswerViewSchema,
  agentFaceParamsSchema,
  agentGitHubImageParamsSchema,
  agentGitHubImageViewSchema,
  agentListAnswerViewSchema,
  agentListParamsSchema,
  agentMarkReadParamsSchema,
  agentMessageParamsSchema,
  agentMessagesAnswerViewSchema,
  agentMessagesParamsSchema,
  agentPageAnswerViewSchema,
  agentPageParamsSchema,
  agentPartParamsSchema,
  agentPartViewSchema,
  agentPermissionModeParamsSchema,
  agentPinParamsSchema,
  agentPullRequestParamsSchema,
  agentQueueAnswerViewSchema,
  agentQueueParamsSchema,
  agentRemindThreadParamsSchema,
  agentRemindThreadViewSchema,
  agentRenameParamsSchema,
  agentRewindParamsSchema,
  agentRunActionAnswerViewSchema,
  agentRunActionParamsSchema,
  agentRunActionStopAnswerViewSchema,
  agentServersParamsSchema,
  agentStartParamsSchema,
  agentStopParamsSchema,
  agentTranscriptKeySchema,
  agentTranscriptOlderAnswerSchema,
  agentTranscriptOlderParamsSchema,
  agentTurnChangesAnswerViewSchema,
  agentTurnChangesParamsSchema,
  agentUnsendParamsSchema,
  agentWarmAnswerViewSchema,
  agentWarmParamsSchema,
  agentWorkspaceListParamsSchema,
  chaptersProviderAnswerViewSchema,
  chaptersProviderWriteParamsSchema,
  hostDoneAnswerViewSchema,
  hostIdParamsSchema,
  macAppIconAnswerViewSchema,
  machineAllowedAppsAnswerViewSchema,
  machineAskAnsweredViewSchema,
  machineAskAnswerParamsSchema,
  machineChangeParamsSchema,
  managerChatEditAnswerViewSchema,
  managerChatEditParamsSchema,
  managerChatOlderParamsSchema,
  managerChatReactAnswerViewSchema,
  managerChatReactParamsSchema,
  managerChatUnsendParamsSchema,
  replyButtonAnswerViewSchema,
  replyButtonParamsSchema,
  replyButtonPressAnswerViewSchema,
  replyButtonPressParamsSchema,
  thisMacHostSetAnswerViewSchema,
  thisMacHostSetParamsSchema,
} from "@repo/features/agent-view";
import {
  HOST_PAIRING_CALL_FAILURE,
  hostPairingApproveViewSchema,
  hostPairingDenyViewSchema,
  hostPairingParamsSchema,
  hostPairingViewSchema,
} from "@repo/features/host-pairing-view";
import { macAppIconRequestSchema } from "@repo/features/host-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { managerCreateRequestSchema } from "@repo/features/manager-wire";
import {
  agentPortShareAnswerViewSchema,
  agentPortShareParamsSchema,
  agentPortsAnswerViewSchema,
  agentPortsParamsSchema,
  agentPortUnshareAnswerViewSchema,
  agentSharedPortAnswerViewSchema,
} from "@repo/features/port-forward-acts";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { ACT } from "@repo/sync";
import { Schema as EffectSchema } from "effect";
import { actProcedure, exactInput } from "./base.js";
import { contractOf, declaredActs, hostAct } from "./declared-act.js";
import { AGENT_ACT_KIND } from "./kinds.js";
import { followsContractOf, HOLD, liveFollow, liveFollows } from "./live-follow.js";

/**
 * An identifier that has to match the one it names elsewhere, a task or a
 * workspace, so its ends are admitted as written rather than trimmed into a
 * value the host would not hold, and one that carries nothing is refused.
 */
const exactId = EffectSchema.String.check(
  EffectSchema.makeFilter((value) => value.trim().length > 0),
  EffectSchema.isMaxLength(512),
);

/** Which agent's tab the panel shows. */
const shownParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NullOr(exactId),
});

/** What the window draws for an agent's ask the host could not answer. */
const AGENT_UNANSWERED = { failure: AGENT_CALL_FAILURE.UNANSWERED } as const;

/** A pairing's read, approve, or deny that reached no answer, as each of them answers one. */
const PAIRING_UNANSWERED = { failure: HOST_PAIRING_CALL_FAILURE.UNANSWERED } as const;

/**
 * The agents' plain acts, each answered by its composer. Those whose answer
 * the window's notices note on its way (`act-port/agents-procedures.ts`)
 * are answered by hand on their handler.
 */
export const AGENT_ACTS = declaredActs({
  AGENTS_DEFAULT_WRITE: hostAct({
    input: agentDefaultWriteParamsSchema,
    output: agentDefaultAnswerViewSchema,
    refusal: "Could not change the default model on this system.",
    panelOnly: true,
    door: ACT.ROW_WRITE,
    unanswered: AGENT_UNANSWERED,
  }),
  AGENTS_SET_DEFAULT_MACHINE: hostAct({
    input: agentDefaultMachineParamsSchema,
    output: agentDefaultMachineAnswerViewSchema,
    refusal: "Could not change that agent's default machine on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
    unanswered: AGENT_UNANSWERED,
  }),
  AGENTS_CHAPTERS_PROVIDER_WRITE: hostAct({
    input: chaptersProviderWriteParamsSchema,
    output: chaptersProviderAnswerViewSchema,
    refusal: "Could not change which key chapters run on on this system.",
    panelOnly: true,
    door: ACT.ROW_WRITE,
    unanswered: AGENT_UNANSWERED,
  }),
  HOSTS_REMOVE: hostAct({
    input: hostIdParamsSchema,
    output: hostDoneAnswerViewSchema,
    refusal: "Could not remove the host on this system.",
    panelOnly: true,
    door: ACT.ROW_WRITE,
    unanswered: AGENT_UNANSWERED,
  }),
  MACHINES_CHANGE: hostAct({
    input: machineChangeParamsSchema,
    output: hostDoneAnswerViewSchema,
    refusal: "Could not change the machine on this system.",
    panelOnly: true,
    door: ACT.ROW_WRITE,
    unanswered: AGENT_UNANSWERED,
  }),
  MACHINE_ASK_ANSWER: hostAct({
    input: machineAskAnswerParamsSchema,
    output: machineAskAnsweredViewSchema,
    refusal: "Could not answer the machine's ask on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
    unanswered: AGENT_UNANSWERED,
  }),
  MACHINES_REMOVE: hostAct({
    input: hostIdParamsSchema,
    output: hostDoneAnswerViewSchema,
    refusal: "Could not remove the machine on this system.",
    panelOnly: true,
    door: ACT.ROW_WRITE,
    unanswered: AGENT_UNANSWERED,
  }),
  HOSTS_THIS_MAC_SET: hostAct({
    input: thisMacHostSetParamsSchema,
    output: thisMacHostSetAnswerViewSchema,
    refusal: "Could not change this Mac on this system.",
    panelOnly: true,
    door: ACT.LOCAL_WRITE,
    unanswered: AGENT_UNANSWERED,
  }),
  HOSTS_ALLOWED_APPS: hostAct({
    input: EffectSchema.Struct({}),
    output: machineAllowedAppsAnswerViewSchema,
    refusal: "Could not read the apps your machines allow on this system.",
    panelOnly: true,
    door: ACT.READ,
    unanswered: AGENT_UNANSWERED,
  }),
  HOSTS_APP_ICON: hostAct({
    input: macAppIconRequestSchema,
    output: macAppIconAnswerViewSchema,
    refusal: "Could not read the app's icon on this system.",
    panelOnly: true,
    door: ACT.READ,
    unanswered: AGENT_UNANSWERED,
  }),
  HOSTS_PAIRING_READ: hostAct({
    input: hostPairingParamsSchema,
    output: hostPairingViewSchema,
    refusal: "Could not read the code on this system.",
    panelOnly: true,
    door: ACT.READ,
    unanswered: PAIRING_UNANSWERED,
  }),
  HOSTS_PAIRING_APPROVE: hostAct({
    input: hostPairingParamsSchema,
    output: hostPairingApproveViewSchema,
    refusal: "Could not connect the host on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
    unanswered: PAIRING_UNANSWERED,
  }),
  HOSTS_PAIRING_DENY: hostAct({
    input: hostPairingParamsSchema,
    output: hostPairingDenyViewSchema,
    refusal: "Could not deny the host on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
    unanswered: PAIRING_UNANSWERED,
  }),
  AGENTS_LIST: hostAct({
    input: agentListParamsSchema,
    output: agentListAnswerViewSchema,
    refusal: "Could not read the task's agents on this system.",
    panelOnly: true,
    door: ACT.READ,
    unanswered: AGENT_UNANSWERED,
    byHand: true,
  }),
  AGENTS_WORKSPACE_LIST: hostAct({
    input: agentWorkspaceListParamsSchema,
    output: agentListAnswerViewSchema,
    refusal: "Could not read the workspace's agents on this system.",
    panelOnly: true,
    door: ACT.READ,
    unanswered: AGENT_UNANSWERED,
  }),
  AGENTS_START: hostAct({
    input: agentStartParamsSchema,
    output: agentAgentAnswerSchema,
    refusal: "Could not start an agent on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
    unanswered: AGENT_UNANSWERED,
    byHand: true,
  }),
  AGENTS_CREATE_MANAGER: hostAct({
    input: managerCreateRequestSchema,
    output: agentAgentAnswerSchema,
    refusal: "Could not make a Manager on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
    unanswered: AGENT_UNANSWERED,
  }),
  AGENTS_MESSAGES: hostAct({
    input: agentMessagesParamsSchema,
    output: agentMessagesAnswerViewSchema,
    refusal: "Could not read the agent's transcript on this system.",
    panelOnly: true,
    door: ACT.READ,
    unanswered: AGENT_UNANSWERED,
    byHand: true,
  }),
  AGENTS_PART: hostAct({
    input: agentPartParamsSchema,
    output: agentPartViewSchema,
    refusal: "Could not read the agent's output on this system.",
    panelOnly: true,
    door: ACT.READ,
    unanswered: AGENT_UNANSWERED,
  }),
  AGENTS_TRANSCRIPT_OLDER: hostAct({
    input: agentTranscriptOlderParamsSchema,
    output: agentTranscriptOlderAnswerSchema,
    refusal: "Could not read the agent's earlier messages on this system.",
    panelOnly: true,
    door: ACT.READ,
    unanswered: AGENT_UNANSWERED,
  }),
  AGENTS_MANAGER_CHAT_OLDER: hostAct({
    input: managerChatOlderParamsSchema,
    output: agentTranscriptOlderAnswerSchema,
    refusal: "Could not read the Manager's earlier messages on this system.",
    panelOnly: true,
    door: ACT.READ,
    unanswered: AGENT_UNANSWERED,
  }),
  AGENTS_MESSAGE: hostAct({
    input: agentMessageParamsSchema,
    output: agentAgentAnswerSchema,
    refusal: "Could not message the agent on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
    unanswered: AGENT_UNANSWERED,
    byHand: true,
  }),
  AGENTS_CHAT_SEND: hostAct({
    input: agentChatSendParamsSchema,
    output: agentChatSendAnswerViewSchema,
    refusal: "Could not message the Manager on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
    unanswered: AGENT_UNANSWERED,
  }),
  AGENTS_CHAT_REACT: hostAct({
    input: managerChatReactParamsSchema,
    output: managerChatReactAnswerViewSchema,
    refusal: "Could not react to the message on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
    unanswered: AGENT_UNANSWERED,
  }),
  AGENTS_CHAT_EDIT: hostAct({
    input: managerChatEditParamsSchema,
    output: managerChatEditAnswerViewSchema,
    refusal: "Could not edit the message on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
    unanswered: AGENT_UNANSWERED,
  }),
  AGENTS_CHOOSE: hostAct({
    input: agentChooseParamsSchema,
    output: agentAgentAnswerSchema,
    refusal: "Could not change the agent's model on this system.",
    panelOnly: true,
    door: ACT.ROW_WRITE,
    unanswered: AGENT_UNANSWERED,
    byHand: true,
  }),
  AGENTS_RENAME: hostAct({
    input: agentRenameParamsSchema,
    output: agentAgentAnswerSchema,
    refusal: "Could not rename the agent on this system.",
    panelOnly: true,
    door: ACT.ROW_WRITE,
    unanswered: AGENT_UNANSWERED,
    byHand: true,
  }),
  AGENTS_SERVERS: hostAct({
    input: agentServersParamsSchema,
    output: agentAgentAnswerSchema,
    refusal: "Could not switch the agent's MCP servers on this system.",
    panelOnly: true,
    door: ACT.ROW_WRITE,
    unanswered: AGENT_UNANSWERED,
    byHand: true,
  }),
  AGENTS_PERMISSION_MODE: hostAct({
    input: agentPermissionModeParamsSchema,
    output: agentAgentAnswerSchema,
    refusal: "Could not change the agent's permission mode on this system.",
    panelOnly: true,
    door: ACT.ROW_WRITE,
    unanswered: AGENT_UNANSWERED,
    byHand: true,
  }),
  AGENTS_FACE: hostAct({
    input: agentFaceParamsSchema,
    output: agentAgentAnswerSchema,
    refusal: "Could not change the Manager's face on this system.",
    panelOnly: true,
    door: ACT.ROW_WRITE,
    unanswered: AGENT_UNANSWERED,
    byHand: true,
  }),
  AGENTS_FOLLOWERS: hostAct({
    input: agentFollowersParamsSchema,
    output: agentFollowersAnswerViewSchema,
    refusal: "Could not read the Manager's followers on this system.",
    panelOnly: true,
    door: ACT.READ,
    unanswered: AGENT_UNANSWERED,
  }),
  AGENTS_FOLLOW: hostAct({
    input: agentFollowersParamsSchema,
    output: agentFollowersAnswerViewSchema,
    refusal: "Could not follow that Manager on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
    unanswered: AGENT_UNANSWERED,
  }),
  AGENTS_UNFOLLOW: hostAct({
    input: agentFollowersParamsSchema,
    output: agentFollowersAnswerViewSchema,
    refusal: "Could not unfollow that Manager on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
    unanswered: AGENT_UNANSWERED,
  }),
  AGENTS_SET_FOLLOWER_MACHINES: hostAct({
    input: agentFollowerMachinesParamsSchema,
    output: agentFollowersAnswerViewSchema,
    refusal: "Could not change whether that Manager may use your machines on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
    unanswered: AGENT_UNANSWERED,
  }),
  AGENTS_ADD_FOLLOWER: hostAct({
    input: agentFollowerParamsSchema,
    output: agentFollowersAnswerViewSchema,
    refusal: "Could not add that follower on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
    unanswered: AGENT_UNANSWERED,
  }),
  AGENTS_REMOVE_FOLLOWER: hostAct({
    input: agentFollowerParamsSchema,
    output: agentFollowersAnswerViewSchema,
    refusal: "Could not remove that follower on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
    unanswered: AGENT_UNANSWERED,
  }),
  AGENTS_ANSWER_APPROVAL: hostAct({
    input: agentApprovalAnswerParamsSchema,
    output: agentApprovalAnswerViewSchema,
    refusal: "Could not answer the agent on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
    unanswered: AGENT_UNANSWERED,
  }),
  AGENTS_QUEUE: hostAct({
    input: agentQueueParamsSchema,
    output: agentQueueAnswerViewSchema,
    refusal: "Could not change the agent's queue on this system.",
    panelOnly: true,
    door: ACT.ROW_WRITE,
    unanswered: AGENT_UNANSWERED,
  }),
  AGENTS_STOP: hostAct({
    input: agentStopParamsSchema,
    output: agentAgentAnswerSchema,
    refusal: "Could not stop the agent on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
    unanswered: AGENT_UNANSWERED,
    byHand: true,
  }),
  AGENTS_REWIND: hostAct({
    input: agentRewindParamsSchema,
    output: agentAgentAnswerSchema,
    refusal: "Could not rewind the agent on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
    unanswered: AGENT_UNANSWERED,
    byHand: true,
  }),
  AGENTS_CLEAR: hostAct({
    input: agentStopParamsSchema,
    output: agentAgentAnswerSchema,
    refusal: "Could not start a new session for the agent on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
    unanswered: AGENT_UNANSWERED,
    byHand: true,
  }),
  AGENTS_BOOT: hostAct({
    input: agentStopParamsSchema,
    output: agentAgentAnswerSchema,
    refusal: "Could not start the agent's machine again on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
    unanswered: AGENT_UNANSWERED,
  }),
  AGENTS_UNSEND: hostAct({
    input: agentUnsendParamsSchema,
    output: EffectSchema.Void,
    refusal: "Could not let the message go on this system.",
    panelOnly: true,
    door: ACT.LOCAL_WRITE,
    unanswered: undefined,
  }),
  AGENTS_CHAT_UNSEND: hostAct({
    input: managerChatUnsendParamsSchema,
    output: EffectSchema.Void,
    refusal: "Could not let the message go on this system.",
    panelOnly: true,
    door: ACT.LOCAL_WRITE,
    unanswered: undefined,
  }),
  AGENTS_WARM: hostAct({
    input: agentWarmParamsSchema,
    output: agentWarmAnswerViewSchema,
    refusal: "Could not keep the agent warm on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
    unanswered: AGENT_UNANSWERED,
  }),
  AGENTS_REPLY_BUTTON: hostAct({
    input: replyButtonParamsSchema,
    output: replyButtonAnswerViewSchema,
    refusal: "Could not read the suggestion on this system.",
    panelOnly: true,
    door: ACT.READ,
    unanswered: AGENT_UNANSWERED,
  }),
  AGENTS_REPLY_BUTTON_PRESS: hostAct({
    input: replyButtonPressParamsSchema,
    output: replyButtonPressAnswerViewSchema,
    refusal: "Could not send the suggestion on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
    unanswered: AGENT_UNANSWERED,
  }),
  // Note that an agent's ports and its shared link are asked of the service on every host, forwarding nothing, so a browser tab's plug can share one (`agent-forward.tsx`).
  AGENTS_PORTS: hostAct({
    input: agentPortsParamsSchema,
    output: agentPortsAnswerViewSchema,
    refusal: "Could not read the agent's ports on this system.",
    panelOnly: true,
    door: ACT.READ,
    unanswered: AGENT_UNANSWERED,
  }),
  AGENTS_PORT_SHARED: hostAct({
    input: agentPortsParamsSchema,
    output: agentSharedPortAnswerViewSchema,
    refusal: "Could not read the agent's shared link on this system.",
    panelOnly: true,
    door: ACT.READ,
    unanswered: AGENT_UNANSWERED,
  }),
  AGENTS_PORT_SHARE: hostAct({
    input: agentPortShareParamsSchema,
    output: agentPortShareAnswerViewSchema,
    refusal: "Could not share this port.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
    unanswered: AGENT_UNANSWERED,
  }),
  AGENTS_PORT_UNSHARE: hostAct({
    input: agentPortsParamsSchema,
    output: agentPortUnshareAnswerViewSchema,
    refusal: "Could not stop sharing this port.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
    unanswered: AGENT_UNANSWERED,
  }),
  AGENTS_RUN_ACTION: hostAct({
    input: agentRunActionParamsSchema,
    output: agentRunActionAnswerViewSchema,
    refusal: "Could not run that action on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
    unanswered: AGENT_UNANSWERED,
  }),
  AGENTS_RUN_ACTION_STOP: hostAct({
    input: agentRunActionParamsSchema,
    output: agentRunActionStopAnswerViewSchema,
    refusal: "Could not stop that action on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
    unanswered: AGENT_UNANSWERED,
  }),
  AGENTS_ARCHIVE: hostAct({
    input: agentArchiveParamsSchema,
    output: agentAgentAnswerSchema,
    refusal: "Could not archive the agent on this system.",
    panelOnly: true,
    door: ACT.ROW_WRITE,
    unanswered: AGENT_UNANSWERED,
    byHand: true,
  }),
  AGENTS_PIN: hostAct({
    input: agentPinParamsSchema,
    output: agentAgentAnswerSchema,
    refusal: "Could not pin the agent on this system.",
    panelOnly: true,
    door: ACT.ROW_WRITE,
    unanswered: AGENT_UNANSWERED,
    byHand: true,
  }),
  AGENTS_MARK_READ: hostAct({
    input: agentMarkReadParamsSchema,
    output: agentAgentAnswerSchema,
    refusal: "Could not mark the agent on this system.",
    panelOnly: true,
    door: ACT.ROW_WRITE,
    unanswered: AGENT_UNANSWERED,
  }),
  AGENTS_REMIND_THREAD: hostAct({
    input: agentRemindThreadParamsSchema,
    output: EffectSchema.toType(agentRemindThreadViewSchema),
    refusal: "Could not set the thread's reminder on this system.",
    panelOnly: true,
    door: ACT.ROW_WRITE,
    unanswered: AGENT_UNANSWERED,
  }),
  AGENTS_DELETE: hostAct({
    input: agentStopParamsSchema,
    output: agentDeleteAnswerViewSchema,
    refusal: "Could not delete the agent on this system.",
    panelOnly: true,
    door: ACT.ROW_WRITE,
    unanswered: AGENT_UNANSWERED,
  }),
  AGENTS_PAGE: hostAct({
    input: agentPageParamsSchema,
    output: agentPageAnswerViewSchema,
    refusal: "Could not read the agent on this system.",
    panelOnly: true,
    door: ACT.READ,
    unanswered: AGENT_UNANSWERED,
  }),
  AGENTS_TURN_CHANGES: hostAct({
    input: agentTurnChangesParamsSchema,
    output: agentTurnChangesAnswerViewSchema,
    refusal: "Could not read the turn's changes on this system.",
    panelOnly: true,
    door: ACT.READ,
    unanswered: AGENT_UNANSWERED,
  }),
  AGENTS_GITHUB_IMAGE: hostAct({
    input: agentGitHubImageParamsSchema,
    output: agentGitHubImageViewSchema,
    refusal: "Could not read the pull request's image on this system.",
    panelOnly: true,
    door: ACT.READ,
    unanswered: AGENT_UNANSWERED,
  }),
  // The account's preferences, which the host holds for the session, asked again at once, as Try again asks.
  AGENTS_PREFERENCES_RETRY: hostAct({
    input: EffectSchema.Undefined,
    output: EffectSchema.Void,
    refusal: "Could not read your preferences again on this system.",
    panelOnly: true,
    door: ACT.READ,
  }),
});

/** The agents' live reads the host follows for the windows: the account's hosts and machines, the run that started an agent, the models, the devices' beats, a transcript, a Manager's chat, a pull request's parts, and an agent's own tools. */
export const AGENT_FOLLOWS = liveFollows({
  HOSTS_FOLLOW: liveFollow({
    slice: LIVE_READ.HOSTS,
    hold: HOLD.ACCOUNT,
    refusal: "Could not follow your hosts on this system.",
    panelOnly: true,
    retry: { name: "HOSTS_RETRY", refusal: "Could not read your hosts again on this system." },
  }),
  MACHINES_FOLLOW: liveFollow({
    slice: LIVE_READ.MACHINES,
    hold: HOLD.ACCOUNT,
    refusal: "Could not follow your machines on this system.",
    panelOnly: true,
    retry: {
      name: "MACHINES_RETRY",
      refusal: "Could not read your machines again on this system.",
    },
  }),
  MACHINE_ASKS_FOLLOW: liveFollow({
    slice: LIVE_READ.MACHINE_ASKS,
    hold: HOLD.ACCOUNT,
    refusal: "Could not follow your machines' asks on this system.",
    panelOnly: true,
    retry: {
      name: "MACHINE_ASKS_RETRY",
      refusal: "Could not read your machines' asks again on this system.",
    },
  }),
  AGENTS_ORIGIN_FOLLOW: liveFollow({
    slice: LIVE_READ.AGENT_ORIGINS,
    hold: HOLD.WINDOW,
    key: agentPageParamsSchema,
    refusal: "Could not follow the run that started the agent on this system.",
    panelOnly: true,
    retry: {
      name: "AGENTS_ORIGIN_RETRY",
      refusal: "Could not read the run that started the agent again on this system.",
    },
  }),
  AGENTS_MODELS_FOLLOW: liveFollow({
    slice: LIVE_READ.MODELS,
    hold: HOLD.ACCOUNT,
    refusal: "Could not follow the models on this system.",
    panelOnly: true,
    retry: {
      name: "AGENTS_MODELS_RETRY",
      refusal: "Could not read the models again on this system.",
    },
  }),
  HOSTS_PRESENCE_FOLLOW: liveFollow({
    slice: LIVE_READ.DEVICE_PRESENCE,
    hold: HOLD.ACCOUNT,
    refusal: "Could not follow your devices' beats on this system.",
    panelOnly: true,
    retry: {
      name: "HOSTS_PRESENCE_REFRESH",
      refusal: "Could not read your devices' beats again on this system.",
    },
  }),
  AGENTS_TRANSCRIPT: liveFollow({
    slice: LIVE_READ.TRANSCRIPT,
    hold: HOLD.WINDOW,
    key: agentTranscriptKeySchema,
    refusal: "Could not follow the agent's transcript on this system.",
    panelOnly: true,
    retry: {
      name: "AGENTS_TRANSCRIPT_RETRY",
      refusal: "Could not read the agent's transcript again on this system.",
    },
  }),
  AGENTS_MANAGER_CHAT_FOLLOW: liveFollow({
    slice: LIVE_READ.MANAGER_CHAT,
    hold: HOLD.WINDOW,
    key: agentPageParamsSchema,
    refusal: "Could not follow the Manager's chat on this system.",
    panelOnly: true,
    retry: {
      name: "AGENTS_MANAGER_CHAT_RETRY",
      refusal: "Could not read the Manager's chat again on this system.",
    },
  }),
  AGENTS_MANAGER_THREADS_FOLLOW: liveFollow({
    slice: LIVE_READ.MANAGER_THREADS,
    hold: HOLD.ACCOUNT,
    refusal: "Could not follow your Manager threads on this system.",
    panelOnly: true,
    retry: {
      name: "AGENTS_MANAGER_THREADS_RETRY",
      refusal: "Could not read your Manager threads again on this system.",
    },
  }),
  AGENTS_PULL_REQUEST_FOLLOW: liveFollow({
    slice: LIVE_READ.PULL_REQUEST_PUBLISHED,
    hold: HOLD.WINDOW,
    key: agentPullRequestParamsSchema,
    refusal: "Could not follow the agent's pull request on this system.",
    panelOnly: true,
    retry: {
      name: "AGENTS_PULL_REQUEST_RETRY",
      refusal: "Could not read the agent's pull request again on this system.",
    },
  }),
  AGENTS_WORKSPACE_TOOLS_FOLLOW: liveFollow({
    slice: LIVE_READ.WORKSPACE_TOOLS,
    hold: HOLD.WINDOW,
    key: agentPullRequestParamsSchema,
    refusal: `Could not follow the agent's ${PRODUCT_NAME} tools on this system.`,
    panelOnly: true,
    retry: {
      name: "AGENTS_WORKSPACE_TOOLS_RETRY",
      refusal: `Could not read the agent's ${PRODUCT_NAME} tools again on this system.`,
    },
  }),
  AGENTS_SHOWN_FOLLOW: liveFollow({
    slice: LIVE_READ.SHOWN_AGENTS,
    hold: HOLD.WINDOW,
    key: agentPageParamsSchema,
    refusal: "Could not follow the agent on this system.",
    panelOnly: true,
    retry: {
      name: "AGENTS_SHOWN_RETRY",
      refusal: "Could not read the agent again on this system.",
    },
  }),
});

export const agentActsContract = {
  ...contractOf(AGENT_ACTS),
  ...followsContractOf(AGENT_FOLLOWS),
  [AGENT_ACT_KIND.AGENTS_SHOWN]: actProcedure("Could not note which agent is shown on this system.")
    .input(exactInput(shownParamsSchema))
    .output(EffectSchema.Void),
  [AGENT_ACT_KIND.AGENTS_SEEN]: actProcedure("Could not mark the agent as read on this system.")
    .input(exactInput(EffectSchema.Struct({ agentId: exactId })))
    .output(EffectSchema.Void),
};
