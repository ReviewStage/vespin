import type { AgentAttachment } from "@repo/features/agent-wire";
import type { AgentDraftPicks, AgentDraftPlace } from "@repo/features/composer-draft-sync";
import { COMPOSER_DRAFT_PLACE, composerDraftPlaceKey } from "@repo/features/composer-draft-wire";
import {
  type DraftPicks,
  draftHoldsPicks,
  EMPTY_INBOX_DRAFT,
  type InboxDraft,
} from "@repo/features/inbox-draft";
import type { InboxItem } from "@repo/features/inbox-wire";
import type { HeldValue } from "@repo/ui-native/held-value";
import {
  heardDrafts,
  keepDraft,
  keepPicks,
  keepPictures,
  keptDraft,
  keptPicks,
  keptPictures,
  standingPicks,
  tellThreadBox,
} from "../agents/composer-drafts.js";
import type { HeldPicture } from "../use-attached-pictures.js";

export type ThreadPlace = AgentDraftPlace & { readonly thread: string };

export type PictureOf = (file: AgentAttachment) => HeldPicture;

export function threadAskOf(item: {
  readonly agentId: string;
  readonly chatThread?: string | undefined;
}): ThreadPlace | undefined {
  return item.chatThread === undefined
    ? undefined
    : {
        kind: COMPOSER_DRAFT_PLACE.AGENT,
        taskId: null,
        agentId: item.agentId,
        thread: item.chatThread,
      };
}

export function samePictures(
  one: readonly AgentAttachment[],
  other: readonly AgentAttachment[],
): boolean {
  return (
    one.length === other.length &&
    one.every((each, at) => each.name === other[at]?.name && each.data === other[at]?.data)
  );
}

const askDrafts = new Map<
  string,
  {
    readonly words: string;
    readonly pictures: readonly HeldPicture[];
    readonly picked: AgentDraftPicks | undefined;
    readonly draft: InboxDraft;
  }
>();

export function threadAskDraft(place: ThreadPlace, item: InboxItem): InboxDraft {
  const { agentId, thread } = place;
  const words = keptDraft(agentId, thread)?.words ?? "";
  const pictures = keptPictures(agentId, thread);
  const picked = standingPicks(agentId, thread, item);
  const key = composerDraftPlaceKey(place);
  const was = askDrafts.get(key);

  if (
    was !== undefined &&
    was.words === words &&
    was.picked === picked &&
    (was.pictures === pictures || (was.pictures.length === 0 && pictures.length === 0))
  ) {
    return was.draft;
  }

  const draft: InboxDraft = {
    ...EMPTY_INBOX_DRAFT,
    ...picked?.picks,
    note: words,
    attachments: pictures.map((picture) => picture.file),
  };

  askDrafts.set(key, { words, pictures, picked, draft });

  return draft;
}

export function picksOf({ choices, values, steps, press }: InboxDraft): DraftPicks {
  return { choices, values, steps, press };
}

export function keepAskDraft(place: ThreadPlace, draft: InboxDraft, pictureOf: PictureOf): void {
  const { agentId, thread } = place;
  const was = keptDraft(agentId, thread);

  if ((was?.words ?? "") !== draft.note) {
    keepDraft(
      agentId,
      thread,
      draft.note === "" ? undefined : { words: draft.note, laidFor: was?.laidFor },
    );
  }

  const held = keptPictures(agentId, thread);

  if (
    !samePictures(
      held.map((picture) => picture.file),
      draft.attachments,
    )
  ) {
    keepPictures(
      agentId,
      thread,
      draft.attachments.map(
        (file) => held.find((picture) => picture.file === file) ?? pictureOf(file),
      ),
    );
  }

  keepPicks(
    agentId,
    thread,
    draftHoldsPicks(draft)
      ? { picks: picksOf(draft), revision: keptPicks(agentId, thread)?.revision }
      : undefined,
  );
  tellThreadBox(agentId, thread);
}

export function clearAskDrafts(): void {
  askDrafts.clear();
}

export function askHeldOf<Held extends { readonly draft: InboxDraft }>(
  own: HeldValue<Held>,
  item: InboxItem,
  pictureOf: PictureOf,
): HeldValue<Held> {
  const place = threadAskOf(item);

  if (place === undefined) return own;

  let shown: { readonly own: Held; readonly held: Held } | undefined;

  const read = (): Held => {
    const base = own.read();
    const draft = threadAskDraft(place, item);

    if (shown?.own === base && shown.held.draft === draft) return shown.held;
    shown = { own: base, held: { ...base, draft } };

    return shown.held;
  };

  return {
    subscribe: (listener) => {
      const ownGone = own.subscribe(listener);
      const draftsGone = heardDrafts(listener);

      return () => {
        ownGone();
        draftsGone();
      };
    },
    tell: own.tell,
    read,
    set: (next) => {
      if (next.draft !== read().draft) keepAskDraft(place, next.draft, pictureOf);
      own.set({ ...next, draft: own.read().draft });
    },
  };
}
