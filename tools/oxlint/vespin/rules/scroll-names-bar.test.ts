import path from "node:path";
import { fileURLToPath } from "node:url";

import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import { scrollNamesBarRule } from "./scroll-names-bar.ts";

const REPOSITORY_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "..",
);
const VIEW_FILE = path.join(REPOSITORY_ROOT, "packages/ui-native/src/example.tsx");
const WRAPPER_FILE = path.join(REPOSITORY_ROOT, "packages/ui-native/src/scroll.tsx");

const SWIFT_UI = 'import { List, ScrollView } from "@expo/ui/swift-ui";';

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester();

function view(code: string): { code: string; filename: string } {
  return { code: `${SWIFT_UI} ${code}`, filename: VIEW_FILE };
}

tester.run("scroll-names-bar", scrollNamesBarRule, {
  valid: [
    // A row of chips scrolls sideways, which no bar follows.
    view('function A() { return <ScrollView axes="horizontal">{c}</ScrollView>; }'),
    // A list the bar follows, its modifier spread on a condition or not.
    view(
      "function A() { return <List modifiers={[listStyle(l), ...(s ? [] : [stackScrollEdge()])]}>{c}</List>; }",
    ),
    // The wrapper itself draws SwiftUI's scroll, naming the bar by its required prop.
    {
      code: `${SWIFT_UI} function Scroll() { return <ScrollView modifiers={m}>{c}</ScrollView>; }`,
      filename: WRAPPER_FILE,
    },
    // A scroll of React Native's, drawn as React Native's own, is no SwiftUI scroll.
    {
      code: 'import { ScrollView } from "react-native"; function A() { return <ScrollView>{c}</ScrollView>; }',
      filename: VIEW_FILE,
    },
  ],
  invalid: [
    // #11429's feed: a page's own scroll the bar never followed.
    {
      ...view("function A() { return <ScrollView modifiers={[refreshable(r)]}>{c}</ScrollView>; }"),
      errors: [{ messageId: "bareScroll" }],
    },
    {
      ...view("function A() { return <List modifiers={[listStyle(l)]}>{c}</List>; }"),
      errors: [{ messageId: "listNotFollowed" }],
    },
  ],
});
