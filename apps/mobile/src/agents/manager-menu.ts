import { USAGE_WORDS } from "@repo/features/agent-usage-model";
import type { ListedAgent } from "@repo/features/agent-wire";
import { isChiefOfStaff } from "@repo/features/workspace-managers-model";
import { APP_COMMAND, APP_SHORTCUTS } from "@repo/settings/shortcuts";
import {
  BAR_MENU_GROUP_LAYOUT,
  type BarMenuGroup,
  GLYPH,
  ROW_ACTION_TONE,
  type RowAction,
} from "@repo/ui-native";
import { useRouter } from "expo-router";
import { useHandAgent } from "./handed-agent.js";

const WORDS = {
  SETTINGS: "Settings…",
  PIN: "Pin",
  UNPIN: "Unpin",
  COPY_LINK: APP_SHORTCUTS[APP_COMMAND.COPY_LINK].label,
  STOP: "Stop",
  ARCHIVE: "Archive",
  UNARCHIVE: "Unarchive",
  DELETE: "Permanently delete",
} as const;

export interface ManagerMenuDoors {
  readonly agent: Pick<ListedAgent, "archivedAt" | "managerRole">;
  readonly archived?: boolean | undefined;
  readonly pinned: boolean;
  readonly onSettings: () => void;
  readonly onPin: (() => void) | undefined;
  readonly onUsage?: (() => void) | undefined;
  readonly onCopyLink: (() => void) | undefined;
  readonly onStop: (() => void) | undefined;
  readonly onArchive: (() => void) | undefined;
  readonly onUnarchive: () => void;
  readonly onDelete: (() => void) | undefined;
}

export function managerMenu(doors: ManagerMenuDoors): readonly (readonly RowAction[])[] {
  const { agent, pinned, onPin, onUsage, onCopyLink, onStop, onArchive, onDelete } = doors;
  const archived = doors.archived ?? agent.archivedAt !== undefined;
  const lasting = isChiefOfStaff(agent);
  const tone = ROW_ACTION_TONE.NEUTRAL;

  const standing: readonly RowAction[] = archived
    ? [{ label: WORDS.UNARCHIVE, symbol: GLYPH.UNARCHIVE, tone, onPress: doors.onUnarchive }]
    : lasting || onArchive === undefined
      ? []
      : [{ label: WORDS.ARCHIVE, symbol: GLYPH.ARCHIVE, tone, onPress: onArchive }];

  return [
    [
      { label: WORDS.SETTINGS, symbol: GLYPH.SETTINGS, tone, onPress: doors.onSettings },
      ...(lasting || archived || onPin === undefined
        ? []
        : [
            {
              label: pinned ? WORDS.UNPIN : WORDS.PIN,
              symbol: pinned ? GLYPH.UNPIN : GLYPH.PIN,
              tone,
              onPress: onPin,
            },
          ]),
    ],
    onUsage === undefined
      ? []
      : [
          {
            label: USAGE_WORDS.USAGE,
            symbol: GLYPH.USAGE,
            tone,
            onPress: onUsage,
          },
        ],
    onCopyLink === undefined
      ? []
      : [{ label: WORDS.COPY_LINK, symbol: GLYPH.LINK, tone, onPress: onCopyLink }],
    [
      ...(onStop === undefined
        ? []
        : [
            {
              label: WORDS.STOP,
              symbol: GLYPH.STOP,
              tone,
              onPress: onStop,
            },
          ]),
      ...standing,
    ],
    lasting || onDelete === undefined
      ? []
      : [
          {
            label: WORDS.DELETE,
            symbol: GLYPH.DELETE,
            tone: ROW_ACTION_TONE.DESTRUCTIVE,
            onPress: onDelete,
          },
        ],
  ];
}

export function managerBarGroups(doors: ManagerMenuDoors): readonly BarMenuGroup[] {
  return managerMenu(doors).map((group, at) => ({
    ...(at === 0 && group.length > 1 ? { layout: BAR_MENU_GROUP_LAYOUT.ROW } : undefined),
    items: group.map(({ label, symbol, detail, tone, disabled, onPress }) => ({
      label,
      symbol,
      detail,
      disabled,
      destructive: tone === ROW_ACTION_TONE.DESTRUCTIVE,
      onPress,
    })),
  }));
}

export function useOpenManagerUsage(): (agent: ListedAgent) => void {
  const router = useRouter();
  const handAgent = useHandAgent();

  return (agent) => {
    handAgent(agent);
    router.push({ pathname: "/manager-usage", params: { agent: agent.id } });
  };
}

export const MANAGER_SETTINGS_FOCUS = { INSTRUCTIONS: "instructions" } as const;

type ManagerSettingsFocus = (typeof MANAGER_SETTINGS_FOCUS)[keyof typeof MANAGER_SETTINGS_FOCUS];

export function useOpenManagerSettings(): (
  agent: ListedAgent,
  focus?: ManagerSettingsFocus,
) => void {
  const router = useRouter();
  const handAgent = useHandAgent();

  return (agent, focus) => {
    handAgent(agent);
    router.push({
      pathname: "/manager-settings",
      params: focus === undefined ? { agent: agent.id } : { agent: agent.id, focus },
    });
  };
}
