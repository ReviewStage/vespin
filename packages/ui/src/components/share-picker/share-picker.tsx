import { type KeyboardEvent, type Ref, type RefObject, useRef, useState } from "react";
import { GLYPH } from "../../icons/glyph-registry.js";
import { ReplayPrivate } from "../../session-replay-marks.js";
import { CHOICE_BAR_LOOK, ChoiceBar } from "../choice-bar/choice-bar.js";
import { DIALOG_SIZE, Dialog } from "../dialog/dialog.js";
import { DIALOG_TONE, DialogActions } from "../dialog/dialog-actions.js";
import { PAGE_THUMB_FIT, PageThumb } from "../page-thumb/page-thumb.js";
import {
  ROVING_ORIENTATION,
  ROVING_STOP,
  rovingItem,
  useRovingKeys,
} from "../roving-keys/roving-keys.js";
import { TEXT_ELEMENT, TEXT_TONE, TEXT_VARIANT, Text } from "../text/text.js";

export const SHARE_SOURCE_KIND = {
  WINDOW: "window",
  DISPLAY: "display",
} as const;

export type ShareSourceKind = (typeof SHARE_SOURCE_KIND)[keyof typeof SHARE_SOURCE_KIND];

export interface ShareSource {
  readonly id: string;
  readonly kind: ShareSourceKind;
  readonly name: string;
  readonly thumbnail: string | undefined;
}

interface KindWords {
  readonly TAB: string;
  readonly LIST: string;
  readonly NOTE: (agentName: string) => string;
}

const KIND_WORDS = {
  [SHARE_SOURCE_KIND.WINDOW]: {
    TAB: "Windows",
    LIST: "Windows to share",
    NOTE: (agentName: string) => `${agentName} sees only the window you pick.`,
  },
  [SHARE_SOURCE_KIND.DISPLAY]: {
    TAB: "Displays",
    LIST: "Displays to share",
    NOTE: (agentName: string) => `${agentName} sees everything on the display you pick.`,
  },
} as const satisfies Record<ShareSourceKind, KindWords>;

const PICKER_WORDS = {
  KIND: "Share",
  SHARE: "Share",
  SHARING: "Sharing",
  TITLE: (agentName: string) => `Share with ${agentName}`,
} as const;

const KIND_ITEMS = [
  { value: SHARE_SOURCE_KIND.WINDOW, label: KIND_WORDS[SHARE_SOURCE_KIND.WINDOW].TAB },
  { value: SHARE_SOURCE_KIND.DISPLAY, label: KIND_WORDS[SHARE_SOURCE_KIND.DISPLAY].TAB },
] as const;

const GRID = "ui-share-picker-grid grid grid-cols-3 gap-ui-12 p-ui-4";

const TILE = `ui-share-picker-tile relative flex min-w-0 flex-col items-stretch gap-ui-6 m-0 p-0 border-0 bg-transparent text-start text-inherit [font:inherit] cursor-press aria-selected:not-focus-visible:[&_.ui-page-thumb]:outline-2 aria-selected:not-focus-visible:[&_.ui-page-thumb]:outline-offset-1 aria-selected:not-focus-visible:[&_.ui-page-thumb]:outline-foreground aria-selected:not-focus-visible:[&_.ui-page-thumb]:outline-solid`;

const TILE_RING =
  "ui-share-picker-tile-ring pointer-events-none absolute inset-x-0 top-0 aspect-[16/10] rounded-control";

function ShareSourceTile({
  source,
  chosen,
  ref,
  onPick,
}: {
  source: ShareSource;
  chosen: boolean;
  ref: Ref<HTMLButtonElement> | undefined;
  onPick: () => void;
}): React.JSX.Element {
  return (
    <button
      {...rovingItem()}
      ref={ref}
      type="button"
      role="option"
      className={TILE}
      aria-selected={chosen}
      data-source={source.id}
      onClick={onPick}
    >
      <PageThumb
        fit={PAGE_THUMB_FIT.CONTAIN}
        image={source.thumbnail}
        glyph={source.thumbnail === undefined ? <GLYPH.SCREEN_SHARE /> : undefined}
      />
      <Text
        as={TEXT_ELEMENT.SPAN}
        variant={TEXT_VARIANT.CAPTION}
        tone={chosen ? TEXT_TONE.DEFAULT : TEXT_TONE.MUTED}
        truncate
      >
        {source.name}
      </Text>
      <span className={TILE_RING} data-focus-ring="" aria-hidden="true" />
    </button>
  );
}

