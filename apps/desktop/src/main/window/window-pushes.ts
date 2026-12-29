import type { EventPushName, PushEvent, PushPayload } from "@repo/host/contract";
import type { WebContents } from "electron";

interface HostTold {
  readonly push: (windowId: number, event: PushEvent) => void;
  readonly held: (windowId: number, held: boolean) => void;
}

class WindowPushes {
  readonly #held = new WeakSet<WebContents>();
  #host: HostTold | undefined;

  through(host: HostTold): void {
    this.#host = host;
  }

  push<Name extends EventPushName>(
    page: WebContents,
    push: Name,
    payload: PushPayload<Name>,
  ): void {
    // SAFETY: `push` and `payload` are paired by this method's own signature, which is the pairing PushEvent names.
    this.#host?.push(page.id, { push, payload } as PushEvent);
  }

  holdState(page: WebContents, held: boolean): void {
    if (held) this.#held.add(page);
    else this.#held.delete(page);
    this.#host?.held(page.id, held);
  }

  holds(page: WebContents): boolean {
    return this.#held.has(page);
  }
}

export const windowPushes = new WindowPushes();
