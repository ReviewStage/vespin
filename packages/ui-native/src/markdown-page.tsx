// markdown-page.tsx -- a detail page of words: its title in SwiftUI, and the Markdown under it in React Native views hosted inside SwiftUI's scroller.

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
  /** A line under the title: where the thing stands, or what it asks. */
  readonly summary?: string | undefined;
  /** A task's status, drawn as its chip under the title. */
  readonly status?: TaskStatus | undefined;
  readonly words: string;
  /** The task's repository, `owner/name`, whose GitHub pages are its files' chips. */
  readonly repository?: string | null | undefined;
  /** Opens a link or a chip pressed, by the address it was written as, where the app draws it or in Safari. */
  readonly onOpenLink: (address: string) => void;
  /** Whether a person typed the words line by line, whose line breaks are kept. */
  readonly typed?: boolean | undefined;
};

/**
 * A page of a message or a description, in a `Screen` or a split view's
 * detail alike: SwiftUI scrolls it and draws its title, and the words stand
 * in a React Native host as wide as the page and as tall as they are, since
 * SwiftUI has no piece that draws the panel's Markdown.
 */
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