function ShareSourceGrid({
  kind,
  sources,
  chosen,
  chosenRef,
  onPick,
  onShare,
}: {
  kind: ShareSourceKind;
  sources: readonly ShareSource[];
  chosen: ShareSource | undefined;
  chosenRef: RefObject<HTMLButtonElement | null>;
  onPick: (source: ShareSource) => void;
  onShare: (source: ShareSource) => void;
}): React.JSX.Element {
  const roving = useRovingKeys<HTMLDivElement>({
    orientation: ROVING_ORIENTATION.BOTH,
    stop: ROVING_STOP.CHOSEN,
    moveTo: (item) => {
      item.focus();
      const landed = sources.find((source) => source.id === item.dataset.source);

      if (landed !== undefined) onPick(landed);
    },
  });

  const keyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Enter") {
      roving.onKeyDown(event);

      return;
    }

    if (chosen === undefined) return;
    event.preventDefault();
    onShare(chosen);
  };

  return (
    <ReplayPrivate>
      <div
        data-roving={roving["data-roving"]}
        ref={roving.ref}
        className={GRID}
        role="listbox"
        aria-label={KIND_WORDS[kind].LIST}
        onKeyDown={keyDown}
        onFocus={roving.onFocus}
      >
        {sources.map((source) => {
          const picked = source === chosen;

          return (
            <ShareSourceTile
              key={source.id}
              source={source}
              chosen={picked}
              ref={picked ? chosenRef : undefined}
              onPick={() => onPick(source)}
            />
          );
        })}
      </div>
    </ReplayPrivate>
  );
}

export function SharePicker({
  open,
  agentName,
  sources,
  onShare,
  onCancel,
}: {
  open: boolean;
  agentName: string;
  sources: readonly ShareSource[];
  onShare: (source: ShareSource) => void;
  onCancel: () => void;
}): React.JSX.Element | null {
  const [kind, setKind] = useState<ShareSourceKind>(SHARE_SOURCE_KIND.WINDOW);
  const [picked, setPicked] = useState<string | undefined>(undefined);
  const chosenTile = useRef<HTMLButtonElement>(null);
  const shown = sources.filter((source) => source.kind === kind);
  const chosen = shown.find((source) => source.id === picked) ?? shown[0];

  const share = () => {
    if (chosen !== undefined) onShare(chosen);
  };

  return (
    <Dialog
      open={open}
      size={DIALOG_SIZE.WIDE}
      title={PICKER_WORDS.TITLE(agentName)}
      titleReplayPrivate
      initialFocus={chosenTile}
      onDismiss={onCancel}
      actionsStart={
        <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
          <ReplayPrivate>{KIND_WORDS[kind].NOTE(agentName)}</ReplayPrivate>
        </Text>
      }
      actions={
        <DialogActions
          onCancel={onCancel}
          act={{
            verb: PICKER_WORDS.SHARE,
            tone: DIALOG_TONE.PRIMARY,
            running: PICKER_WORDS.SHARING,
            disabled: chosen === undefined,
            onPress: share,
          }}
        />
      }
    >
      <ChoiceBar<ShareSourceKind>
        label={PICKER_WORDS.KIND}
        items={KIND_ITEMS}
        value={kind}
        look={CHOICE_BAR_LOOK.SEGMENTED}
        onChange={(next) => {
          setKind(next);
          setPicked(undefined);
        }}
      />
      <ShareSourceGrid
        kind={kind}
        sources={shown}
        chosen={chosen}
        chosenRef={chosenTile}
        onPick={(source) => setPicked(source.id)}
        onShare={onShare}
      />
    </Dialog>
  );
}
