import type { ShownPicture } from "@repo/features/agent-pictures-model";
import { keptPictureSchema } from "@repo/features/conversation-picture-wire";
import type { InboxItem } from "@repo/features/inbox-wire";
import { MANAGER_CHAT_AUTHOR, type ManagerChatAuthor } from "@repo/features/manager-chat-live";
import {
  calledBlocks,
  itemAsk,
  RAW_TEXT_WORDS,
  type RawBlock,
  type RawSource,
  rawTextBlocks,
  rawVersionBlocks,
  SENT_ROW,
  type SentRow,
  sentView,
} from "@repo/features/raw-text";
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
  Skeleton,
  SkeletonRegion,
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

const CALL_SKELETON_WIDTHS = ["40%", "85%", "60%"] as const;

const keptPictureOf = Schema.decodeUnknownOption(keptPictureSchema);

function sentQuery({ agentId, messageId }: MessageKey, author: ManagerChatAuthor) {
  return queryOptions({
    queryKey: [QUERY_ROOT.CHAT_SENT, agentId, messageId, author],
    queryFn: () => askAct(ACT_KIND.AGENTS_CHAT_SENT, { agentId, messageId, author }),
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
  const read = useQuery(sentQuery(sent, MANAGER_CHAT_AUTHOR.PERSON));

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

function CallSkeleton(): ReactNode {
  return (
    <SkeletonRegion label={RAW_TEXT_WORDS.READING_CALL} delay>
      <Stack gap={GAP.TIGHT}>
        {CALL_SKELETON_WIDTHS.map((width) => (
          <Skeleton key={width} width={width} />
        ))}
      </Stack>
    </SkeletonRegion>
  );
}

function AgentMessage({
  source,
  createdBy,
  versions,
}: {
  source: RawSource;
  createdBy: MessageKey;
  versions: EditedMessage | undefined;
}): ReactNode {
  const { agentId, messageId } = createdBy;
  const read = useQuery(sentQuery(createdBy, MANAGER_CHAT_AUTHOR.AGENT));

  const earlier = useQuery({
    ...chatVersionsQuery(versions ?? { agentId, message: { id: messageId, editedAt: null } }),
    enabled: versions !== undefined,
  });

  if (read.isPending || earlier.isLoading) return <CallSkeleton />;

  const call = read.data !== undefined && "call" in read.data ? read.data.call : undefined;

  const edited =
    (versions !== undefined && versions.message.editedAt !== null) ||
    (earlier.data !== undefined && "versions" in earlier.data && earlier.data.versions.length > 0);

  return (
    <>
      <RawBlocks blocks={calledBlocks(source, call, edited)} />
      {call !== undefined ? (
        readFailed(earlier) && muted(RAW_TEXT_WORDS.VERSIONS_UNREAD)
      ) : (
        <>
          {muted(readFailed(read) ? RAW_TEXT_WORDS.UNREAD_CALL : RAW_TEXT_WORDS.UNCALLED)}
          {versions === undefined ? null : <EarlierVersions edited={versions} />}
        </>
      )}
    </>
  );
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
  const source: RawSource = { text: offer.text, pictures: offer.pictures, ask };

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
          {offer.createdBy === undefined ? (
            <>
              <RawBlocks blocks={rawTextBlocks(source)} />
              {offer.versions === undefined ? null : <EarlierVersions edited={offer.versions} />}
            </>
          ) : (
            <AgentMessage source={source} createdBy={offer.createdBy} versions={offer.versions} />
          )}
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
