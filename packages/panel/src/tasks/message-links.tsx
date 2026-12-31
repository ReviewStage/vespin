import { LINK_DESTINATION, type LinkDestination } from "@repo/features/link-grammar";
import { useKeptShown, whileKeptShown } from "@repo/ui";
import { land } from "@repo/ui/landed";
import { createContext, useContext, useEffect, useReducer, useRef } from "react";
import { centerWithin, scrollerOf } from "../scroll-within.js";

export interface MessageReveal {
  readonly agentId?: string | undefined;
  readonly itemId?: string | undefined;
  readonly messageId: string;
  readonly ask: number;
  readonly thread?: boolean | undefined;
}

export interface ItemMessagePlace {
  readonly itemId: string;
  readonly messageId: string;
}

const MESSAGE_ID_ATTRIBUTE = "data-message-id";

export const MESSAGE_GONE = "That message is no longer in the agent's transcript.";

export const CHAT_MESSAGE_GONE = "That message is no longer in the chat.";

export const THREAD_MESSAGE_GONE = "That message is no longer in the thread.";

const MessagePlaceContext = createContext<
  ((messageId: string) => LinkDestination | undefined) | undefined
>(undefined);

export const MessagePlaceProvider = MessagePlaceContext.Provider;

export function useMessagePlace(messageId: string): LinkDestination | undefined {
  return useContext(MessagePlaceContext)?.(messageId);
}

export function agentMessagePlace(
  agentId: string,
  read: readonly { readonly id: string }[],
): (messageId: string) => LinkDestination | undefined {
  const ids = new Set(read.map((message) => message.id));

  return (messageId) =>
    ids.has(messageId) ? { kind: LINK_DESTINATION.MESSAGE, agentId, messageId } : undefined;
}

const MessageRevealContext = createContext<
  | { readonly reveal: MessageReveal | undefined; readonly onRevealed: (ask: number) => void }
  | undefined
>(undefined);

export const MessageRevealProvider = MessageRevealContext.Provider;

export function useMessageAsked(agentId: string): MessageReveal | undefined {
  const reveal = useContext(MessageRevealContext)?.reveal;

  return reveal?.agentId === agentId ? reveal : undefined;
}

interface TranscriptLine {
  readonly id: string;
  readonly clientId?: string | undefined;
}

export function transcriptLineOf<Line extends TranscriptLine>(
  transcript: readonly Line[] | undefined,
  messageId: string,
): Line | undefined {
  return transcript?.find(({ id, clientId }) => id === messageId || clientId === messageId);
}

export function asksTranscriptLine(
  asked: MessageReveal | undefined,
  transcript: readonly TranscriptLine[] | undefined,
): boolean {
  return asked !== undefined && transcriptLineOf(transcript, asked.messageId) !== undefined;
}

export function useItemMessageAsked(itemId: string): MessageReveal | undefined {
  const reveal = useContext(MessageRevealContext)?.reveal;

  return reveal?.itemId === itemId ? reveal : undefined;
}

export function drawnMessages(root: ParentNode): ReadonlyMap<string, HTMLElement> {
  const drawn = new Map<string, HTMLElement>();

  for (const each of root.querySelectorAll<HTMLElement>(`[${MESSAGE_ID_ATTRIBUTE}]`)) {
    const id = each.getAttribute(MESSAGE_ID_ATTRIBUTE);

    if (id !== null && !drawn.has(id)) drawn.set(id, each);
  }

  return drawn;
}

export function messageElement(root: ParentNode, messageId: string): HTMLElement | undefined {
  return drawnMessages(root).get(messageId);
}

function shownMessageElement(messageId: string): HTMLElement | undefined {
  const drawn = document.querySelectorAll<HTMLElement>(
    `[${MESSAGE_ID_ATTRIBUTE}="${CSS.escape(messageId)}"]`,
  );

  return [...drawn].find((each) => each.closest("[hidden]") === null);
}

export function useMessageReveal(input: {
  agentId?: string | undefined;
  itemId?: string | undefined;
  shown: boolean;
  caughtUp: boolean;
  whole: boolean;
  olderFailed: boolean;
  loadOlder: () => void;
  pages: number;
  settled: boolean;
  rowOf?: ((messageId: string) => string | undefined) | undefined;
  drawn: (messageId: string) => boolean;
  bringIn?: ((messageId: string, then: (row: HTMLElement) => void) => boolean) | undefined;
  gone?: (() => void) | undefined;
}): void {
  const { agentId, itemId, shown, caughtUp, pages, settled } = input;
  const standing = useContext(MessageRevealContext);
  const reveal = standing?.reveal;
  const asked = reveal?.agentId === agentId && reveal?.itemId === itemId ? reveal : undefined;
  const seen = useRef(new Map<number, number>());
  const bringing = useRef<number | undefined>(undefined);
  const answered = useRef<number | undefined>(undefined);
  const page = useKeptShown();
  const [, wake] = useReducer((woken: number) => woken + 1, 0);
  const pending = useRef(false);
  pending.current = asked !== undefined && answered.current !== asked.ask;

  if (asked !== undefined && !seen.current.has(asked.ask)) seen.current.set(asked.ask, pages);
  useEffect(
    () =>
      whileKeptShown(page, () => {
        if (pending.current) wake();

        return undefined;
      }),
    [page],
  );
  useEffect(() => {
    if (asked === undefined || !shown || !page.now() || answered.current === asked.ask) return;

    const lit = (element: HTMLElement, centered: boolean) => {
      answered.current = asked.ask;
      const scroller = centered ? undefined : scrollerOf(element);

      if (scroller !== undefined) {
        centerWithin(scroller, element);
        scroller.dispatchEvent(new Event("scroll"));
      }

      land(element);
      standing?.onRevealed(asked.ask);
    };

    const messageId = input.rowOf?.(asked.messageId) ?? asked.messageId;
    const held = input.drawn(messageId);
    const since = seen.current.get(asked.ask) ?? pages;

    if (held && input.bringIn !== undefined) {
      if (bringing.current === asked.ask) return;

      const brought = input.bringIn(messageId, (row) => {
        bringing.current = undefined;

        if (page.now()) lit(messageElement(row, messageId) ?? row, true);
      });

      if (brought) {
        bringing.current = asked.ask;

        return;
      }
    }

    const element = held ? shownMessageElement(messageId) : undefined;

    if (element !== undefined) {
      lit(element, false);

      return;
    }

    if (held) return;

    if (!input.whole) {
      if (!input.olderFailed) input.loadOlder();

      return;
    }

    if (input.gone !== undefined && caughtUp && (settled || pages > since)) {
      answered.current = asked.ask;
      input.gone();
      standing?.onRevealed(asked.ask);
    }
  });
}
