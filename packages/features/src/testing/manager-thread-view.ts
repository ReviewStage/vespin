import { MANAGER_CHAT_AUTHOR } from "../manager-chat-live.js";
import type { ManagerThreadView } from "../manager-threads-live.js";

export function managerThreadView(overrides: Partial<ManagerThreadView> = {}): ManagerThreadView {
  return {
    agentId: "manager",
    rootId: "root",
    rootSeq: 1,
    latestSeq: 1,
    replyCount: 0,
    managerTitle: "Release manager",
    managerFace: null,
    lastActivityAt: 20,
    doneThrough: null,
    unread: false,
    readThrough: null,
    markedUnread: false,
    remindAt: null,
    remindThrough: null,
    root: {
      id: "root",
      agentId: "manager",
      seq: 1,
      clientKey: "root",
      authorKind: MANAGER_CHAT_AUTHOR.AGENT,
      authorUserId: null,
      authorName: "Release manager",
      text: "Two asks.",
      attachments: [],
      threadRoot: null,
      broadcast: false,
      turnId: null,
      lineId: null,
      createdAt: 1,
      editedAt: null,
    },
    replies: [],
    askedEarlier: [],
    ...overrides,
  };
}
