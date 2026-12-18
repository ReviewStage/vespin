import type { AgentAttachment } from "@repo/features/agent-wire";
import {
  type ComposerDraftSyncCallbacks,
  createComposerDraftSync,
} from "@repo/features/composer-draft-sync";
import type { ComposerDraftRow } from "@repo/features/composer-draft-wire";
import { keptPicks } from "./agents/composer-drafts.js";

type RemoteHandlers = Pick<
  ComposerDraftSyncCallbacks,
  "onApplyAgent" | "onClearAgent" | "onApplyInbox" | "onClearInbox" | "localFiles"
>;

let handlers: RemoteHandlers = {
  onApplyAgent: () => undefined,
  onClearAgent: () => undefined,
  onApplyInbox: () => undefined,
  onClearInbox: () => undefined,
};

export function setComposerDraftRemoteHandlers(next: RemoteHandlers): void {
  handlers = next;
}

export const composerDraftSync = createComposerDraftSync({
  onApplyAgent: (
    agentId: string,
    thread: string | undefined,
    text: string,
    files: readonly AgentAttachment[],
    row: ComposerDraftRow,
  ) => handlers.onApplyAgent(agentId, thread, text, files, row),
  onClearAgent: (agentId: string, thread: string | undefined) =>
    handlers.onClearAgent(agentId, thread),
  onApplyInbox: (itemId: string, row: ComposerDraftRow, files: readonly AgentAttachment[]) =>
    handlers.onApplyInbox(itemId, row, files),
  onClearInbox: (itemId: string) => handlers.onClearInbox(itemId),
  localFiles: (place: ComposerDraftRow["place"]) => handlers.localFiles?.(place) ?? [],
  threadPicks: keptPicks,
});
