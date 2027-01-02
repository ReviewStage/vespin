import { HStack, Spacer, VStack } from "@expo/ui/swift-ui";
import {
  accessibilityLabel,
  foregroundStyle,
  lineLimit,
  monospacedDigit,
  padding,
} from "@expo/ui/swift-ui/modifiers";
import { useAccessibilitySize } from "./accessibility.js";
import { type FieldMenu, FilterChip, type ListScopes, ScopeControl, TextMenu } from "./button.js";
import { FadingScroll } from "./fading-scroll.js";
import { font } from "./font.js";
import { Island } from "./island.js";
import { useRowInset } from "./layout-margin.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { SPACE } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

export type ListFilter = {
  readonly label: string;
  readonly set: boolean;
  readonly menu: FieldMenu;
};

export type ListFilters = {
  readonly label: string;
  readonly filters: readonly ListFilter[];
  readonly tally?: string | undefined;
  readonly order?: Omit<ListFilter, "set"> | undefined;
};

function TallyRow({
  tally,
  order,
}: {
  readonly tally: string | undefined;
  readonly order: ListFilters["order"];
}) {
  const colors = useColors();
  const inset = useRowInset();

  return (
    <HStack
      alignment="center"
      modifiers={[padding({ horizontal: inset.margin, bottom: SPACE.S1 })]}
    >
      {tally === undefined ? null : (
        <Text
          modifiers={[
            font({ textStyle: TYPE_ROLE.ROW_LINE }),
            foregroundStyle(colors.TEXT_MUTED),
            monospacedDigit(),
            lineLimit(1),
          ]}
        >
          {tally}
        </Text>
      )}
      <Spacer />
      {order === undefined ? null : <TextMenu label={order.label} menu={order.menu} />}
    </HStack>
  );
}

function FilterRow({ filters }: { readonly filters: ListFilters }) {
  const stacked = useAccessibilitySize();
  const inset = useRowInset();

  const each = filters.filters.map((filter) => (
    <FilterChip key={filter.menu.label} label={filter.label} set={filter.set} menu={filter.menu} />
  ));

  const edge = padding({ horizontal: inset.margin, top: SPACE.S1, bottom: SPACE.S2 });

  const chips = stacked ? (
    <VStack
      alignment="leading"
      spacing={SPACE.S2}
      modifiers={[edge, accessibilityLabel(filters.label)]}
    >
      {each}
    </VStack>
  ) : (
    <FadingScroll modifiers={[accessibilityLabel(filters.label)]}>
      <HStack spacing={SPACE.S2} modifiers={[edge]}>
        {each}
      </HStack>
    </FadingScroll>
  );

  return (
    <>
      {chips}
      {filters.tally === undefined && filters.order === undefined ? null : (
        <TallyRow tally={filters.tally} order={filters.order} />
      )}
    </>
  );
}

export function ListScopeRows({
  scopes,
  narrowing,
  filters,
}: {
  readonly scopes?: ListScopes | undefined;
  readonly narrowing?: ListScopes | undefined;
  readonly filters?: ListFilters | undefined;
}) {
  if (scopes === undefined && narrowing === undefined && filters === undefined) return null;

  return (
    <Island>
      <VStack alignment="leading" spacing={0}>
        {scopes === undefined ? null : <ScopeControl {...scopes} />}
        {narrowing === undefined ? null : <ScopeControl {...narrowing} />}
        {filters === undefined ? null : <FilterRow filters={filters} />}
      </VStack>
    </Island>
  );
}
