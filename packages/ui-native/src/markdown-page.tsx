import { VStack } from "@expo/ui/swift-ui";
import { frame } from "@expo/ui/swift-ui/modifiers";
import { View } from "react-native";
import { HostedViews } from "./hosted-views.js";
import { Markdown } from "./markdown.js";
import { PageHeader } from "./page-header.js";
import { SCROLL_BAR, Scroll } from "./scroll.js";
import { SPACE } from "./tokens/space.js";

const WORDS_FRAME = { paddingHorizontal: SPACE.S4, paddingBottom: SPACE.S5 } as const;

type MarkdownPageProps = {
  readonly title: string;
  readonly words: string;
  readonly onOpenLink: (address: string) => void;
};

export function MarkdownPage({ title, words, onOpenLink }: MarkdownPageProps) {
  return (
    <Scroll bar={SCROLL_BAR.APART}>
      <VStack
        alignment="leading"
        spacing={0}
        modifiers={[frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" })]}
      >
        <PageHeader title={title} />
        <HostedViews matchContents={{ vertical: true }}>
          <View style={WORDS_FRAME}>
            <Markdown words={words} onOpenLink={onOpenLink} headings />
          </View>
        </HostedViews>
      </VStack>
    </Scroll>
  );
}
