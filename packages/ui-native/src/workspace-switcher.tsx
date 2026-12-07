import {
  Circle,
  Host,
  HStack,
  Image,
  Menu,
  Section,
  Spacer,
  Button as SwiftUIButton,
  Toggle,
  ZStack,
} from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  accessibilityAddTraits,
  accessibilityHidden,
  accessibilityIdentifier,
  accessibilityLabel,
  buttonStyle,
  foregroundStyle,
  frame,
  labelStyle,
  lineLimit,
  listRowBackground,
  listRowSeparator,
  menuIndicator,
  menuStyle,
  offset,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { identityLetter, WORKSPACE_SWITCHER_WORDS } from "@repo/features/workspace-tile";
import { memo } from "react";
import { useColorScheme } from "react-native";
import { useAccessibilitySize, useScaledSize } from "./accessibility.js";
import { font } from "./font.js";
import { GLYPH, type Glyph, glyphImage, letterTileGlyph } from "./glyph.js";
import { actContent, menuActContent } from "./glyph-label.js";
import type { MenuPhotoFile } from "./row-menu-model.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { GLYPH_GAP, LAYOUT_SIZE, LEAD_COLUMN, MARK_SIZE, SPACE_OFF_GRID } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";
import { type SwitcherWorkspace, WorkspaceTile } from "./workspace-tile.js";
import { tileHue } from "./workspace-tile-model.js";

const SIDEBAR_TILE = LEAD_COLUMN.SIDEBAR;

const NAME_MAX_WIDTH = LAYOUT_SIZE.NAME_MAX_WIDTH;

const NAME_LINES = { STANDARD: 1, ACCESSIBILITY: 2 } as const;

const CHEVRON_SIZE = MARK_SIZE.SWITCHER_CHEVRON;

export const SWITCHER_LOOK = {
  NAMED: "named",
  TILE: "tile",
} as const;

export type SwitcherLook = (typeof SWITCHER_LOOK)[keyof typeof SWITCHER_LOOK];

const WAITING_RING = 1.5;

const WAITING_OUT = MARK_SIZE.WAITING_OUT;

const SWITCHER_ID = "workspace-switcher";

export type SwitcherAccount = {
  readonly name: string;
  readonly signedInAs?: string | undefined;
  readonly picture?: string | undefined;
  readonly menuPhoto?: MenuPhotoFile | undefined;
  readonly onPress: () => void;
};

export const SWITCHER_SETTINGS = "Settings";

export type SwitcherAction = {
  readonly label: string;
  readonly symbol: Glyph;
  readonly onPress: () => void;
};

type WorkspaceSwitcherProps = {
  readonly workspaces: readonly SwitcherWorkspace[];
  readonly chosen: SwitcherWorkspace;
  readonly onChoose: (id: string) => void;
  readonly account?: SwitcherAccount | undefined;
  readonly actions: readonly SwitcherAction[];
  readonly look?: SwitcherLook | undefined;
  readonly tileSize?: number | undefined;
  readonly waitingElsewhere?: boolean | undefined;
};

export function switcherHeard(chosen: SwitcherWorkspace, waitingElsewhere: boolean): string {
  return [
    `Workspace: ${chosen.name}`,
    chosen.line,
    waitingElsewhere ? WORKSPACE_SWITCHER_WORDS.WAITING_ELSEWHERE : undefined,
  ]
    .filter((part) => part !== undefined)
    .join(", ");
}

function MarkedTile({
  workspace,
  size,
  marked,
}: {
  readonly workspace: SwitcherWorkspace;
  readonly size: number;
  readonly marked: boolean;
}) {
  const colors = useColors();
  const dot = useScaledSize(MARK_SIZE.DOT);

  if (!marked) return <WorkspaceTile workspace={workspace} size={size} />;

  const disc = dot + WAITING_RING * 2;

  return (
    <ZStack
      alignment="topTrailing"
      modifiers={[frame({ width: size, height: size }), accessibilityHidden()]}
    >
      <WorkspaceTile workspace={workspace} size={size} />
      <ZStack
        modifiers={[
          frame({ width: disc, height: disc }),
          offset({ x: WAITING_OUT, y: -WAITING_OUT }),
        ]}
      >
        <Circle modifiers={[foregroundStyle(colors.GROUND)]} />
        <Circle
          modifiers={[frame({ width: dot, height: dot }), foregroundStyle(colors.ATTENTION)]}
        />
      </ZStack>
    </ZStack>
  );
}

export function switcherLetterGlyph(workspace: SwitcherWorkspace): Glyph {
  return letterTileGlyph(identityLetter(workspace.name));
}

function workspaceChoice(workspace: SwitcherWorkspace, dark: boolean) {
  return menuActContent(
    workspace.name,
    workspace.menuPhotoComing === true ? undefined : switcherLetterGlyph(workspace),
    workspace.line,
    tileHue(workspace.id, dark),
    workspace.menuPhoto,
  );
}

