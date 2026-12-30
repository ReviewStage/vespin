import { composerDraftPlaceKey } from "@repo/features/composer-draft-wire";
import { draftHoldsPicks } from "@repo/features/inbox-draft";
import { INBOX_STATUS, type InboxItem } from "@repo/features/inbox-wire";
import { accountLines, browserDraftStorage, isDraftWordsKey } from "@repo/host/browser-drafts";
import {
  composerDrafts,
  DRAFT_PLACE,
  type Draft,
  type DraftPlace,
  draftHolds,
  draftIn,
  draftOfItem,
  EMPTY_DRAFT,
  inboxItemPlace,
  type KeptDraft,
  type PlacedItem,
} from "@repo/host/composer-drafts";
import { createRest } from "@repo/ui";
import { useSelector } from "@tanstack/react-store";
import { Record as EffectRecord, Equal } from "effect";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { BoxWords } from "./tasks/box-words.js";

export type { AccountLines } from "@repo/host/browser-drafts";

export {
  DRAFT_PLACE,
  type Draft,
  type DraftPageElement,
  type DraftPlace,
  draftOfItem,
  EMPTY_DRAFT,
  inboxItemPlace,
  type KeptDraft,
  type PlacedItem,
  withoutPicks,
} from "@repo/host/composer-drafts";

const DRAFTS = composerDrafts(
  browserDraftStorage((pauseMs, land) => {
    const rest = createRest<true>(pauseMs, land);

    return { aim: () => rest.aim(true), stop: rest.stop };
  }),
);

const draftsStore = DRAFTS.drafts;

export const keepFirstDrafts = DRAFTS.keepFirst;

export const foldAskDrafts = DRAFTS.foldAsks;

export type NewAgentPlace = Extract<DraftPlace, { kind: typeof DRAFT_PLACE.NEW_AGENT }>;

type InboxPlace = Extract<DraftPlace, { kind: typeof DRAFT_PLACE.INBOX }>;

export type DescriptionCommentPlace = Extract<
  DraftPlace,
  { kind: typeof DRAFT_PLACE.DESCRIPTION_COMMENT }
>;

export type BrowserNotePlace = Extract<DraftPlace, { kind: typeof DRAFT_PLACE.BROWSER_NOTE }>;

export type LineCommentPlace = Extract<DraftPlace, { kind: typeof DRAFT_PLACE.LINE_COMMENT }>;

export type EditPlace = Extract<DraftPlace, { kind: typeof DRAFT_PLACE.EDIT }>;

const LINES = accountLines(DRAFTS);

export const { heldLines, keptLines } = LINES;

export function useDraftsOwner(
  account: { readonly id?: string | undefined; readonly email: string } | undefined,
  filesStay = false,
): void {
  const id = account?.id;
  const email = account?.email;
  useLayoutEffect(() => {
    DRAFTS.own(email === undefined ? undefined : { id, email }, { filesStay });
  }, [id, email, filesStay]);
  useEffect(() => {
    const heard = (event: StorageEvent) => {
      if (!isDraftWordsKey(event.key)) LINES.reread();
    };

    window.addEventListener("storage", heard);
    window.addEventListener("focus", DRAFTS.returned);

    return () => {
      window.removeEventListener("storage", heard);
      window.removeEventListener("focus", DRAFTS.returned);
    };
  }, []);
  useEffect(() => {
    const hidden = () => {
      if (document.visibilityState === "hidden") DRAFTS.store();
    };

    const leaving = (event: PageTransitionEvent) => {
      DRAFTS.store();

      if (!event.persisted) DRAFTS.closed();
    };

    window.addEventListener("focusout", DRAFTS.store);
    window.addEventListener("blur", DRAFTS.store);
    window.addEventListener("pagehide", leaving);
    document.addEventListener("visibilitychange", hidden);

    return () => {
      window.removeEventListener("focusout", DRAFTS.store);
      window.removeEventListener("blur", DRAFTS.store);
      window.removeEventListener("pagehide", leaving);
      document.removeEventListener("visibilitychange", hidden);
      DRAFTS.store();
    };
  }, []);
}

