import { Button, HStack, Image, ScrollView, Spacer, VStack, ZStack } from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  accessibilityHidden,
  accessibilityHint,
  accessibilityLabel,
  accessibilityValue,
  buttonStyle,
  foregroundStyle,
  frame,
  lineLimit,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { FACE_KIND_LOST } from "@repo/features/picture-failure";
import type { ReactNode } from "react";
import { useAccessibilitySize, useScaledSize } from "./accessibility.js";
import { AskNote } from "./ask-note.js";
import { CHIP_MARK, type ChipMark } from "./chip-mark-model.js";
import { font } from "./font.js";
import { GLYPH, type Glyph, glyphImage } from "./glyph.js";
import { replayPrivate } from "./interactions.js";
import {
  Avatar,
  AvatarPhoto,
  FileTypeMark,
  HarnessMark,
  IntegrationMark,
  MANAGER_FACE_SEAT,
  MachineMark,
  ManagerFace,
} from "./marks.js";
import { SCROLL_BAR, Scroll } from "./scroll.js";
import { Text } from "./text.js";
import { toneColor, useColors } from "./tokens/colors.js";
import { GLYPH_GAP, LAYOUT_SIZE, MARK_SIZE, PRESS_SIZE, RADIUS, SPACE } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

const THUMBNAIL = { SIZE: MARK_SIZE.THUMBNAIL, CORNER: RADIUS.M } as const;

const DETACH_MARK = MARK_SIZE.DETACH;

const DETACH_INSET = SPACE.S1;

function detachWords(name: string): string {
  return `Remove ${name}`;
}

export type AttachedPicture = {
  readonly id: string;
  readonly name: string;
  readonly address?: string | undefined;
  readonly video?: string | undefined;
  readonly detail?: string | undefined;
};

const FILE_CHIP_WIDTH = LAYOUT_SIZE.FILE_CHIP_WIDTH;

function ignore() {}

function TextFileChip({
  name,
  detail,
}: {
  readonly name: string;
  readonly detail?: string | undefined;
}) {
  const colors = useColors();

  return (
    <HStack
      spacing={SPACE.S2}
      modifiers={[
        SwiftModifiers.padding({ leading: SPACE.S3, trailing: SPACE.S8 }),
        frame({
          minHeight: THUMBNAIL.SIZE,
          maxHeight: THUMBNAIL.SIZE,
          maxWidth: FILE_CHIP_WIDTH,
          alignment: "leading",
        }),
        SwiftModifiers.background(
          colors.WELL,
          SwiftModifiers.shapes.roundedRectangle({ cornerRadius: THUMBNAIL.CORNER }),
        ),
      ]}
    >
      <Image {...glyphImage(GLYPH.FILE_TEXT)} size={MARK_SIZE.LEAD} color={colors.TEXT_MUTED} />
      <VStack alignment="leading" spacing={0}>
        <Text
          modifiers={[
            font({ textStyle: TYPE_ROLE.ROW_LINE }),
            foregroundStyle(colors.TEXT),
            lineLimit(1),
          ]}
        >
          {name}
        </Text>
        {detail === undefined ? null : (
          <Text
            modifiers={[
              font({ textStyle: TYPE_ROLE.TIME }),
              foregroundStyle(colors.TEXT_MUTED),
              lineLimit(1),
            ]}
          >
            {detail}
          </Text>
        )}
      </VStack>
    </HStack>
  );
}

export function AttachedPictures({
  pictures,
  onDetach,
}: {
  readonly pictures: readonly AttachedPicture[];
  readonly onDetach: (id: string) => void;
}) {
  const colors = useColors();

  if (pictures.length === 0) return null;

  return (
    <ScrollView axes="horizontal" showsIndicators={false}>
      <HStack spacing={SPACE.S2}>
        {pictures.map((picture) => (
          <ZStack
            key={picture.id}
            alignment="topTrailing"
            modifiers={
              picture.address === undefined
                ? []
                : [frame({ width: THUMBNAIL.SIZE, height: THUMBNAIL.SIZE })]
            }
          >
            {picture.address === undefined ? (
              <TextFileChip name={picture.name} detail={picture.detail} />
            ) : (
              <AvatarPhoto
                address={picture.address}
                size={THUMBNAIL.SIZE}
                corner={THUMBNAIL.CORNER}
                kind={FACE_KIND_LOST.ATTACHMENT}
                onFail={ignore}
              />
            )}
            <Button
              onPress={() => onDetach(picture.id)}
              modifiers={[
                buttonStyle("borderedProminent"),
                SwiftModifiers.buttonBorderShape("circle"),
                SwiftModifiers.controlSize("mini"),
                tint(colors.TEXT),
                foregroundStyle(colors.GROUND),
                SwiftModifiers.padding({ top: DETACH_INSET, trailing: DETACH_INSET }),
                accessibilityLabel(detachWords(picture.name)),
              ]}
            >
              <Image {...glyphImage(GLYPH.REMOVE)} size={DETACH_MARK} />
            </Button>
          </ZStack>
        ))}
      </HStack>
    </ScrollView>
  );
}

