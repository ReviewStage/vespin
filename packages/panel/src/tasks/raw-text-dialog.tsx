import type { InboxItem } from "@repo/features/inbox-wire";
import {
  CodeCard,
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
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { copyThroughShell } from "../copy-feedback.js";
import type { MenuAction } from "../desktop/action-menu.js";
import { selectDeveloperMode, useAppStateSlice } from "../use-app-state.js";
import { chatVersionsQuery, type EditedMessage } from "./chat-edit-history.js";
import {
  itemAsk,
  RAW_TEXT_WORDS,
  type RawBlock,
  type RawSource,
  rawTextBlocks,
  rawVersionBlocks,
} from "./raw-text.js";
import { useKeptThread } from "./use-inbox-items.js";

export interface RawOffer extends RawSource {
  readonly askItem?: InboxItem | undefined;
  readonly versions?: EditedMessage | undefined;
}

function RawBlocks({ blocks }: { blocks: readonly RawBlock[] }): ReactNode {
  return blocks.map((block) => (
    <CodeCard
      key={block.title}
      title={block.title}
      code={block.text}
      wrap
      copy={copyThroughShell}
    />
  ));
}

function EarlierVersions({ edited }: { edited: EditedMessage }): ReactNode {
  const versions = useQuery(chatVersionsQuery(edited));

  if (versions.isPending) return null;

  if (versions.isError || !("versions" in versions.data)) {
    return (
      <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
        {RAW_TEXT_WORDS.VERSIONS_UNREAD}
      </Text>
    );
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
      replayUnmasked
      onDismiss={onDismiss}
      actions={<DialogActions onDone={onDismiss} />}
    >
      <ReplayPrivate>
        <Stack gap={GAP.FIELD}>
          <RawBlocks blocks={rawTextBlocks({ text: offer.text, pictures: offer.pictures, ask })} />
          {offer.versions === undefined ? null : <EarlierVersions edited={offer.versions} />}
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
