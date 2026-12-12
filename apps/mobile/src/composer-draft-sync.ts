import {
  type ComposerDraftSyncCallbacks,
  createComposerDraftSync,
} from "@repo/features/composer-draft-sync";
import type { ComposerDraftRow } from "@repo/features/composer-draft-wire";

type RemoteHandlers = Pick<
  ComposerDraftSyncCallbacks,
  "onApplyAgent" | "onClearAgent" | "onApplyInbox" | "onClearInbox"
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
  onApplyAgent: (agentId: string, thread: string | undefined, text: string) =>
    handlers.onApplyAgent(agentId, thread, text),
  onClearAgent: (agentId: string, thread: string | undefined) =>
    handlers.onClearAgent(agentId, thread),
  onApplyInbox: (itemId: string, row: ComposerDraftRow) => handlers.onApplyInbox(itemId, row),
  onClearInbox: (itemId: string) => handlers.onClearInbox(itemId),
});
