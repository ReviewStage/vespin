import type { ShownPicture } from "@repo/features/agent-pictures-model";
import { keptPictureSchema } from "@repo/features/conversation-picture-wire";
import type { InboxItem } from "@repo/features/inbox-wire";
import { readFailed } from "@repo/features/read-failed";
import { ACT_KIND } from "@repo/host/acts";
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockCode,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockTitle,
  DeveloperMark,
  DIALOG_SIZE,
  Dialog,
  DialogActions,
  GAP,
  Stack,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
} from "@repo/ui";
import { CodeXmlIcon } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { Option, Schema } from "effect";
import { type ReactNode, useState } from "react";
import { askAct } from "../act.js";
import { copyThroughShell } from "../copy-feedback.js";
import type { MenuAction } from "../desktop/action-menu.js";
import { QUERY_ROOT } from "../query-keys.js";
import { selectDeveloperMode, useAppStateSlice } from "../use-app-state.js";
import { KeptPictureRow } from "./agent-pictures.js";
import { chatVersionsQuery, type EditedMessage } from "./chat-edit-history.js";
import {
  creatingCallBlock,
  itemAsk,
  RAW_TEXT_WORDS,
  type RawBlock,
  type RawSource,
  rawTextBlocks,
  rawVersionBlocks,
  SENT_ROW,
  type SentRow,
  sentView,
} from "./raw-text.js";
import { useKeptThread } from "./use-inbox-items.js";

interface MessageKey {
  readonly agentId: string;
  readonly messageId: string;
}

export interface RawOffer extends RawSource {
  readonly askItem?: InboxItem | undefined;
  readonly versions?: EditedMessage | undefined;
  readonly sent?: MessageKey | undefined;
  readonly createdBy?: MessageKey | undefined;
}

const keptPictureOf = Schema.decodeUnknownOption(keptPictureSchema);

function sentQuery({ agentId, messageId }: MessageKey) {
  return queryOptions({
    queryKey: [QUERY_ROOT.CHAT_SENT, agentId, messageId],
    queryFn: () => askAct(ACT_KIND.AGENTS_CHAT_SENT, { agentId, messageId }),
    retry: false,
  });
}

function creatingCallQuery({ agentId, messageId }: MessageKey) {
  return queryOptions({
    queryKey: [QUERY_ROOT.CHAT_CREATING_CALL, agentId, messageId],
    queryFn: () => askAct(ACT_KIND.AGENTS_CHAT_CREATING_CALL, { agentId, messageId }),
    retry: false,
  });
}

function shownImage(row: Extract<SentRow, { kind: typeof SENT_ROW.IMAGE }>): ShownPicture[] {
  const { pictureId, mediaType, width, height, byteCount } = row.image;

  if (pictureId === undefined || width === undefined || height === undefined) return [];
  const picture = keptPictureOf({ id: pictureId, mediaType, width, height, byteCount });

  return Option.isNone(picture)
    ? []
    : [{ picture: picture.value, name: row.title, caption: row.caption }];
}

function SentImage({ row }: { row: Extract<SentRow, { kind: typeof SENT_ROW.IMAGE }> }): ReactNode {
  const shown = shownImage(row);

  return (
    <Stack gap={GAP.TIGHT}>
      <Text variant={TEXT_VARIANT.LABEL}>{row.title}</Text>
      {shown.length === 0 ? null : <KeptPictureRow shown={shown} />}
      <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
        {shown.length === 0 ? `${row.caption}. ${RAW_TEXT_WORDS.NOT_KEPT}` : row.caption}
      </Text>
    </Stack>
  );
}

function muted(words: string): ReactNode {
  return (
    <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
      {words}
    </Text>
  );
}

