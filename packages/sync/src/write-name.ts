export const QUEUED_WRITE_NAMES = [
  "tasks.start",
  "tasks.rename",
  "tasks.setStanding",
  "tasks.pin",
  "tasks.markRead",
  "tasks.writeSection",
  "tasks.editDescription",
  "tasks.restoreDescription",
  "agents.start",
  "agents.rename",
  "agents.pin",
  "agents.message",
  "agents.inboxStart",
  "agents.inboxStartRow",
  "agents.inboxAnswer",
  "agents.inboxClose",
  "agents.inboxReadState",
  "agents.inboxSnooze",
  "agents.inboxReadAll",
  "agents.inboxMessage",
  "messages.chatSend",
  "messages.inboxMessage",
  "messages.chatEdit",
  "messages.chatReact",
  "messages.chatPin",
] as const;

export type QueuedWriteName = (typeof QUEUED_WRITE_NAMES)[number];

export const UNLISTED_WRITE = "unlisted";

export function countedWriteName(name: string): QueuedWriteName | typeof UNLISTED_WRITE {
  return QUEUED_WRITE_NAMES.find((listed) => listed === name) ?? UNLISTED_WRITE;
}