export type SkillSuggestion = {
  readonly name: string;
  readonly word: string;
  readonly detail: string;
};

const SUGGESTIONS_SHOWN = 4;

const SUGGESTION_HEIGHT = LAYOUT_SIZE.SUGGESTION_ROW;

function SuggestionMark({
  glyph,
  mark,
}: {
  readonly glyph: Glyph;
  readonly mark: ChipMark | undefined;
}) {
  const colors = useColors();
  const size = useScaledSize(MARK_SIZE.GLYPH);
  const square = frame({ width: size, height: size });

  switch (mark?.kind) {
    case CHIP_MARK.FACE:
      return (
        <ZStack modifiers={[square, accessibilityHidden()]}>
          <Avatar name={mark.name} picture={mark.picture} size={size} />
        </ZStack>
      );
    case CHIP_MARK.FILE:
      return <FileTypeMark asset={mark.asset} size={size} />;
    case CHIP_MARK.HARNESS:
      return <HarnessMark provider={mark.harness} size={size} />;
    case CHIP_MARK.MANAGER:
      return (
        <ManagerFace
          face={mark.face}
          size={size}
          working={mark.working}
          seat={MANAGER_FACE_SEAT.WORDS}
        />
      );
    case CHIP_MARK.GLYPH:
      return (
        <Image
          {...glyphImage(mark.glyph)}
          size={size}
          color={toneColor(colors, mark.tone)}
          modifiers={[square, accessibilityHidden()]}
        />
      );
    case CHIP_MARK.MACHINE:
      return <MachineMark glyph={mark.glyph} tone={mark.tone} size={size} />;
    case CHIP_MARK.PROVIDER:
      return <IntegrationMark provider={mark.provider} size={size} ink={colors.TEXT_MUTED} />;
    default:
      return (
        <Image
          {...glyphImage(glyph)}
          size={size}
          color={colors.TEXT_MUTED}
          modifiers={[square, accessibilityHidden()]}
        />
      );
  }
}

function SuggestionRow({
  glyph,
  mark,
  owner,
  heard,
  title,
  detail,
  opens = false,
  onPress,
}: {
  readonly glyph: Glyph;
  readonly mark?: ChipMark | undefined;
  readonly owner?: ChipMark | undefined;
  readonly heard?: string | undefined;
  readonly title: string;
  readonly detail?: string | undefined;
  readonly opens?: boolean | undefined;
  readonly onPress: () => void;
}) {
  const large = useAccessibilitySize();
  const lines = large ? [] : [lineLimit(1)];
  const colors = useColors();

  return (
    <Button
      onPress={onPress}
      modifiers={[
        buttonStyle("plain"),
        accessibilityLabel(title),
        ...(heard === undefined ? [] : [accessibilityValue(heard)]),
      ]}
    >
      <HStack
        spacing={GLYPH_GAP.ROW}
        modifiers={[
          frame({
            minHeight: SUGGESTION_HEIGHT,
            maxWidth: Number.POSITIVE_INFINITY,
            alignment: "leading",
          }),
          SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
        ]}
      >
        <SuggestionMark glyph={glyph} mark={mark} />
        <VStack alignment="leading" spacing={0} modifiers={[replayPrivate()]}>
          <HStack spacing={SPACE.S1}>
            {owner === undefined ? null : <SuggestionMark glyph={GLYPH.PERSON} mark={owner} />}
            <Text
              modifiers={[
                font({ textStyle: TYPE_ROLE.ROW_TITLE, weight: "medium" }),
                foregroundStyle(colors.TEXT),
                ...lines,
              ]}
            >
              {title}
            </Text>
          </HStack>
          {detail === undefined || detail === "" ? null : (
            <Text
              modifiers={[
                font({ textStyle: TYPE_ROLE.ROW_LINE }),
                foregroundStyle(colors.TEXT_MUTED),
                ...lines,
              ]}
            >
              {detail}
            </Text>
          )}
        </VStack>
        {opens ? (
          <>
            <Spacer />
            <Image
              {...glyphImage(GLYPH.DISCLOSURE)}
              color={colors.TEXT_MUTED}
              modifiers={[font({ textStyle: TYPE_ROLE.TIME }), accessibilityHidden()]}
            />
          </>
        ) : null}
      </HStack>
    </Button>
  );
}