function SentToModel({ sent }: { sent: MessageKey }): ReactNode {
  const read = useQuery(sentQuery(sent));

  if (read.isPending) return null;

  if (readFailed(read)) return muted(RAW_TEXT_WORDS.SENT_UNREAD);

  if (read.data === undefined || !("turn" in read.data)) return muted(RAW_TEXT_WORDS.UNSENT);
  const view = sentView(read.data.turn);

  return (
    <Stack gap={GAP.FIELD}>
      <Stack gap={GAP.TIGHT}>
        <Text variant={TEXT_VARIANT.SECTION}>{RAW_TEXT_WORDS.SENT}</Text>
        {muted(view.source)}
      </Stack>
      {view.rows.map((row) =>
        row.kind === SENT_ROW.TEXT ? (
          <RawBlocks key={row.key} blocks={[row.block]} />
        ) : (
          <SentImage key={row.key} row={row} />
        ),
      )}
      {view.instructions === undefined ? null : (
        <Stack gap={GAP.TIGHT}>
          <RawBlocks blocks={[view.instructions]} />
          {muted(view.instructionsNote)}
        </Stack>
      )}
    </Stack>
  );
}

function CreatedBy({ message }: { message: MessageKey }): ReactNode {
  const read = useQuery(creatingCallQuery(message));

  if (read.isPending) return null;

  if (readFailed(read)) return muted(RAW_TEXT_WORDS.UNREAD_CALL);

  if (read.data === undefined || !("call" in read.data)) return muted(RAW_TEXT_WORDS.UNCALLED);

  return <RawBlocks blocks={[creatingCallBlock(read.data.call)]} />;
}

function RawBlocks({ blocks }: { blocks: readonly RawBlock[] }): ReactNode {
  return blocks.map((block) => (
    <CodeBlock key={block.title}>
      <CodeBlockHeader>
        <CodeBlockTitle mono>{block.title}</CodeBlockTitle>
        <CodeBlockActions>
          <CodeBlockCopyButton value={block.text} copy={copyThroughShell} />
        </CodeBlockActions>
      </CodeBlockHeader>
      <CodeBlockCode code={block.text} wrap />
    </CodeBlock>
  ));
}

function EarlierVersions({ edited }: { edited: EditedMessage }): ReactNode {
  const versions = useQuery(chatVersionsQuery(edited));

  if (versions.isPending) return null;

  if (versions.isError || !("versions" in versions.data)) {
    return muted(RAW_TEXT_WORDS.VERSIONS_UNREAD);
  }

  return <RawBlocks blocks={rawVersionBlocks(versions.data.versions)} />;
}

function RawTextDialog({
  offer,
  onDismiss,
}: {
  offer: RawOffer;
  onDismiss: () => void;
}): React.JSX.Element {
  const kept = useKeptThread(offer.askItem);
  const ask = offer.ask ?? (kept === undefined ? undefined : itemAsk(kept));

  return (
    <Dialog
      open
      title={RAW_TEXT_WORDS.TITLE}
      size={DIALOG_SIZE.WIDE}
      onDismiss={onDismiss}
      actions={<DialogActions onDone={onDismiss} />}
    >
      <ReplayPrivate>
        <Stack gap={GAP.FIELD}>
          <RawBlocks blocks={rawTextBlocks({ text: offer.text, pictures: offer.pictures, ask })} />
          {offer.createdBy === undefined ? null : <CreatedBy message={offer.createdBy} />}
          {offer.versions === undefined ? null : <EarlierVersions edited={offer.versions} />}
          {offer.sent === undefined ? null : <SentToModel sent={offer.sent} />}
        </Stack>
      </ReplayPrivate>
    </Dialog>
  );
}

export interface RawText {
  readonly item: MenuAction | undefined;
  readonly dialog: ReactNode;
}

export function useRawText(offer: RawOffer | undefined): RawText {
  const developer = useAppStateSlice(selectDeveloperMode) === true;
  const [open, setOpen] = useState(false);

  if (!developer || offer === undefined) return { item: undefined, dialog: null };

  return {
    item: {
      label: RAW_TEXT_WORDS.VIEW,
      icon: <CodeXmlIcon aria-hidden="true" />,
      tag: <DeveloperMark />,
      onSelect: () => setOpen(true),
    },
    dialog: open ? <RawTextDialog offer={offer} onDismiss={() => setOpen(false)} /> : null,
  };
}
