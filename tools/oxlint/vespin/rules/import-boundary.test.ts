import path from "node:path";

import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import { REPOSITORY_ROOT } from "../shared/repository-path.ts";
import { importBoundaryRule } from "./import-boundary.ts";

const at = (file: string) => path.join(REPOSITORY_ROOT, file);

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester();

const crossed = (code: string, file: string) => ({
  code,
  filename: at(file),
  errors: [{ messageId: "crossed" }],
});

const ambient = (code: string, file: string) => ({
  code,
  filename: at(file),
  errors: [{ messageId: "ambient" }],
});

tester.run("import-boundary", importBoundaryRule, {
  valid: [
    { code: 'import { app } from "electron";', filename: at("apps/desktop/src/main/index.ts") },
    {
      code: 'import { createRoot } from "react-dom/client";',
      filename: at("packages/panel/src/a.tsx"),
    },
    {
      code: 'import { ACT_KIND } from "@repo/host/acts";',
      filename: at("packages/panel/src/act.ts"),
    },
    {
      code: 'import { hostAssemblyLayer } from "@repo/host";',
      filename: at("apps/web/src/app/web-host.ts"),
    },
    {
      code: 'import { useContext } from "react";',
      filename: at("packages/sync/src/operation-hooks.ts"),
    },
    {
      code: 'import { operationCall } from "@repo/wire/operation";',
      filename: at("packages/sync/src/operations.ts"),
    },
    {
      code: 'import { useContext } from "react";',
      filename: at("packages/host/src/react/host-data.tsx"),
    },
    {
      code: 'import { useLiveQuery } from "@tanstack/react-db";',
      filename: at("packages/host/src/react/use-window.ts"),
    },
    { code: "const now = Date.now();", filename: at("packages/host/src/node/clock.ts") },
    { code: "const now = Date.now();", filename: at("packages/host/src/compose-host.test.ts") },
    { code: "const now = Date.now();", filename: at("packages/panel/src/act.ts") },
  ],
  invalid: [
    crossed('import { app } from "electron";', "packages/host/src/compose-host.ts"),
    crossed('const { app } = await import("electron");', "packages/panel/src/act.ts"),
    crossed('import { createRoot } from "react-dom/client";', "packages/features/src/a.ts"),
    crossed('import { useState } from "react";', "packages/host/src/compose-host.ts"),
    crossed(
      'import { useQuery } from "@tanstack/react-query";',
      "packages/host/src/compose-host.ts",
    ),
    crossed('import { useHeld } from "./react/index.js";', "packages/host/src/compose-host.ts"),
    crossed(
      'import { createRoot } from "react-dom/client";',
      "packages/host/src/react/host-data.tsx",
    ),
    crossed('import { hostAssemblyLayer } from "@repo/host";', "packages/panel/src/act.ts"),
    crossed('export * from "@repo/host";', "apps/desktop/src/renderer/window-root.tsx"),
    crossed(
      'import { ENTITY_KIND } from "@repo/features/entity-kind";',
      "packages/sync/src/pool.ts",
    ),
    crossed('import { useContext } from "react";', "packages/sync/src/operations.ts"),
    crossed(
      'import { createRoot } from "react-dom/client";',
      "packages/sync/src/operation-hooks.ts",
    ),
    ambient("const now = Date.now();", "packages/host/src/compose-host.ts"),
    ambient("const root = process.cwd();", "packages/host/src/compose-host.ts"),
    ambient("const home = process.env.HOME;", "packages/host/src/compose-host.ts"),
  ],
});
