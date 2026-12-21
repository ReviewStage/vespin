import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { managerChatView } from "@repo/features/manager-chat-view";
import {
  MANAGER_FACE_CHARACTER,
  MANAGER_FACE_COLOR,
  type ManagerFace,
} from "@repo/features/manager-face";
import { managerChatItems, NO_TOGGLES, type TranscriptItem } from "./transcript-model.js";

const WARM_AT = 1_000_000;

const WARM_MANAGER = "Manager";

const WARM_READER = { userId: "warm-reader", name: "Reader" } as const;

export const WARM_FACE: ManagerFace = {
  character: MANAGER_FACE_CHARACTER.GHOST,
  color: MANAGER_FACE_COLOR.BLUE,
};

export const WARM_ASK_ROW = "warm-manager-ask";

const MANAGER_WORDS = [
  "**Release check:** the build is green.",
  [
    "- **Where it stands:** [@Release check](https://vespin.dev/warm/agent/00000000-0000-4000-8000-000000000001) has the next step.",
    "- **What changed:** `pnpm check` passed, so the rebuild keeps its place.",
  ].join("\n"),
  "> Next check in about an hour.",
].join("\n\n");

const base = {
  attachments: [],
  threadRoot: null,
  broadcast: false,
  editedAt: null,
} as const;

const NEWEST_FIRST: readonly ManagerChatLiveMessage[] = [
  {
    ...base,
    id: WARM_ASK_ROW,
    clientKey: WARM_ASK_ROW,
    seq: 3,
    authorKind: MANAGER_CHAT_AUTHOR.AGENT,
    authorUserId: null,
    authorName: WARM_MANAGER,
    text: "Merge it now?",
    turnId: "warm-turn-2",
    lineId: null,
    createdAt: WARM_AT + 3_000,
  },
  {
    ...base,
    id: "warm-manager-said",
    clientKey: "warm-manager-said",
    seq: 2,
    authorKind: MANAGER_CHAT_AUTHOR.AGENT,
    authorUserId: null,
    authorName: WARM_MANAGER,
    text: MANAGER_WORDS,
    turnId: "warm-turn-1",
    lineId: null,
    createdAt: WARM_AT + 2_000,
  },
  {
    ...base,
    id: "warm-reader-said",
    clientKey: "warm-reader-said",
    seq: 1,
    authorKind: MANAGER_CHAT_AUTHOR.PERSON,
    authorUserId: WARM_READER.userId,
    authorName: WARM_READER.name,
    text: "How is the release?",
    attachments: [{ id: "warm-file", mediaType: "application/pdf", name: "notes.pdf" }],
    turnId: null,
    lineId: "warm-line",
    createdAt: WARM_AT,
  },
];

export function warmupItems(): readonly TranscriptItem[] {
  const view = managerChatView(NEWEST_FIRST, [], { running: undefined });

  return managerChatItems(view, [], {
    writing: false,
    readerId: WARM_READER.userId,
    readerName: WARM_READER.name,
    managerName: WARM_MANAGER,
    toggles: NO_TOGGLES,
    now: WARM_AT + 4_000,
    pullRequests: [],
  });
}
