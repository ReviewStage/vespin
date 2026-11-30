import path from "node:path";
import { fileURLToPath } from "node:url";

import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import { BODY_DRAWERS } from "../shared/message-body-guard.ts";
import { oneMessageBodyRule } from "./one-message-body.ts";

const REPOSITORY_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "..",
);
const PAGE_FILE = path.join(REPOSITORY_ROOT, "packages/panel/src/tasks/example-card.tsx");
const TEST_FILE = path.join(REPOSITORY_ROOT, "packages/panel/src/tasks/example-card.test.tsx");
const DRAWER_FILE = path.join(REPOSITORY_ROOT, Object.keys(BODY_DRAWERS)[0] ?? "");

const WORDS = 'import { MessageWords } from "./inbox-message.js";\n';

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester();

function page(code: string): { code: string; filename: string } {
  return { code, filename: PAGE_FILE };
}

tester.run("one-message-body", oneMessageBodyRule, {
  valid: [
    // A message drawn through the rows and the body every surface shares.
    page('import { AskAnswerMessage, FeedMessage } from "./feed-message.js";'),
    page('import { ChatMessageBody } from "./manager-chat-tab.js";'),
    // A drawer the list names, and a test that draws what it checks.
    { code: WORDS, filename: DRAWER_FILE },
    { code: WORDS, filename: TEST_FILE },
    // A name a part shares from another module is no part: the iOS app's own words.
    page('import { MessageWords } from "@repo/ui-native";'),
  ],
  invalid: [
    { ...page(WORDS), errors: [{ messageId: "partOutsideBody", data: { part: "MessageWords" } }] },
    {
      ...page('import { SentWords as Words, useSkill } from "./skill-chip.js";'),
      errors: [{ messageId: "partOutsideBody", data: { part: "SentWords" } }],
    },
    {
      ...page('import { AnsweredCard } from "../tasks/inbox-ask-controls.js";'),
      errors: [{ messageId: "partOutsideBody", data: { part: "AnsweredCard" } }],
    },
    // A namespace is no way around it.
    {
      ...page(
        'import * as pictures from "./agent-pictures.js";\nfunction A() { return <pictures.KeptFileChips files={[]} />; }',
      ),
      errors: [{ messageId: "partOutsideBody", data: { part: "KeptFileChips" } }],
    },
    {
      ...page('import * as sent from "./skill-chip.js";\nconst S = sent.SentMessage;'),
      errors: [{ messageId: "partOutsideBody", data: { part: "SentMessage" } }],
    },
  ],
});
