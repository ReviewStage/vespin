import { HStack, VStack } from "@expo/ui/swift-ui";
import {
  accessibilityAddTraits,
  foregroundStyle,
  layoutPriority,
  padding,
} from "@expo/ui/swift-ui/modifiers";
import type { TaskPriority, TaskStatus } from "@repo/features/task-wire";
import { useAccessibilitySize } from "./accessibility.js";
import { FieldChip, type FieldMenu, FollowingChip, PriorityChip, StatusChip } from "./button.js";
import { font } from "./font.js";
import type { Face } from "./marks.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

type PageHeaderProps = {
  readonly title: string;
  readonly summary?: string | undefined;
  readonly byline?: string | undefined;
  readonly status?: TaskStatus | undefined;
  readonly priority?: TaskPriority | undefined;
  readonly assignee?: (Face & { readonly nobody: boolean }) | undefined;
  readonly following?: PageFollowing | undefined;
  readonly menus?: StandingMenus | undefined;
};

export type StandingMenus = {
  readonly status?: FieldMenu | undefined;
  readonly priority?: FieldMenu | undefined;
  readonly assignee?: FieldMenu | undefined;
};

const CHIP_GAP = SPACE.S2;

export type PageFollowing = {
  readonly label: string;
  readonly faces: readonly Face[];
  readonly more: number;
  readonly hint: string;
  readonly heard: string;
  readonly onPress: () => void;
};

export function PageHeader(props: PageHeaderProps) {
  const { title, summary, byline, status, priority, assignee, following, menus } = props;
  const colors = useColors();

  const fields = status !== undefined || priority !== undefined;

  const stacked = useAccessibilitySize();

  const fieldChips = (
    <>
      {status === undefined ? null : <StatusChip status={status} menu={menus?.status} />}
      {priority === undefined ? null : <PriorityChip priority={priority} menu={menus?.priority} />}
    </>
  );

  const assigneeChip =
    assignee === undefined ? null : (
      <HStack modifiers={[layoutPriority(-1)]}>
        {assignee.nobody ? (
          <FieldChip label={assignee.name} nobody menu={menus?.assignee} />
        ) : (
          <FieldChip label={assignee.name} face={assignee} menu={menus?.assignee} />
        )}
      </HStack>
    );

  const followingChip = following === undefined ? null : <FollowingChip {...following} />;

  const people = assignee !== undefined || following !== undefined;

  return (
    <VStack
      alignment="leading"
      spacing={SPACE_OFF_GRID.S2_5}
      modifiers={[padding({ horizontal: SPACE.S4, top: SPACE.S1, bottom: SPACE_OFF_GRID.S2_5 })]}
    >
      <Text
        modifiers={[
          font({ textStyle: TYPE_ROLE.PAGE_HEADING, weight: "semibold" }),
          foregroundStyle(colors.TEXT),
          accessibilityAddTraits(["isHeader"]),
        ]}
      >
        {title}
      </Text>
      {stacked ? (
        <VStack alignment="leading" spacing={CHIP_GAP}>
          {fieldChips}
          {assigneeChip}
          {followingChip}
        </VStack>
      ) : (
        <>
          {fields ? <HStack spacing={CHIP_GAP}>{fieldChips}</HStack> : null}
          {people ? (
            <HStack spacing={CHIP_GAP}>
              {assigneeChip}
              {followingChip}
            </HStack>
          ) : null}
        </>
      )}
      {summary === undefined ? null : (
        <Text
          modifiers={[font({ textStyle: TYPE_ROLE.ROW_TITLE }), foregroundStyle(colors.TEXT_BODY)]}
        >
          {summary}
        </Text>
      )}
      {byline === undefined ? null : (
        <Text
          modifiers={[font({ textStyle: TYPE_ROLE.ROW_LINE }), foregroundStyle(colors.TEXT_MUTED)]}
        >
          {byline}
        </Text>
      )}
    </VStack>
  );
}
