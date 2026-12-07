import { VStack } from "@expo/ui/swift-ui";
import { frame } from "@expo/ui/swift-ui/modifiers";
import type { TaskStatus } from "@repo/features/task-wire";
import { View } from "react-native";
import { HostedViews } from "./hosted-views.js";
import { Markdown } from "./markdown.js";
import { PageHeader } from "./page-header.js";
import { SCROLL_BAR, Scroll } from "./scroll.js";
import { SPACE } from "./tokens/space.js";

const WORDS_FRAME = { paddingHorizontal: SPACE.EDGE, paddingBottom: SPACE.PAGE } as const;

type MarkdownPageProps = {
  readonly title: string;
  readonly summary?: string | undefined;
  readonly status?: TaskStatus | undefined;
  readonly words: string;
  readonly repository?: string | null | undefined;
  readonly onOpenLink: (address: string) => void;
  readonly typed?: boolean | undefined;
};

export function MarkdownPage({
  title,
  summary,
  status,
  words,
  repository,
  onOpenLink,
  typed,
}: MarkdownPageProps) {
  return (
    <Scroll bar={SCROLL_BAR.APART}>
      <VStack
        alignment="leading"
        spacing={0}
        modifiers={[frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" })]}
      >
        <PageHeader title={title} summary={summary} status={status} />
        <HostedViews matchContents={{ vertical: true }}>
          <View style={WORDS_FRAME}>
            <Markdown
              words={words}
              repository={repository}
              onOpenLink={onOpenLink}
              typed={typed}
              headings
            />
          </View>
        </HostedViews>
      </VStack>
    </Scroll>
  );
}
