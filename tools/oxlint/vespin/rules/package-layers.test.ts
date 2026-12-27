import path from "node:path";

import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import { REPOSITORY_ROOT } from "../shared/repository-path.ts";
import { packageLayersRule } from "./package-layers.ts";

const at = (file: string) => path.join(REPOSITORY_ROOT, file);

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

const allowed = (code: string, file: string) => ({ code, filename: at(file) });

const crossed = (code: string, file: string) => ({
  code,
  filename: at(file),
  errors: [{ messageId: "crossed" }],
});

tester.run("package-layers", packageLayersRule, {
  valid: [
    allowed('import { agent } from "@repo/database/schema";', "packages/service/src/a.ts"),
    allowed('import { a } from "@repo/wire/a";', "packages/wire/src/b.ts"),
    allowed('import { a } from "../a.js";', "packages/wire/src/b/c.ts"),
    allowed('import { Effect } from "effect";', "packages/wire/src/b.ts"),
    allowed(
      'import { ENTITY_KIND } from "@repo/features/entity-kind";',
      "packages/ui-native/src/a.tsx",
    ),
    allowed('import { a } from "@repo/service/a";', "tools/bench/src/a.ts"),
  ],
  invalid: [
    crossed('import { a } from "@repo/features/a";', "packages/wire/src/b.ts"),
    crossed('import { a } from "@repo/features/a";', "packages/ui/src/a.tsx"),
    crossed('import type { A } from "@repo/service/a";', "packages/panel/src/b.ts"),
    crossed('export * from "@repo/database";', "packages/panel/src/b.ts"),
    crossed('export { a } from "@repo/database";', "packages/panel/src/b.ts"),
    crossed('const a = await import("@repo/database");', "apps/mobile/src/b.ts"),
    crossed("const a = await import(`@repo/database`);", "apps/mobile/src/b.ts"),
    crossed('const a = require("@repo/database");', "apps/mobile/src/b.ts"),
    crossed('import a = require("@repo/database");', "apps/mobile/src/b.ts"),
    crossed('type A = import("@repo/database").A;', "apps/mobile/src/b.ts"),
    crossed('import { a } from "../../database/src/a.ts";', "packages/wire/src/b.ts"),
    crossed('import { a } from "../../../apps/web/src/a.ts";', "packages/panel/src/b.ts"),
  ],
});
