import { Host, VStack } from "@expo/ui/swift-ui";
import { layoutPriority, padding } from "@expo/ui/swift-ui/modifiers";
import type { ReactNode, Ref } from "react";
import { StyleSheet, View } from "react-native";
import type { CaretAtWord } from "./caret-at-word.js";
import {
  type MentionCrumb,
  type MentionSuggestionGroup,
  MentionSuggestions,
} from "./composer-head.js";
import { DocumentField, type DocumentFieldHandle, type DocumentMedia } from "./document-field.js";
import {
  BAR_EDGE,
  BAR_GLASS,
  BAR_MARGIN,
  BarHead,
  GlassBar,
  GlassDock,
  useDockKeyboard,
  useDockRoom,
} from "./glass-bar.js";
import { ProblemLine } from "./problem-line.js";
import { useColors } from "./tokens/colors.js";
import { SPACE, SPACE_OFF_GRID } from "./tokens/space.js";

export interface DocumentPageMentions {
  readonly groups: readonly MentionSuggestionGroup[];
  readonly empty: string | undefined;
  readonly crumb?: MentionCrumb | undefined;
  readonly onPick: (group: string, id: string) => void;
}

interface DocumentPageProps {
  readonly ref?: Ref<DocumentFieldHandle> | undefined;
  readonly value: string;
  readonly onChange: (markdown: string) => void;
  readonly placeholder: string;
  readonly editable?: boolean | undefined;
  readonly repository?: string | null | undefined;
  readonly problem?: string | undefined;
  readonly onAtWord?: ((word: CaretAtWord | undefined) => void) | undefined;
  readonly mentions?: DocumentPageMentions | undefined;
  readonly media?: DocumentMedia | undefined;
  readonly testID?: string | undefined;
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  field: { flex: 1, marginHorizontal: SPACE.S4 },
  problem: { paddingHorizontal: SPACE.S4, paddingTop: SPACE_OFF_GRID.S2_5 },
});

function PageWords({
  field,
  ...props
}: Omit<DocumentPageProps, "ref"> & { readonly field: Ref<DocumentFieldHandle> | undefined }) {
  const colors = useColors();
  const keyboard = useDockKeyboard();
  const room = useDockRoom();
  const foot = props.mentions === undefined ? 0 : keyboard + room;

  return (
    <View style={[styles.page, { backgroundColor: colors.GROUND }]}>
      {props.problem === undefined ? null : (
        <Host matchContents={{ vertical: true }} style={styles.problem}>
          <ProblemLine text={props.problem} />
        </Host>
      )}
      <DocumentField
        ref={field}
        value={props.value}
        onChange={props.onChange}
        repository={props.repository}
        placeholder={props.placeholder}
        editable={props.editable}
        onAtWord={props.onAtWord}
        media={props.media}
        style={[styles.field, { marginBottom: foot }]}
        testID={props.testID}
      />
    </View>
  );
}

export function DocumentPage({ ref, ...props }: DocumentPageProps) {
  return (
    <MentionDock mentions={props.mentions}>
      <PageWords field={ref} {...props} />
    </MentionDock>
  );
}

export function MentionDock({
  mentions,
  children,
}: {
  readonly mentions: DocumentPageMentions | undefined;
  readonly children: ReactNode;
}) {
  const bar =
    mentions === undefined ? null : (
      <GlassBar>
        <BarHead>
          <MentionSuggestions
            groups={mentions.groups}
            empty={mentions.empty}
            crumb={mentions.crumb}
            onPick={mentions.onPick}
          />
        </BarHead>
      </GlassBar>
    );

  return <GlassDock bar={bar}>{children}</GlassDock>;
}

export function MentionFoot({
  mentions,
  children,
}: {
  readonly mentions: DocumentPageMentions | undefined;
  readonly children: ReactNode;
}) {
  return (
    <VStack spacing={0}>
      {children}
      {mentions === undefined ? null : (
        <VStack
          alignment="leading"
          modifiers={[
            padding({ all: BAR_EDGE }),
            ...BAR_GLASS,
            padding({ horizontal: BAR_MARGIN, bottom: SPACE_OFF_GRID.S2_5 }),
            layoutPriority(1),
          ]}
        >
          <BarHead>
            <MentionSuggestions
              groups={mentions.groups}
              empty={mentions.empty}
              crumb={mentions.crumb}
              onPick={mentions.onPick}
            />
          </BarHead>
        </VStack>
      )}
    </VStack>
  );
}