const WIDEN_WORDS = "All kinds";

function MentionCrumbRow({ crumb }: { readonly crumb: MentionCrumb }) {
  const colors = useColors();
  const size = useScaledSize(MARK_SIZE.GLYPH);

  return (
    <Button
      onPress={crumb.onBack}
      modifiers={[
        buttonStyle("plain"),
        accessibilityLabel(WIDEN_WORDS),
        accessibilityHint(crumb.name),
      ]}
    >
      <HStack
        spacing={SPACE.S1}
        modifiers={[
          frame({
            minHeight: PRESS_SIZE,
            maxWidth: Number.POSITIVE_INFINITY,
            alignment: "leading",
          }),
          SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
        ]}
      >
        <Image {...glyphImage(GLYPH.BACK)} size={size} color={colors.TEXT_MUTED} />
        <HStack spacing={GLYPH_GAP.REGULAR}>
          <SuggestionMark glyph={crumb.glyph} mark={crumb.mark} />
          <Text
            modifiers={[
              font({ textStyle: TYPE_ROLE.ROW_TITLE, weight: "semibold" }),
              foregroundStyle(colors.TEXT),
            ]}
          >
            {crumb.name}
          </Text>
        </HStack>
      </HStack>
    </Button>
  );
}

export type MentionCrumb = {
  readonly name: string;
  readonly glyph: Glyph;
  readonly mark?: ChipMark | undefined;
  readonly onBack: () => void;
};

export type MentionSuggestion = {
  readonly id: string;
  readonly glyph: Glyph;
  readonly mark?: ChipMark | undefined;
  readonly name: string;
  readonly detail?: string | undefined;
  readonly owner?: ChipMark | undefined;
  readonly heard?: string | undefined;
  readonly opens?: boolean | undefined;
  readonly leading?: boolean | undefined;
};

export type MentionSuggestionGroup = {
  readonly title: string;
  readonly rows: readonly MentionSuggestion[];
};

export function MentionSuggestions({
  groups,
  empty,
  crumb,
  onPick,
}: {
  readonly groups: readonly MentionSuggestionGroup[];
  readonly empty: string | undefined;
  readonly crumb?: MentionCrumb | undefined;
  readonly onPick: (group: string, id: string) => void;
}) {
  const colors = useColors();
  const head = crumb === undefined ? null : <MentionCrumbRow crumb={crumb} />;

  if (groups.length === 0) {
    if (empty === undefined) return head;

    return (
      <VStack alignment="leading" spacing={0}>
        {head}
        <Text
          modifiers={[font({ textStyle: TYPE_ROLE.ROW_LINE }), foregroundStyle(colors.TEXT_MUTED)]}
        >
          {empty}
        </Text>
      </VStack>
    );
  }

  return (
    <VStack alignment="leading" spacing={0}>
      {head}
      <VStack alignment="leading" spacing={SPACE.S1}>
        {groups.map((group) => (
          <VStack key={group.title} alignment="leading" spacing={0}>
            {crumb === undefined ? (
              <Text
                modifiers={[
                  font({ textStyle: TYPE_ROLE.GROUP_HEADER }),
                  foregroundStyle(colors.TEXT_MUTED),
                  SwiftModifiers.accessibilityAddTraits(["isHeader"]),
                ]}
              >
                {group.title}
              </Text>
            ) : null}
            {group.rows.map((row) => (
              <SuggestionRow
                key={row.id}
                glyph={row.glyph}
                mark={row.mark}
                owner={row.owner}
                heard={row.heard}
                title={row.name}
                detail={row.detail}
                opens={row.opens}
                onPress={() => onPick(group.title, row.id)}
              />
            ))}
          </VStack>
        ))}
      </VStack>
    </VStack>
  );
}

