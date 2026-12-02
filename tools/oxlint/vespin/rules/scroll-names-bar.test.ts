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
    view('function A() { return <ScrollView axes="horizontal">{c}</ScrollView>; }'),
    view(
      "function A() { return <List modifiers={[listStyle(l), ...(s ? [] : [stackScrollEdge()])]}>{c}</List>; }",
    ),
    {
      code: `${SWIFT_UI} function Scroll() { return <ScrollView modifiers={m}>{c}</ScrollView>; }`,
      filename: WRAPPER_FILE,
    },
    {
      code: 'import { ScrollView } from "react-native"; function A() { return <ScrollView>{c}</ScrollView>; }',
      filename: VIEW_FILE,
    },
  ],
  invalid: [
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
