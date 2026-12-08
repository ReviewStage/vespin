import {
  AGENT_CALL_FAILURE,
  agentInboxAnsweredViewSchema,
  agentInboxAnswerParamsSchema,
  agentInboxAttachmentParamsSchema,
  agentInboxAttachmentViewSchema,
  agentInboxCloseParamsSchema,
  agentInboxItemHomeParamsSchema,
  agentInboxItemHomeViewSchema,
  agentInboxMessagedViewSchema,
  agentInboxMessageParamsSchema,
  agentInboxOlderPageAnswerSchema,
  agentInboxOlderPageParamsSchema,
  agentInboxReadAllParamsSchema,
  agentInboxReadAllViewSchema,
  agentInboxReadStateParamsSchema,
  agentInboxReadStateViewSchema,
  agentInboxRemindParamsSchema,
  agentInboxScopeSchema,
  agentInboxStartParamsSchema,
  agentInboxTakeBackParamsSchema,
  agentInboxTakenBackViewSchema,
  agentInboxThreadOlderAnswerSchema,
  agentInboxThreadOlderKeySchema,
  agentInboxThreadOlderParamsSchema,
  agentInboxThreadOlderSlidParamsSchema,
  agentPictureParamsSchema,
} from "@repo/features/agent-view";
import {
  agentInboxKeptWordsAnswerSchema,
  agentInboxKeptWordsParamsSchema,
  agentInboxSearchAnswerSchema,
  agentInboxSearchParamsSchema,
} from "@repo/features/inbox-service-search";
import { LIVE_READ } from "@repo/features/live-wire";
import { ACT } from "@repo/sync";
import { Schema as EffectSchema } from "effect";
import { contractOf, declaredActs, hostAct } from "./declared-act.js";
import { followsContractOf, HOLD, liveFollow, liveFollows } from "./live-follow.js";

const UNANSWERED = { failure: AGENT_CALL_FAILURE.UNANSWERED } as const;