function draftedAgents(drafts: readonly KeptDraft[]): readonly string[] {
  return drafts.flatMap(({ place }) => (place.kind === DRAFT_PLACE.AGENT ? [place.agentId] : []));
}

export interface DraftControl {
  readonly draft: Draft;
  readonly update: (next: (was: Draft) => Draft) => void;
}

function useStoreOnLeave(): void {
  useEffect(() => () => DRAFTS.store(), []);
}

export function useDraft(place: DraftPlace): DraftControl {
  const draft = useSelector(draftsStore, (drafts) => draftIn(drafts, place));

  useStoreOnLeave();

  return { draft, update: (next) => DRAFTS.update(place, next) };
}

type DraftBeside = Omit<Draft, "text" | "updatedAt">;

export interface DraftBesideControl {
  readonly draft: DraftBeside;
  readonly now: () => Draft;
  readonly update: (next: (was: Draft) => Draft) => void;
}

type BesideWords = keyof DraftBeside;

const BESIDE_WORDS: Readonly<Record<BesideWords, true>> = {
  attachments: true,
  choices: true,
  values: true,
  steps: true,
  press: true,
  dropped: true,
  revision: true,
  element: true,
  repository: true,
};

function sameBesideWords(one: Draft, other: Draft): boolean {
  if (one === other) return true;
  const fields = EffectRecord.keys(BESIDE_WORDS);

  return fields.every((field) => one[field] === other[field]);
}

export function useDraftBeside(place: DraftPlace): DraftBesideControl {
  const draft = useSelector(draftsStore, (drafts) => draftIn(drafts, place), {
    compare: sameBesideWords,
  });

  useStoreOnLeave();

  return {
    draft,
    now: () => draftIn(draftsStore.state, place),
    update: (next) => DRAFTS.update(place, next),
  };
}

export function useKeptDraft(place: DraftPlace | undefined): Draft {
  return useSelector(draftsStore, (drafts) =>
    place === undefined ? EMPTY_DRAFT : draftIn(drafts, place),
  );
}

export function useDraftWords(place: DraftPlace, shown = true): BoxWords {
  const latest = useRef({ place, shown });
  latest.current = { place, shown };

  const [words] = useState<BoxWords>(() => {
    const get = () => {
      const now = latest.current;

      return now.shown ? draftIn(draftsStore.state, now.place).text : "";
    };

    return { get, subscribe: (listener) => draftsStore.subscribe(() => listener(get())) };
  });

  return words;
}

function isNewAgent(kept: KeptDraft): kept is KeptDraft<NewAgentPlace> {
  return kept.place.kind === DRAFT_PLACE.NEW_AGENT;
}

export interface NewAgentDraftStanding {
  readonly place: NewAgentPlace;
  readonly holdsWords: boolean;
}

export function useNewAgentDraftStanding(
  taskId: string | undefined,
  draftId: string | undefined,
): NewAgentDraftStanding | undefined {
  return useSelector(
    draftsStore,
    (drafts): NewAgentDraftStanding | undefined => {
      const onTask = drafts.filter(isNewAgent).filter((kept) => kept.place.taskId === taskId);

      const kept =
        draftId === undefined
          ? onTask.at(-1)
          : onTask.find(({ place }) => place.draftId === draftId);

      return kept === undefined
        ? undefined
        : { place: kept.place, holdsWords: kept.text !== "" || kept.attachments.length > 0 };
    },
    { compare: Equal.equals },
  );
}

export function useNewAgentDraftWords(
  draftId: string,
): Pick<KeptDraft, "text" | "attachments"> | undefined {
  return useSelector(draftsStore, (drafts) =>
    drafts.filter(isNewAgent).find(({ place }) => place.draftId === draftId),
  );
}

function isInbox(kept: KeptDraft): kept is KeptDraft<InboxPlace> {
  return kept.place.kind === DRAFT_PLACE.INBOX;
}

