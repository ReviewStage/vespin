import {
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from "react";
import { GLYPH } from "../../icons/glyph-registry.js";
import { joinRefs } from "../../join-refs.js";
import { ReplayPrivate } from "../../session-replay-marks.js";
import { CHOICE_BAR_LOOK, ChoiceBar } from "../choice-bar/choice-bar.js";
import { DIALOG_SIZE, Dialog } from "../dialog/dialog.js";
import { DIALOG_TONE, DialogActions } from "../dialog/dialog-actions.js";
import { EmptyState } from "../empty-state/empty-state.js";
import { PAGE_THUMB_FIT, PageThumb } from "../page-thumb/page-thumb.js";
import {
  ROVING_ORIENTATION,
  ROVING_STOP,
  rovingItem,
  useRovingKeys,
} from "../roving-keys/roving-keys.js";
import { Skeleton, SkeletonRegion } from "../skeleton/skeleton.js";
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
  readonly icon?: string | undefined;
}

interface KindWords {
  readonly TAB: string;
  readonly LIST: string;
  readonly LOADING: string;
  readonly EMPTY: string;
  readonly EMPTY_HINT: string;
  readonly NOTE: (agentName: string) => string;
}

const KIND_WORDS = {
  [SHARE_SOURCE_KIND.WINDOW]: {
    TAB: "Windows",
    LIST: "Windows to share",
    LOADING: "Finding windows",
    EMPTY: "No windows to share",
    EMPTY_HINT: "Open the window you want to show, and it appears here.",
    NOTE: (agentName: string) => `${agentName} sees only the window you pick.`,
  },
  [SHARE_SOURCE_KIND.DISPLAY]: {
    TAB: "Displays",
    LIST: "Displays to share",
    LOADING: "Finding displays",
    EMPTY: "No displays to share",
    EMPTY_HINT: "Connect the display you want to show, and it appears here.",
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

const COLUMNS = 3;

function rowStep(key: string): number | undefined {
  if (key === "ArrowDown") return COLUMNS;

  if (key === "ArrowUp") return -COLUMNS;

  return undefined;
}

const SKELETON_TILES = COLUMNS;

const GRID = "ui-share-picker-grid grid grid-cols-3 gap-ui-12 p-ui-4";

const TILE_COLUMN = "flex min-w-0 flex-col items-stretch gap-ui-6";

const TILE = `ui-share-picker-tile relative ${TILE_COLUMN} m-0 p-0 border-0 bg-transparent text-start text-inherit [font:inherit] cursor-press aria-selected:not-focus-visible:[&_.ui-page-thumb]:outline-2 aria-selected:not-focus-visible:[&_.ui-page-thumb]:outline-offset-1 aria-selected:not-focus-visible:[&_.ui-page-thumb]:outline-foreground aria-selected:not-focus-visible:[&_.ui-page-thumb]:outline-solid`;

const TILE_STAND_IN = `ui-share-picker-tile-stand-in ${TILE_COLUMN}`;

const TILE_RING =
  "ui-share-picker-tile-ring pointer-events-none absolute inset-x-0 top-0 aspect-[16/10] rounded-control";

const TILE_NAME = "flex min-w-0 items-center gap-icon-gap-compact";

const EMPTY = "ui-share-picker-empty flex flex-col py-ui-12 [&>.ui-empty-state]:flex-auto";

const TILE_ICON = "size-control-icon flex-none";

function ShareTileGrid({
  label,
  ref,
  children,
  ...roving
}: {
  label: string;
  ref?: Ref<HTMLDivElement> | undefined;
  children: ReactNode;
  "data-roving"?: "" | undefined;
  onKeyDown?: ((event: KeyboardEvent<HTMLDivElement>) => void) | undefined;
  onFocus?: ((event: React.FocusEvent<HTMLDivElement>) => void) | undefined;
}): React.JSX.Element {
  return (
    <div {...roving} ref={ref} className={GRID} role="listbox" aria-label={label}>
      {children}
    </div>
  );
}

function ShareTileFace({ thumb, name }: { thumb: ReactNode; name: ReactNode }): React.JSX.Element {
  return (
    <>
      {thumb}
      <span className={TILE_NAME}>{name}</span>
    </>
  );
}

function ShareTileColumn({ children }: { children: ReactNode }): React.JSX.Element {
  return <span className={TILE_STAND_IN}>{children}</span>;
}

function ShareSourceTile({
  source,
  chosen,
  ref,
  onPick,
  onShare,
}: {
  source: ShareSource;
  chosen: boolean;
  ref: Ref<HTMLButtonElement> | undefined;
  onPick: () => void;
  onShare: () => void;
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
      onDoubleClick={onShare}
    >
      <ShareTileFace
        thumb={
          <PageThumb
            fit={PAGE_THUMB_FIT.CONTAIN}
            image={source.thumbnail}
            glyph={source.thumbnail === undefined ? <GLYPH.SCREEN_SHARE /> : undefined}
          />
        }
        name={
          <>
            {source.icon === undefined ? null : (
              <img className={TILE_ICON} src={source.icon} alt="" draggable={false} />
            )}
            <Text
              as={TEXT_ELEMENT.SPAN}
              variant={TEXT_VARIANT.CAPTION}
              tone={chosen ? TEXT_TONE.DEFAULT : TEXT_TONE.MUTED}
              truncate
            >
              {source.name}
            </Text>
          </>
        }
      />
      <span className={TILE_RING} data-focus-ring="" aria-hidden="true" />
    </button>
  );
}

function SharePickerSkeleton({ kind }: { kind: ShareSourceKind }): React.JSX.Element {
  const words = KIND_WORDS[kind];

  return (
    <SkeletonRegion label={words.LOADING}>
      <ShareTileGrid label={words.LIST}>
        {Array.from({ length: SKELETON_TILES }, (_, at) => (
          <ShareTileColumn key={at}>
            <ShareTileFace thumb={<PageThumb />} name={<Skeleton width="60%" />} />
          </ShareTileColumn>
        ))}
      </ShareTileGrid>
    </SkeletonRegion>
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
  const grid = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const held = document.activeElement;

    const stranded =
      held === null || held === document.body || held.getAttribute("aria-modal") === "true";

    if (stranded) chosenRef.current?.focus({ preventScroll: true });
  }, [chosenRef]);

  const roving = useRovingKeys<HTMLDivElement>({
    orientation: ROVING_ORIENTATION.HORIZONTAL,
    stop: ROVING_STOP.CHOSEN,
    moveTo: (item) => {
      item.focus();
      const landed = sources.find((source) => source.id === item.dataset.source);

      if (landed !== undefined) onPick(landed);
    },
  });

  const keyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return;

    if (event.key === "Enter") {
      if (chosen === undefined) return;
      event.preventDefault();
      onShare(chosen);

      return;
    }

    const step = rowStep(event.key);

    if (step === undefined) {
      roving.onKeyDown(event);

      return;
    }

    event.preventDefault();
    const at = chosen === undefined ? 0 : sources.indexOf(chosen) + step;
    const landed = sources[at];

    if (landed === undefined) return;
    onPick(landed);
    grid.current?.querySelectorAll<HTMLElement>('[role="option"]')[at]?.focus();
  };

  return (
    <ReplayPrivate>
      <ShareTileGrid
        label={KIND_WORDS[kind].LIST}
        data-roving={roving["data-roving"]}
        ref={joinRefs(grid, roving.ref)}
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
              onShare={() => onShare(source)}
            />
          );
        })}
      </ShareTileGrid>
    </ReplayPrivate>
  );
}

