import path from "node:path";

import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import { REPOSITORY_ROOT } from "../shared/repository-path.ts";
import { noNativeListBridgeRule } from "./no-native-list-bridge.ts";

const at = (file: string) => path.join(REPOSITORY_ROOT, file);

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "tsx" } } });

const SCREEN = at("apps/mobile/src/screens/example.tsx");
const NATIVE = at("packages/ui-native/src/example-list.tsx");

tester.run("no-native-list-bridge", noNativeListBridgeRule, {
  valid: [
    { code: 'import { HStack, Image } from "@expo/ui/swift-ui";', filename: NATIVE },
    { code: 'import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";', filename: NATIVE },
    { code: 'import type { RNHostViewProps } from "@expo/ui/swift-ui";', filename: NATIVE },
    { code: 'import { List } from "./markdown-model.js";', filename: NATIVE },
  ],
  invalid: [
    {
      code: 'import { DataList, List as Rows, RNHostView } from "@expo/ui/swift-ui";',
      filename: SCREEN,
      errors: ["DataList", "List", "RNHostView"].map((name) => ({
        messageId: "bridge",
        data: { name },
      })),
    },
    {
      code: 'import * as SwiftUI from "@expo/ui/swift-ui";\nexport { List } from "@expo/ui/swift-ui";\nimport { HostedViews } from "./hosted-views.js";',
      filename: NATIVE,
      errors: [{ messageId: "bridge" }, { messageId: "bridge" }, { messageId: "bridge" }],
    },
    {
      code: 'import { HostedCard } from "@repo/ui-native";',
      filename: SCREEN,
      errors: [{ messageId: "bridge" }],
    },
  ],
});