export const AGENT_INBOX_ACTS = declaredActs({
  AGENTS_INBOX_ANSWER: hostAct({
    input: agentInboxAnswerParamsSchema,
    output: EffectSchema.toType(agentInboxAnsweredViewSchema),
    refusal: "Could not acknowledge the inbox item on this system.",
    panelOnly: true,
    door: ACT.ROW_WRITE,
    unanswered: UNANSWERED,
  }),
  AGENTS_INBOX_CLOSE: hostAct({
    input: agentInboxCloseParamsSchema,
    output: EffectSchema.toType(agentInboxAnsweredViewSchema),
    refusal: "Could not close the inbox item on this system.",
    panelOnly: true,
    door: ACT.ROW_WRITE,
    unanswered: UNANSWERED,
  }),
  AGENTS_INBOX_TAKE_BACK: hostAct({
    input: agentInboxTakeBackParamsSchema,
    output: EffectSchema.toType(agentInboxTakenBackViewSchema),
    refusal: "Could not undo on this system.",
    panelOnly: true,
    door: ACT.ROW_WRITE,
    unanswered: UNANSWERED,
  }),
  AGENTS_INBOX_MESSAGE: hostAct({
    input: agentInboxMessageParamsSchema,
    output: EffectSchema.toType(agentInboxMessagedViewSchema),
    refusal: "Could not send the message on this system.",
    panelOnly: true,
    door: ACT.ROW_WRITE,
    unanswered: UNANSWERED,
  }),
  AGENTS_INBOX_START: hostAct({
    input: agentInboxStartParamsSchema,
    output: EffectSchema.toType(agentInboxMessagedViewSchema),
    refusal: "Could not start the thread on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
    unanswered: UNANSWERED,
  }),
  AGENTS_INBOX_READ_STATE: hostAct({
    input: agentInboxReadStateParamsSchema,
    output: EffectSchema.toType(agentInboxReadStateViewSchema),
    refusal: "Could not mark the inbox item on this system.",
    panelOnly: true,
    door: ACT.ROW_WRITE,
    unanswered: UNANSWERED,
  }),
  AGENTS_INBOX_REMIND: hostAct({
    input: agentInboxRemindParamsSchema,
    output: EffectSchema.toType(agentInboxReadStateViewSchema),
    refusal: "Could not set the inbox item's reminder on this system.",
    panelOnly: true,
    door: ACT.ROW_WRITE,
    unanswered: UNANSWERED,
  }),
  AGENTS_INBOX_ITEM_HOME: hostAct({
    input: agentInboxItemHomeParamsSchema,
    output: EffectSchema.toType(agentInboxItemHomeViewSchema),
    refusal: "Could not find the inbox item on this system.",
    panelOnly: true,
    door: ACT.READ,
    unanswered: UNANSWERED,
  }),
  AGENTS_INBOX_OLDER_PAGE: hostAct({
    input: agentInboxOlderPageParamsSchema,
    output: agentInboxOlderPageAnswerSchema,
    refusal: "Could not read the older inbox items on this system.",
    panelOnly: true,
    door: ACT.READ,
    unanswered: UNANSWERED,
  }),
  AGENTS_INBOX_THREAD_OLDER: hostAct({
    input: agentInboxThreadOlderParamsSchema,
    output: EffectSchema.toType(agentInboxThreadOlderAnswerSchema),
    refusal: "Could not read the thread's earlier messages on this system.",
    panelOnly: true,
    door: ACT.READ,
    unanswered: UNANSWERED,
  }),
  AGENTS_INBOX_THREAD_OLDER_SLID: hostAct({
    input: agentInboxThreadOlderSlidParamsSchema,
    output: EffectSchema.Void,
    refusal: "Could not keep the thread's earlier messages on this system.",
    panelOnly: true,
    door: ACT.LOCAL_WRITE,
  }),
  AGENTS_INBOX_SEARCH: hostAct({
    input: agentInboxSearchParamsSchema,
    output: agentInboxSearchAnswerSchema,
    refusal: "Could not search your inbox on this system.",
    panelOnly: true,
    door: ACT.READ,
    unanswered: UNANSWERED,
  }),
  AGENTS_INBOX_KEPT_WORDS: hostAct({
    input: agentInboxKeptWordsParamsSchema,
    output: agentInboxKeptWordsAnswerSchema,
    refusal: "Could not search the inbox kept on this system.",
    panelOnly: true,
    door: ACT.READ,
    unanswered: UNANSWERED,
  }),
  AGENTS_INBOX_READ_ALL: hostAct({
    input: agentInboxReadAllParamsSchema,
    output: EffectSchema.toType(agentInboxReadAllViewSchema),
    refusal: "Could not mark the inbox read on this system.",
    panelOnly: true,
    door: ACT.ROW_WRITE,
    unanswered: UNANSWERED,
  }),
  AGENTS_INBOX_ATTACHMENT: hostAct({
    input: agentInboxAttachmentParamsSchema,
    output: EffectSchema.toType(agentInboxAttachmentViewSchema),
    refusal: "Could not read the inbox item's image on this system.",
    panelOnly: true,
    door: ACT.READ,
    unanswered: UNANSWERED,
  }),
  AGENTS_PICTURE: hostAct({
    input: agentPictureParamsSchema,
    output: EffectSchema.toType(agentInboxAttachmentViewSchema),
    refusal: "Could not read the agent's picture on this system.",
    panelOnly: true,
    door: ACT.READ,
    unanswered: UNANSWERED,
  }),
  AGENTS_INBOX_ITEMS_RETRY: hostAct({
    input: EffectSchema.Undefined,
    output: EffectSchema.Void,
    refusal: "Could not read the inbox again on this system.",
    panelOnly: true,
    door: ACT.READ,
  }),
});

export const AGENT_INBOX_FOLLOWS = liveFollows({
  AGENTS_INBOX_FOLLOW: liveFollow({
    slice: LIVE_READ.HOLDER_INBOX,
    hold: HOLD.WINDOW,
    key: agentInboxScopeSchema,
    refusal: "Could not follow the inbox on this system.",
    panelOnly: true,
    retry: {
      name: "AGENTS_INBOX_RETRY",
      refusal: "Could not read the inbox again on this system.",
    },
  }),
  AGENTS_INBOX_THREAD_OLDER_FOLLOW: liveFollow({
    slice: LIVE_READ.INBOX_THREAD_OLDER,
    hold: HOLD.WINDOW,
    key: agentInboxThreadOlderKeySchema,
    refusal: "Could not hold the thread's earlier messages on this system.",
    panelOnly: true,
  }),
});

export const agentInboxActsContract = {
  ...contractOf(AGENT_INBOX_ACTS),
  ...followsContractOf(AGENT_INBOX_FOLLOWS),
};
