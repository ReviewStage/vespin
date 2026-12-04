import {
  PRODUCT_REPLY_KIND,
  PRODUCT_SURFACE_EVENT,
  type ProductReplyKind,
  productDrawnMilliseconds,
} from "@repo/features/analytics";
import type { InboxMessage } from "@repo/features/inbox-wire";
import { useEffect } from "react";
import { AppState } from "react-native";
import { useHostCount } from "./host/host-provider.js";

interface Pressed {
  readonly at: number;
  readonly kind: ProductReplyKind;
}

const pressed = new Map<string, Pressed>();

export function replyPressed(key: string, pictures: boolean): void {
  pressed.set(key, {
    at: performance.now(),
    kind: pictures ? PRODUCT_REPLY_KIND.PICTURES : PRODUCT_REPLY_KIND.WORDS,
  });
}

export function replyLetGo(key: string): void {
  pressed.delete(key);
}

export function useReplyDrawnCount(thread: readonly InboxMessage[] | undefined): void {
  const count = useHostCount();

  useEffect(() => {
    if (pressed.size === 0 || thread === undefined) return;

    for (const { id, clientKey } of thread) {
      const key = pressed.has(id) ? id : clientKey;
      const reply = key === undefined ? undefined : pressed.get(key);

      if (key === undefined || reply === undefined) continue;
      pressed.delete(key);
      requestAnimationFrame(() => {
        if (AppState.currentState !== "active") return;
        count(PRODUCT_SURFACE_EVENT.REPLY_DRAWN, {
          drawn_ms: productDrawnMilliseconds(performance.now() - reply.at),
          reply_kind: reply.kind,
        });
      });
    }
  }, [count, thread]);
}
