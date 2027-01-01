import {
  PRODUCT_REPLY_KIND,
  PRODUCT_SEND_KIND,
  PRODUCT_SEND_PHASE,
  PRODUCT_SURFACE_EVENT,
  type ProductReplyKind,
  type ProductSendKind,
  type ProductSendPhase,
  productDrawnMilliseconds,
  type RecordSurfaceEvent,
} from "@repo/features/analytics";
import type { InboxItem } from "@repo/features/inbox-wire";
import type { AppManagerChat, AppTranscript } from "@repo/host/app-state";
import { sentLineId } from "@repo/wire/host-ids";
import { useEffect } from "react";
import { AppState } from "react-native";

export interface SendTold {
  readonly count: RecordSurfaceEvent;
  readonly build: { readonly app_build: string } | undefined;
}

interface Pressed {
  readonly key: string;
  readonly place: string;
  readonly sendKind: ProductSendKind;
  readonly pictures: boolean;
  readonly sentAt?: number;
}

interface Timing {
  readonly key: string;
  readonly place: string;
  readonly sendKind: ProductSendKind;
  readonly replyKind: ProductReplyKind;
  readonly sentAt: number | undefined;
  readonly at: number;
  readonly waits: Set<ProductSendPhase>;
}

type DrawnPhase = Exclude<ProductSendPhase, typeof PRODUCT_SEND_PHASE.ACK>;

type PhaseOf<Drawn> = (drawn: Drawn, send: Timing) => DrawnPhase | undefined;

const timings = new Set<Timing>();

const screens = new Map<string, number>();

let watching = false;

function letGo(send: Timing): void {
  send.waits.clear();
  timings.delete(send);
}

function letGoOnAppChange(): void {
  if (watching) return;
  watching = true;
  AppState.addEventListener("change", () => {
    for (const send of timings) letGo(send);
  });
}

function letGoOnceDone(send: Timing): void {
  const { waits } = send;

  if (!waits.has(PRODUCT_SEND_PHASE.ACK) && !waits.has(PRODUCT_SEND_PHASE.RECONCILED)) letGo(send);
}

function reached({ count, build }: SendTold, send: Timing, phase: ProductSendPhase): void {
  if (!send.waits.delete(phase)) return;

  if (phase === PRODUCT_SEND_PHASE.RECONCILED) send.waits.delete(PRODUCT_SEND_PHASE.OPTIMISTIC);
  letGoOnceDone(send);
  count(PRODUCT_SURFACE_EVENT.REPLY_DRAWN, {
    drawn_ms: productDrawnMilliseconds(performance.now() - send.at),
    reply_kind: send.replyKind,
    send_phase: phase,
    send_kind: send.sendKind,
    ...build,
  });
}

function shownIn(place: string): () => void {
  screens.set(place, (screens.get(place) ?? 0) + 1);

  return () => {
    const left = (screens.get(place) ?? 0) - 1;

    if (left > 0) {
      screens.set(place, left);

      return;
    }

    screens.delete(place);

    for (const send of timings) {
      if (send.place !== place) continue;
      send.waits.delete(PRODUCT_SEND_PHASE.OPTIMISTIC);
      send.waits.delete(PRODUCT_SEND_PHASE.RECONCILED);
      letGoOnceDone(send);
    }
  };
}

export function timedSendCount(): number {
  return timings.size;
}

export async function timedSend(
  told: SendTold,
  { key, place, sendKind, pictures, sentAt }: Pressed,
  write: () => Promise<boolean>,
): Promise<boolean> {
  letGoOnAppChange();

  const send: Timing = {
    key,
    place,
    sendKind,
    replyKind: pictures ? PRODUCT_REPLY_KIND.PICTURES : PRODUCT_REPLY_KIND.WORDS,
    sentAt,
    at: performance.now(),
    waits: new Set(
      screens.has(place) ? Object.values(PRODUCT_SEND_PHASE) : [PRODUCT_SEND_PHASE.ACK],
    ),
  };

  timings.add(send);
  let went = false;

  try {
    went = await write();
  } finally {
    if (went) reached(told, send, PRODUCT_SEND_PHASE.ACK);
    else letGo(send);
  }

  return went;
}

function useSendPhases<Drawn>(
  told: SendTold,
  place: string,
  drawn: Drawn | undefined,
  phaseOf: PhaseOf<Drawn>,
): void {
  useEffect(() => shownIn(place), [place]);

  useEffect(() => {
    if (drawn === undefined) return;

    for (const send of timings) {
      if (send.place !== place) continue;
      const phase = phaseOf(drawn, send);

      if (phase === undefined || !send.waits.has(phase)) continue;
      requestAnimationFrame(() => reached(told, send, phase));
    }
  }, [told, place, drawn, phaseOf]);
}

function replyPhase(thread: NonNullable<InboxItem["thread"]>, send: Timing) {
  const message = thread.find(({ id, clientKey }) => id === send.key || clientKey === send.key);

  if (message === undefined) return undefined;

  const serviceKeepsId = send.sendKind === PRODUCT_SEND_KIND.THREAD_POST;
  const own = message.id === send.key && (!serviceKeepsId || message.createdAt === send.sentAt);

  return own ? PRODUCT_SEND_PHASE.OPTIMISTIC : PRODUCT_SEND_PHASE.RECONCILED;
}

function agentSendPhase({ messages, sending }: AppManagerChat | AppTranscript, { key }: Timing) {
  const lineId = sentLineId(key);

  const landed = messages.some((message) =>
    "clientKey" in message ? message.clientKey === key : message.clientId === lineId,
  );

  if (landed) return PRODUCT_SEND_PHASE.RECONCILED;

  const going = sending?.some((line) => line.clientKey === key && line.refused === undefined);

  return going === true ? PRODUCT_SEND_PHASE.OPTIMISTIC : undefined;
}

export function agentSendPlace(agentId: string, thread: string | undefined): string {
  return thread ?? agentId;
}

export function useReplyPhases(told: SendTold, item: Pick<InboxItem, "id" | "thread">): void {
  useSendPhases(told, item.id, item.thread, replyPhase);
}

export function useAgentSendPhases(
  told: SendTold,
  place: string,
  page: AppManagerChat | AppTranscript | undefined,
): void {
  useSendPhases(told, place, page, agentSendPhase);
}