function PickerBody({
  kind,
  sources,
  chosen,
  chosenRef,
  onPick,
  onShare,
}: {
  kind: ShareSourceKind;
  sources: readonly ShareSource[] | undefined;
  chosen: ShareSource | undefined;
  chosenRef: RefObject<HTMLButtonElement | null>;
  onPick: (source: ShareSource) => void;
  onShare: (source: ShareSource) => void;
}): React.JSX.Element {
  if (sources === undefined) return <SharePickerSkeleton kind={kind} />;

  if (sources.length === 0) {
    const words = KIND_WORDS[kind];

    return (
      <div className={EMPTY}>
        <EmptyState icon={<GLYPH.SCREEN_SHARE />} title={words.EMPTY}>
          {words.EMPTY_HINT}
        </EmptyState>
      </div>
    );
  }

  return (
    <ShareSourceGrid
      kind={kind}
      sources={sources}
      chosen={chosen}
      chosenRef={chosenRef}
      onPick={onPick}
      onShare={onShare}
    />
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
  sources: readonly ShareSource[] | undefined;
  onShare: (source: ShareSource) => void;
  onCancel: () => void;
}): React.JSX.Element | null {
  const [kind, setKind] = useState<ShareSourceKind>(SHARE_SOURCE_KIND.WINDOW);
  const [picked, setPicked] = useState<string | undefined>(undefined);
  const chosenTile = useRef<HTMLButtonElement>(null);
  const shown = sources?.filter((source) => source.kind === kind);
  const chosen = shown?.find((source) => source.id === picked) ?? shown?.[0];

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
      <PickerBody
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