export function placeHoldsItem(place: DraftPlace, item: PlacedItem): boolean {
  if (item.chatThread === undefined) {
    return place.kind === DRAFT_PLACE.INBOX && place.itemId === item.id;
  }

  return (
    place.kind === DRAFT_PLACE.AGENT &&
    place.agentId === item.agentId &&
    place.thread === item.chatThread
  );
}

function rowKeyOf(place: DraftPlace): string | undefined {
  if (place.kind === DRAFT_PLACE.INBOX) return composerDraftPlaceKey(place);

  return place.kind === DRAFT_PLACE.AGENT && place.thread !== undefined
    ? composerDraftPlaceKey(place)
    : undefined;
}

export function useInboxItemDrafted(
  item: PlacedItem & Pick<InboxItem, "revision" | "status">,
): boolean {
  return useSelector(draftsStore, (drafts) =>
    drafts.some((kept) => placeHoldsItem(kept.place, item) && draftHolds(draftOfItem(kept, item))),
  );
}

export interface InboxRowDraft extends Pick<Draft, "choices" | "values" | "steps" | "press"> {
  readonly key: string;
  readonly revision: number | undefined;
  readonly words: boolean;
}

export function inboxRowDraftOf(
  drafts: ReadonlyMap<string, InboxRowDraft>,
  item: PlacedItem,
): InboxRowDraft | undefined {
  const key = rowKeyOf(inboxItemPlace(item, null));

  return key === undefined ? undefined : drafts.get(key);
}

function inboxRowDrafts(drafts: readonly KeptDraft[]): readonly InboxRowDraft[] {
  return drafts.flatMap((kept) => {
    const key = rowKeyOf(kept.place);

    return key === undefined
      ? []
      : [
          {
            key,
            revision: kept.revision,
            words:
              kept.text !== "" || kept.attachments.length > 0 || (kept.dropped ?? []).length > 0,
            choices: kept.choices,
            values: kept.values,
            steps: kept.steps,
            press: kept.press,
          },
        ];
  });
}

const NO_ROW_DRAFTS: ReadonlyMap<string, InboxRowDraft> = new Map();

export function useInboxRowDrafts(): ReadonlyMap<string, InboxRowDraft> {
  const last = useRef(NO_ROW_DRAFTS);

  return useSelector(draftsStore, (all) => {
    const drafts = inboxRowDrafts(all);
    const was = last.current;

    const kept = drafts.map((draft): [string, InboxRowDraft] => {
      const held = was.get(draft.key);

      return [draft.key, held !== undefined && Equal.equals(held, draft) ? held : draft];
    });

    const same = kept.length === was.size && kept.every(([id, draft]) => was.get(id) === draft);

    if (!same) last.current = new Map(kept);

    return last.current;
  });
}

export function picksStandOn(
  revision: number | undefined,
  picks: boolean,
  item: Pick<InboxItem, "revision" | "status">,
): boolean {
  return !picks || revision === (item.status === INBOX_STATUS.OPEN ? item.revision : null);
}

function picksStand(draft: InboxRowDraft, item: Pick<InboxItem, "revision" | "status">): boolean {
  return picksStandOn(draft.revision, draftHoldsPicks(draft), item);
}

export interface InboxDraftStanding {
  readonly place: InboxPlace;
  readonly revision: number | undefined;
  readonly picks: boolean;
}

function inboxDraftStandings(drafts: readonly KeptDraft[]): readonly InboxDraftStanding[] {
  return drafts.flatMap((kept) =>
    isInbox(kept)
      ? [{ place: kept.place, revision: kept.revision, picks: draftHoldsPicks(kept) }]
      : [],
  );
}

export function useInboxDraftStandings(): readonly InboxDraftStanding[] {
  return useSelector(draftsStore, inboxDraftStandings, { compare: Equal.equals });
}

export interface ThreadDraftStanding {
  readonly place: DraftPlace;
  readonly revision: number | undefined;
}

