import path from "node:path";

import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import { REPOSITORY_ROOT } from "../shared/repository-path.ts";
import { noUiOverlayOrDraftRule } from "./no-ui-overlay-or-draft.ts";

const at = (file: string) => path.join(REPOSITORY_ROOT, file);

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "tsx" } } });

const PANEL = at("packages/panel/src/tasks/example.ts");

tester.run("no-ui-overlay-or-draft", noUiOverlayOrDraftRule, {
  valid: [
    { code: 'const KEPT = keptKey("app.sidebar-width", Schema.String);', filename: PANEL },
    {
      code: "const names = new Map();\nfunction draw() { const pending = new Set(); }",
      filename: PANEL,
    },
    {
      code: "export const PENDING_WORDS = { EDIT: 'Edit' };",
      filename: at("packages/panel/src/tasks/pending-example.tsx"),
    },
    {
      code: "window.localStorage.getItem(key);",
      filename: at("packages/panel/src/kept-storage.ts"),
    },
    { code: "const pending = new Map();", filename: at("packages/host/src/example.ts") },
  ],
  invalid: [
    {
      code: 'import { drawAhead as lay } from "../use-app-state.js";\nlay(client, patch, settled);\ndrawAhead(client, patch, settled);',
      filename: PANEL,
      errors: [{ messageId: "overlay" }, { messageId: "overlay" }],
    },
    {
      code: "export const pendingRows = new Store([]);\nconst OPTIMISTIC = heldValue([]);",
      filename: at("apps/mobile/src/tasks/example.ts"),
      errors: [{ messageId: "overlay" }, { messageId: "overlay" }],
    },
    {
      code: "const held = new Map();",
      filename: at("packages/panel/src/tasks/pending-example.ts"),
      errors: [{ messageId: "overlay", data: { what: "held" } }],
    },
    {
      code: 'import { writeKept } from "../kept-storage.js";\nwindow.localStorage.setItem(key, text);\nglobalThis["sessionStorage"].getItem(key);\nconst KEPT = keptKey("app.replyDrafts", Schema.String);',
      filename: PANEL,
      errors: [
        { messageId: "draft", data: { what: "kept-storage" } },
        { messageId: "draft", data: { what: "localStorage" } },
        { messageId: "draft", data: { what: "sessionStorage" } },
        { messageId: "draft", data: { what: "app.replyDrafts" } },
      ],
    },
    {
      code: "localStorage.setItem(key, text);",
      filename: at("apps/web/src/example.ts"),
      errors: [{ messageId: "draft" }],
    },
  ],
});
