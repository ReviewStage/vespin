import path from "node:path";

import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import { REPOSITORY_ROOT } from "../shared/repository-path.ts";
import { noInlineHostInListRule } from "./no-inline-host-in-list.ts";

const at = (file: string) => path.join(REPOSITORY_ROOT, file);

const SCREEN_FILE = at("apps/mobile/src/screens/example-screen.tsx");
const NATIVE_FILE = at("packages/ui-native/src/example.tsx");
const TRANSCRIPT_FILE = at("packages/ui-native/src/transcript.tsx");
const WARMUP_FILE = at("packages/ui-native/src/transcript-warmup.tsx");
const CHAT_ASK_FILE = at("apps/mobile/src/agents/use-chat-ask-drawing.tsx");
const GLASS_BAR_FILE = at("packages/ui-native/src/glass-bar.tsx");

const HOST = 'import { Host } from "@expo/ui/swift-ui";\n';
const INLINE_HOST = 'import { InlineHost } from "@repo/ui-native";\n';
const ROW_HOST = 'import { RowHost } from "./row-host.js";\n';

const CHAT_ASK =
  "function useChatAskDrawing() {\n  const chatAsk = useCallback(() => <RowHost>{card}</RowHost>, []);\n}";

const ASK_IN_CALL_PLACE =
  "function AskInCallPlace({ children }) { return <View><RowHost>{children}</RowHost></View>; }";

const EMPTY_LIST =
  "function AgentTranscript() { return <FlashList renderItem={renderItem} ListEmptyComponent={rows ? undefined : <InlineHost><EmptyState /></InlineHost>} />; }";

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester({
  languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
});

const hostInList = (name: string) => [{ messageId: "hostInList" as const, data: { name } }];

tester.run("no-inline-host-in-list", noInlineHostInListRule, {
  valid: [
    {
      name: "a host around a screen",
      code: `${INLINE_HOST}function ExampleScreen() { return <InlineHost><Scopes /></InlineHost>; }`,
      filename: SCREEN_FILE,
    },
    {
      name: "a host beside a list",
      code: `${HOST}function Row() { return <View />; }\nfunction Example() { return <><Host><Bar /></Host><FlashList renderItem={() => <Row />} /></>; }`,
      filename: NATIVE_FILE,
    },
    {
      name: "a Host from another module",
      code: 'import { Host } from "./host.js";\nfunction ExampleRow() { return <Host />; }',
      filename: NATIVE_FILE,
    },
    {
      name: "a file of no native list",
      code: `${HOST}function ExampleRow() { return <Host />; }`,
      filename: at("packages/panel/src/desktop/example-row.tsx"),
    },
    {
      name: "the docked row, which stands in no list",
      code: `${HOST}function DockedRow() { return <Host><Controls /></Host>; }`,
      filename: GLASS_BAR_FILE,
    },
    {
      name: "the open ask in a chat",
      code: `${INLINE_HOST.replace("InlineHost", "RowHost")}${CHAT_ASK}`,
      filename: CHAT_ASK_FILE,
    },
    {
      name: "the open ask in its call's place",
      code: `${ROW_HOST}${ASK_IN_CALL_PLACE}`,
      filename: TRANSCRIPT_FILE,
    },
    {
      name: "the transcript's empty state",
      code: `${INLINE_HOST}${EMPTY_LIST}`,
      filename: TRANSCRIPT_FILE,
    },
    {
      name: "the warmed open ask",
      code: `${ROW_HOST}function warmAsk() { return <RowHost><OpenAskCard /></RowHost>; }`,
      filename: WARMUP_FILE,
    },
  ],
  invalid: [
    {
      name: "a host in renderItem",
      code: `${HOST}const list = <FlashList renderItem={({ item }) => <Host>{item}</Host>} />;`,
      filename: SCREEN_FILE,
      errors: hostInList("Host"),
    },
    {
      name: "a host in a component renderItem reaches",
      code: `${INLINE_HOST}function Said() { return <InlineHost><Words /></InlineHost>; }\nconst Line = memo(function Line({ item }) { return item.said ? <Said /> : null; });\nfunction Example() {\n  const renderItem = useCallback(({ item }) => <Line item={item} />, []);\n  return <FlashList renderItem={renderItem} />;\n}`,
      filename: NATIVE_FILE,
      errors: hostInList("InlineHost"),
    },
    {
      name: "a host in a list's header",
      code: `${HOST}const list = <FlatList ListHeaderComponent={<Host><Older /></Host>} />;`,
      filename: SCREEN_FILE,
      errors: hostInList("Host"),
    },
    {
      name: "a host in a row another file lists",
      code: `${HOST}export function SetupCard() { return <View><Host><Acts /></Host></View>; }`,
      filename: NATIVE_FILE,
      errors: hostInList("Host"),
    },
    {
      name: "a host under another name",
      code: 'import { Host as SwiftUIHost } from "@expo/ui/swift-ui";\nimport * as SwiftUI from "@expo/ui/swift-ui";\nconst ExampleRow = () => <><SwiftUIHost /><SwiftUI.Host /></>;',
      filename: NATIVE_FILE,
      errors: [...hostInList("Host"), ...hostInList("Host")],
    },
    {
      name: "a row host anywhere else",
      code: `${ROW_HOST}function Reply() { return <RowHost><Words /></RowHost>; }`,
      filename: NATIVE_FILE,
      errors: hostInList("RowHost"),
    },
    {
      name: "an island in a place of no list row's name",
      code: 'import { Island } from "@repo/ui-native";\nfunction Reply() { return <Island><Words /></Island>; }',
      filename: SCREEN_FILE,
      errors: hostInList("Island"),
    },
    {
      name: "another row of the transcript's file",
      code: `${ROW_HOST}${ASK_IN_CALL_PLACE}\nfunction ChannelSaid() { return <RowHost>{card}</RowHost>; }`,
      filename: TRANSCRIPT_FILE,
      errors: hostInList("RowHost"),
    },
    {
      name: "a kept place's name in another file",
      code: `${ROW_HOST}${CHAT_ASK}`,
      filename: SCREEN_FILE,
      errors: hostInList("RowHost"),
    },
  ],
});