function threadPicksStandings(drafts: readonly KeptDraft[]): readonly ThreadDraftStanding[] {
  return drafts.flatMap((kept) =>
    threadDraft(kept) && draftHoldsPicks(kept)
      ? [{ place: kept.place, revision: kept.revision }]
      : [],
  );
}

export function useThreadPicksStandings(): readonly ThreadDraftStanding[] {
  return useSelector(draftsStore, threadPicksStandings, { compare: Equal.equals });
}

export function rowDrafted(
  draft: InboxRowDraft | undefined,
  item: Pick<InboxItem, "revision" | "status">,
): boolean {
  return (
    draft !== undefined && (draft.words || (picksStand(draft, item) && draftHoldsPicks(draft)))
  );
}

export function rowPicks(
  draft: InboxRowDraft | undefined,
  item: Pick<InboxItem, "revision" | "status">,
): InboxRowDraft | undefined {
  return draft === undefined || !picksStand(draft, item) ? undefined : draft;
}

function threadDraft(kept: KeptDraft): boolean {
  return kept.place.kind === DRAFT_PLACE.AGENT && kept.place.thread !== undefined;
}

export function useInboxDraftsBeside(taskId: string | null): readonly KeptDraft[] {
  const last = useRef<readonly KeptDraft[]>([]);

  return useSelector(draftsStore, (drafts) => {
    const found = drafts.filter(
      (kept) => (isInbox(kept) && kept.place.taskId === taskId) || threadDraft(kept),
    );

    const same =
      found.length === last.current.length &&
      found.every((kept, at) => {
        const was = last.current[at];

        return (
          was !== undefined && Equal.equals(kept.place, was.place) && sameBesideWords(kept, was)
        );
      });

    if (!same) last.current = found;

    return last.current;
  });
}

export interface DraftWriter {
  readonly update: (place: DraftPlace, next: (was: Draft) => Draft) => void;
  readonly drop: (drop: (place: DraftPlace) => boolean) => void;
  readonly heldAt: (find: (place: DraftPlace) => boolean) => KeptDraft | undefined;
}

const DRAFT_WRITER: DraftWriter = {
  update: DRAFTS.update,
  drop: DRAFTS.drop,
  heldAt: (find) => draftsStore.state.find((kept) => find(kept.place)),
};

export function useDraftWriter(): DraftWriter {
  useStoreOnLeave();

  return DRAFT_WRITER;
}

export function useThreadDrafted(agentId: string, root: string): boolean {
  return useSelector(draftsStore, (drafts) =>
    drafts.some(
      (kept) =>
        kept.place.kind === DRAFT_PLACE.AGENT &&
        kept.place.agentId === agentId &&
        kept.place.thread === root &&
        draftHolds(kept),
    ),
  );
}

export function useDraftedAgents(): readonly string[] {
  return useSelector(draftsStore, draftedAgents, { compare: Equal.equals });
}

type AgentDraftPlace = Extract<DraftPlace, { kind: typeof DRAFT_PLACE.AGENT }>;

export type ListedDraftPlace = AgentDraftPlace | InboxPlace;

function isListed(kept: KeptDraft): kept is KeptDraft<ListedDraftPlace> {
  return kept.place.kind === DRAFT_PLACE.AGENT || kept.place.kind === DRAFT_PLACE.INBOX;
}

function listedDrafts(drafts: readonly KeptDraft[]): readonly KeptDraft<ListedDraftPlace>[] {
  return drafts.filter(isListed).filter(draftHolds).toReversed();
}

function sameListed(
  one: readonly KeptDraft<ListedDraftPlace>[],
  other: readonly KeptDraft<ListedDraftPlace>[],
): boolean {
  return one.length === other.length && one.every((kept, at) => kept === other[at]);
}

export function useListedDrafts(): readonly KeptDraft<ListedDraftPlace>[] {
  return useSelector(draftsStore, listedDrafts, { compare: sameListed });
}
