import {
  APP_COMMAND,
  SHORTCUT_KEY,
  type ShortcutChord,
  WRITING_BLOCK,
  WRITING_MARK,
  WRITING_SHORTCUTS,
  type WritingBlock,
  type WritingMark,
  type WritingShortcut,
} from "@repo/settings/shortcuts";
import { Fragment, type ReactNode, type Ref, useMemo } from "react";
import { ChevronDownIcon, CommentAddIcon } from "../../icons/lucide-glyphs.js";
import { joinRefs } from "../../join-refs.js";
import { Button, IconButton } from "../button/button.js";
import { dropBelowStart, useMenu } from "../menu/menu.js";
import { MENU_SURFACE_FLOW, MenuSurface } from "../menu/menu-surface.js";
import { ROVING_ORIENTATION, useRovingKeys } from "../roving-keys/roving-keys.js";
import { SEPARATOR_ORIENTATION, Separator } from "../separator/separator.js";
import { Tooltip } from "../tooltip/hint.js";
import { TurnIntoMenu } from "../turn-into-menu/turn-into-menu.js";
import { WritingGlyph } from "../writing-glyph/writing-glyph.js";

const FORMAT_TOOLBAR_WORDS = {
  GROUP: "Formatting",
  TURN_INTO: "Turn into",
  COMMENT: "Comment",
} as const;

const LOOK_MARKS: readonly WritingMark[] = [
  WRITING_MARK.BOLD,
  WRITING_MARK.ITALIC,
  WRITING_MARK.STRIKE,
  WRITING_MARK.CODE,
];

const LINK_CHORD: ShortcutChord = { key: SHORTCUT_KEY.K };

interface Press {
  readonly key: string;
  readonly draw: () => ReactNode;
}

export interface FormatToolbarTurnInto {
  readonly current: WritingBlock | undefined;
  readonly onTurn: (block: WritingBlock) => void;
}

export interface FormatToolbarQuote {
  readonly pressed: boolean;
  readonly onToggle: () => void;
}

function markChord(mark: WritingMark): ShortcutChord | undefined {
  const shortcut: WritingShortcut = WRITING_SHORTCUTS[mark];

  return mark === WRITING_MARK.LINK ? LINK_CHORD : shortcut.chord;
}

function GlyphPress({
  action,
  chord,
  pressed,
  onPress,
}: {
  action: WritingMark | typeof WRITING_BLOCK.QUOTE;
  chord: ShortcutChord | undefined;
  pressed: boolean;
  onPress: () => void;
}): React.JSX.Element {
  const { label } = WRITING_SHORTCUTS[action];

  return (
    <Tooltip label={label} chord={chord} fixedCopy>
      <IconButton
        roving
        keepFocus
        icon={<WritingGlyph action={action} />}
        label={label}
        pressed={pressed}
        onClick={onPress}
      />
    </Tooltip>
  );
}

function TurnIntoPress({ turnInto }: { turnInto: FormatToolbarTurnInto }): React.JSX.Element {
  const menu = useMenu(true);

  const block =
    turnInto.current === undefined ? undefined : WRITING_SHORTCUTS[turnInto.current].label;

  return (
    <>
      <Tooltip label={FORMAT_TOOLBAR_WORDS.TURN_INTO} fixedCopy>
        <Button
          roving
          keepFocus
          label={block === undefined ? undefined : `${FORMAT_TOOLBAR_WORDS.TURN_INTO} ${block}`}
          trailing={<ChevronDownIcon />}
          {...menu.trigger(dropBelowStart)}
        >
          {block ?? FORMAT_TOOLBAR_WORDS.TURN_INTO}
        </Button>
      </Tooltip>
      {menu.drawn === undefined ? null : (
        <TurnIntoMenu
          menu={menu.drawn}
          current={turnInto.current}
          onTurn={turnInto.onTurn}
          onClose={menu.close}
        />
      )}
    </>
  );
}

function pressGroups(props: {
  marks: readonly WritingMark[];
  onMark: (mark: WritingMark) => void;
  quote?: FormatToolbarQuote | undefined;
  turnInto?: FormatToolbarTurnInto | undefined;
  onComment?: (() => void) | undefined;
}): Press[][] {
  const { quote, turnInto, onComment } = props;

  const quoting: Press[] =
    quote === undefined
      ? []
      : [
          {
            key: WRITING_BLOCK.QUOTE,
            draw: () => (
              <GlyphPress
                action={WRITING_BLOCK.QUOTE}
                chord={WRITING_SHORTCUTS[WRITING_BLOCK.QUOTE].chord}
                pressed={quote.pressed}
                onPress={quote.onToggle}
              />
            ),
          },
        ];

  const turn: Press[] =
    turnInto === undefined
      ? []
      : [
          {
            key: FORMAT_TOOLBAR_WORDS.TURN_INTO,
            draw: () => <TurnIntoPress turnInto={turnInto} />,
          },
        ];

  const comment: Press[] =
    onComment === undefined
      ? []
      : [
          {
            key: FORMAT_TOOLBAR_WORDS.COMMENT,
            draw: () => (
              <Tooltip
                label={FORMAT_TOOLBAR_WORDS.COMMENT}
                command={APP_COMMAND.COMMENT_ON_SELECTION}
                fixedCopy
              >
                <Button roving keepFocus icon={<CommentAddIcon />} onClick={onComment}>
                  {FORMAT_TOOLBAR_WORDS.COMMENT}
                </Button>
              </Tooltip>
            ),
          },
        ];

  const markPress = (mark: WritingMark): Press => ({
    key: mark,
    draw: () => (
      <GlyphPress
        action={mark}
        chord={markChord(mark)}
        pressed={props.marks.includes(mark)}
        onPress={() => props.onMark(mark)}
      />
    ),
  });

  return [
    turn,
    LOOK_MARKS.map(markPress),
    [markPress(WRITING_MARK.LINK), ...quoting],
    comment,
  ].filter((group) => group.length > 0);
}

export function FormatToolbar({
  marks,
  onMark,
  quote,
  turnInto,
  onComment,
  ref,
}: {
  marks: readonly WritingMark[];
  onMark: (mark: WritingMark) => void;
  quote?: FormatToolbarQuote | undefined;
  turnInto?: FormatToolbarTurnInto | undefined;
  onComment?: (() => void) | undefined;
  ref?: Ref<HTMLDivElement> | undefined;
}): React.JSX.Element {
  const roving = useRovingKeys<HTMLDivElement>({ orientation: ROVING_ORIENTATION.HORIZONTAL });
  const box = useMemo(() => joinRefs(ref, roving.ref), [ref, roving.ref]);
  const groups = pressGroups({ marks, onMark, quote, turnInto, onComment });

  return (
    <MenuSurface
      {...roving}
      ref={box}
      className="ui-format-toolbar"
      flow={MENU_SURFACE_FLOW.TOOLBAR}
      role="toolbar"
      aria-label={FORMAT_TOOLBAR_WORDS.GROUP}
    >
      {groups.map((group, groupAt) => (
        <Fragment key={group[0]?.key}>
          {groupAt === 0 ? null : <Separator orientation={SEPARATOR_ORIENTATION.VERTICAL} />}
          {group.map((press) => (
            <Fragment key={press.key}>{press.draw()}</Fragment>
          ))}
        </Fragment>
      ))}
    </MenuSurface>
  );
}
