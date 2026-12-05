import { MANAGER_VIEW, type ManagerView } from "@repo/features/manager-overview-model";
import { ConversationPlace } from "@repo/ui/conversation";
import { Store } from "@tanstack/react-store";

export const THREAD_PANE_OPENS_AT = 420;

export class ManagerPageHeld {
  readonly view = new Store<ManagerView>(MANAGER_VIEW.MESSAGES);
  readonly inboxThread = new Store<string | undefined>(undefined);
  readonly besideThread = new Store<string | undefined>(undefined);
  readonly threadWidth = new Store<number>(THREAD_PANE_OPENS_AT);
  readonly chat = new ConversationPlace();
  readonly #threads = new Map<string, ConversationPlace>();

  threadPlace(root: string): ConversationPlace {
    const place = this.#threads.get(root) ?? new ConversationPlace();
    this.#threads.set(root, place);

    return place;
  }
}

export class ManagerPagesHeld {
  readonly #held = new Map<string, ManagerPageHeld>();

  of(agentId: string): ManagerPageHeld {
    const held = this.#held.get(agentId) ?? new ManagerPageHeld();
    this.#held.set(agentId, held);

    return held;
  }
}