export function SkillSuggestions({
  skills,
  empty,
  onPick,
}: {
  readonly skills: readonly SkillSuggestion[];
  readonly empty: string | undefined;
  readonly onPick: (name: string) => void;
}) {
  const colors = useColors();
  const large = useAccessibilitySize();

  if (skills.length === 0) {
    if (empty === undefined) return null;

    return (
      <Text
        modifiers={[font({ textStyle: TYPE_ROLE.ROW_LINE }), foregroundStyle(colors.TEXT_MUTED)]}
      >
        {empty}
      </Text>
    );
  }

  const rows = (
    <VStack alignment="leading" spacing={0}>
      {skills.map((skill) => (
        <SuggestionRow
          key={skill.name}
          glyph={GLYPH.SKILL}
          title={skill.word}
          detail={skill.detail}
          onPress={() => onPick(skill.name)}
        />
      ))}
    </VStack>
  );

  if (large || skills.length <= SUGGESTIONS_SHOWN) return rows;

  return (
    <Scroll
      bar={SCROLL_BAR.APART}
      modifiers={[frame({ height: SUGGESTION_HEIGHT * SUGGESTIONS_SHOWN })]}
    >
      {rows}
    </Scroll>
  );
}

export function HeadNote({ words }: { readonly words: string }) {
  const colors = useColors();

  return (
    <Text
      modifiers={[
        font({ textStyle: TYPE_ROLE.ROW_LINE }),
        foregroundStyle(colors.TEXT_MUTED),
        frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
      ]}
    >
      {words}
    </Text>
  );
}

const EDITING_WORDS = { LINE: "Editing message", CANCEL: "Cancel" } as const;

export function EditingLine({ onCancel }: { readonly onCancel: () => void }) {
  const colors = useColors();
  const glyph = useScaledSize(MARK_SIZE.GLYPH);

  return (
    <HStack spacing={GLYPH_GAP.ROW}>
      <Image {...glyphImage(GLYPH.EDIT_MESSAGE)} size={glyph} color={colors.TEXT_MUTED} />
      <Text
        modifiers={[
          font({ textStyle: TYPE_ROLE.ROW_LINE }),
          foregroundStyle(colors.TEXT_MUTED),
          frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
        ]}
      >
        {EDITING_WORDS.LINE}
      </Text>
      <Button onPress={onCancel} modifiers={[buttonStyle("plain")]}>
        <Text
          modifiers={[
            font({ textStyle: TYPE_ROLE.ROW_LINE, weight: "medium" }),
            foregroundStyle(colors.TEXT_BODY),
            frame({ minHeight: PRESS_SIZE }),
            SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
          ]}
        >
          {EDITING_WORDS.CANCEL}
        </Text>
      </Button>
    </HStack>
  );
}

export type SkillOffered = {
  readonly skills: readonly SkillSuggestion[];
  readonly empty: string | undefined;
  readonly pick: (name: string) => void;
};

export type ComposerHeadParts = {
  readonly lead?: ReactNode | undefined;
  readonly controls?: ReactNode | undefined;
  readonly skills?: SkillOffered | undefined;
  readonly onCancelEdit?: (() => void) | undefined;
  readonly note?: string | undefined;
};

export function composerHead(parts: ComposerHeadParts): ReactNode | undefined {
  const { lead, controls, skills, onCancelEdit, note } = parts;

  const empty =
    lead === undefined &&
    controls === undefined &&
    skills === undefined &&
    onCancelEdit === undefined &&
    note === undefined;

  if (empty) return undefined;

  return (
    <>
      {lead}
      {controls}
      {skills === undefined ? null : (
        <SkillSuggestions skills={skills.skills} empty={skills.empty} onPick={skills.pick} />
      )}
      {onCancelEdit === undefined ? null : <EditingLine onCancel={onCancelEdit} />}
      {note === undefined ? null : <AskNote words={note} />}
    </>
  );
}