function SwitcherFace({
  chosen,
  look,
  tileSize,
  marked,
}: {
  readonly chosen: SwitcherWorkspace;
  readonly look: SwitcherLook;
  readonly tileSize: number;
  readonly marked: boolean;
}) {
  const colors = useColors();
  const tile = useScaledSize(SIDEBAR_TILE.mark);
  const column = useScaledSize(SIDEBAR_TILE.width);
  const chevron = useScaledSize(CHEVRON_SIZE);
  const nameWidth = useScaledSize(NAME_MAX_WIDTH);
  const stacked = useAccessibilitySize();

  if (look === SWITCHER_LOOK.TILE) {
    return <MarkedTile workspace={chosen} size={tileSize} marked={marked} />;
  }

  return (
    <HStack
      spacing={GLYPH_GAP.REGULAR}
      modifiers={[SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle())]}
    >
      <HStack spacing={SPACE_OFF_GRID.S2_5}>
        <HStack modifiers={[frame({ width: column })]}>
          <MarkedTile workspace={chosen} size={tile} marked={marked} />
        </HStack>
        <Text
          modifiers={[
            font({ textStyle: TYPE_ROLE.SIDEBAR_TITLE, weight: "semibold" }),
            foregroundStyle(colors.TEXT),
            lineLimit(stacked ? NAME_LINES.ACCESSIBILITY : NAME_LINES.STANDARD),
            frame({ maxWidth: nameWidth, alignment: "leading" }),
          ]}
        >
          {chosen.name}
        </Text>
      </HStack>
      <Image
        {...glyphImage(GLYPH.UNFOLDED)}
        size={chevron}
        color={colors.TEXT_BODY}
        modifiers={[accessibilityHidden()]}
      />
    </HStack>
  );
}

export const WorkspaceSwitcherItem = memo(function WorkspaceSwitcherItem(
  props: WorkspaceSwitcherProps,
) {
  const {
    workspaces,
    chosen,
    onChoose,
    account,
    actions,
    look = SWITCHER_LOOK.NAMED,
    tileSize = MARK_SIZE.BAR_FACE,
    waitingElsewhere = false,
  } = props;

  const dark = useColorScheme() === "dark";

  return (
    <Menu
      label={
        <SwitcherFace chosen={chosen} look={look} tileSize={tileSize} marked={waitingElsewhere} />
      }
      modifiers={[
        menuStyle("button"),
        buttonStyle("plain"),
        menuIndicator("hidden"),
        accessibilityLabel(switcherHeard(chosen, waitingElsewhere)),
        accessibilityIdentifier(SWITCHER_ID),
      ]}
    >
      <Section>
        {workspaces.map((workspace) => (
          <Toggle
            key={workspace.id}
            {...workspaceChoice(workspace, dark)}
            isOn={workspace.id === chosen.id}
            onIsOnChange={() => onChoose(workspace.id)}
          />
        ))}
      </Section>
      {actions.length === 0 ? null : (
        <Section>
          {actions.map((action) => (
            <SwiftUIButton
              key={action.label}
              {...actContent(action.label, action.symbol)}
              onPress={action.onPress}
            />
          ))}
        </Section>
      )}
      {account === undefined ? null : (
        <Section {...(account.signedInAs === undefined ? {} : { title: account.signedInAs })}>
          <SwiftUIButton
            {...menuActContent(
              SWITCHER_SETTINGS,
              GLYPH.SETTINGS,
              undefined,
              undefined,
              account.menuPhoto,
            )}
            onPress={account.onPress}
          />
        </Section>
      )}
    </Menu>
  );
});

export const WorkspaceSwitcher = memo(function WorkspaceSwitcher(props: WorkspaceSwitcherProps) {
  return (
    <Host matchContents>
      <WorkspaceSwitcherItem {...props} look={SWITCHER_LOOK.TILE} />
    </Host>
  );
});

export const WorkspaceTitleLead = memo(function WorkspaceTitleLead({
  title,
  switcher,
}: {
  readonly title: string;
  readonly switcher: WorkspaceSwitcherProps | undefined;
}) {
  const colors = useColors();

  return (
    <Host matchContents>
      <HStack spacing={LAYOUT_SIZE.BAR_LEAD.GAP}>
        {switcher === undefined ? null : (
          <WorkspaceSwitcherItem {...switcher} look={SWITCHER_LOOK.TILE} />
        )}
        <Text
          modifiers={[
            font({ textStyle: TYPE_ROLE.BAR_TITLE, weight: "bold" }),
            foregroundStyle(colors.TEXT),
            lineLimit(1),
            accessibilityAddTraits(["isHeader"]),
          ]}
        >
          {title}
        </Text>
      </HStack>
    </Host>
  );
});

export const WorkspaceSwitcherRow = memo(function WorkspaceSwitcherRow({
  compose,
  ...props
}: WorkspaceSwitcherProps & {
  readonly compose?: SwitcherAction | undefined;
}) {
  const colors = useColors();

  return (
    <HStack modifiers={[listRowBackground("clear"), listRowSeparator("hidden")]}>
      <WorkspaceSwitcherItem {...props} look={SWITCHER_LOOK.NAMED} />
      <Spacer />
      {compose === undefined ? null : (
        <SwiftUIButton
          {...actContent(compose.label, compose.symbol)}
          onPress={compose.onPress}
          modifiers={[labelStyle("iconOnly"), buttonStyle("borderless"), tint(colors.ACCENT)]}
        />
      )}
    </HStack>
  );
});

export function newWorkspaceAction(onPress: () => void): SwitcherAction {
  return { label: WORKSPACE_SWITCHER_WORDS.NEW_WORKSPACE, symbol: GLYPH.ADD, onPress };
}

export function workspaceSettingsAction(onPress: () => void): SwitcherAction {
  return { label: WORKSPACE_SWITCHER_WORDS.WORKSPACE_SETTINGS, symbol: GLYPH.SETTINGS, onPress };
}

export function adminAction(onPress: () => void): SwitcherAction {
  return { label: WORKSPACE_SWITCHER_WORDS.ADMIN, symbol: GLYPH.ADMIN, onPress };
}
