import { Fragment, type ReactNode, type Ref, useMemo } from "react";
import { ChevronDownIcon, CommentAddIcon } from "../../icons/lucide-glyphs.js";
import { joinRefs } from "../../join-refs.js";
import type { ShortcutKeys } from "../../shortcut-keys.js";
import { Button, IconButton } from "../button/button.js";
import { dropBelowStart, useMenu } from "../menu/menu.js";
import { MENU_SURFACE_FLOW, MenuSurface } from "../menu/menu-surface.js";
import { ROVING_ORIENTATION, useRovingKeys } from "../roving-keys/roving-keys.js";
import { SEPARATOR_ORIENTATION, Separator } from "../separator/separator.js";
import { Tooltip } from "../tooltip/hint.js";
import { TurnIntoMenu } from "../turn-into-menu/turn-into-menu.js";
import {
  type WritingChoice,
  WritingGlyph,
  type WritingGlyphName,
} from "../writing-glyph/writing-glyph.js";

const FORMAT_TOOLBAR_WORDS = {
  GROUP: "Formatting",
  TURN_INTO: "Turn into",
  COMMENT: "Comment",
} as const;

interface Press {
  readonly key: string;
  readonly draw: () => ReactNode;
}

export interface FormatToolbarTurnInto<Block extends WritingGlyphName> {
  readonly groups: readonly (readonly WritingChoice<Block>[])[];
  readonly current: Block | undefined;
  readonly onTurn: (block: Block) => void;
}

export interface FormatToolbarComment {
  readonly keys: ShortcutKeys;
  readonly onComment: () => void;
}

export interface FormatToolbarQuote {
  readonly choice: WritingChoice;
  readonly pressed: boolean;
  readonly onToggle: () => void;
}

function GlyphPress({
  choice: { action, label, keys },
  pressed,
  onPress,
}: {
  choice: WritingChoice;
  pressed: boolean;
  onPress: () => void;
}): React.JSX.Element {
  return (
    <Tooltip label={label} keys={keys} fixedCopy>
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

function TurnIntoPress<Block extends WritingGlyphName>({
  turnInto,
}: {
  turnInto: FormatToolbarTurnInto<Block>;
}): React.JSX.Element {
  const menu = useMenu(true);

  const block = turnInto.groups.flat().find((each) => each.action === turnInto.current)?.label;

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
          groups={turnInto.groups}
          current={turnInto.current}
          onTurn={turnInto.onTurn}
          onClose={menu.close}
        />
      )}
    </>
  );
}

interface FormatToolbarProps<Mark extends WritingGlyphName, Block extends WritingGlyphName> {
  choices: readonly WritingChoice<Mark>[];
  link: WritingChoice<Mark>;
  marks: readonly Mark[];
  onMark: (mark: Mark) => void;
  quote?: FormatToolbarQuote | undefined;
  turnInto?: FormatToolbarTurnInto<Block> | undefined;
  comment?: FormatToolbarComment | undefined;
}

function pressGroups<Mark extends WritingGlyphName, Block extends WritingGlyphName>(
  props: FormatToolbarProps<Mark, Block>,
): Press[][] {
  const { quote, turnInto, comment } = props;

  const quoting: Press[] =
    quote === undefined
      ? []
      : [
          {
            key: quote.choice.action,
            draw: () => (
              <GlyphPress choice={quote.choice} pressed={quote.pressed} onPress={quote.onToggle} />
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

  const commenting: Press[] =
    comment === undefined
      ? []
      : [
          {
            key: FORMAT_TOOLBAR_WORDS.COMMENT,
            draw: () => (
              <Tooltip label={FORMAT_TOOLBAR_WORDS.COMMENT} keys={comment.keys} fixedCopy>
                <Button roving keepFocus icon={<CommentAddIcon />} onClick={comment.onComment}>
                  {FORMAT_TOOLBAR_WORDS.COMMENT}
                </Button>
              </Tooltip>
            ),
          },
        ];

  const markPress = (choice: WritingChoice<Mark>): Press => ({
    key: choice.action,
    draw: () => (
      <GlyphPress
        choice={choice}
        pressed={props.marks.includes(choice.action)}
        onPress={() => props.onMark(choice.action)}
      />
    ),
  });

  return [
    turn,
    props.choices.map(markPress),
    [markPress(props.link), ...quoting],
    commenting,
  ].filter((group) => group.length > 0);
}

export function FormatToolbar<Mark extends WritingGlyphName, Block extends WritingGlyphName>({
  ref,
  ...props
}: FormatToolbarProps<Mark, Block> & {
  ref?: Ref<HTMLDivElement> | undefined;
}): React.JSX.Element {
  const roving = useRovingKeys<HTMLDivElement>({ orientation: ROVING_ORIENTATION.HORIZONTAL });
  const box = useMemo(() => joinRefs(ref, roving.ref), [ref, roving.ref]);
  const groups = pressGroups(props);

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
