import { readFileSync } from "node:fs";
import path from "node:path";

import { defineRule } from "@oxlint/plugins";
import { REPOSITORY_ROOT, repositoryPathOf } from "../shared/repository-path.ts";

const SOURCE = "apps/mobile/src/";

const STORES = `${SOURCE}account-stores.ts`;

const REGISTRY = `${SOURCE}account-session.ts`;

const loaded: ReadonlySet<string> = new Set(
  [
    ...readFileSync(path.join(REPOSITORY_ROOT, STORES), "utf8").matchAll(
      /^import "\.\/(.+)\.js";$/gmu,
    ),
  ].map(([, module]) => `${SOURCE}${module}`),
);

export const accountEndLoadedRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Require every iOS app module that registers an `onAccountEnd` clear to be loaded by account-stores.ts.",
    },
    messages: {
      notLoaded: `\`${STORES}\` does not load this module, and Metro runs a module only once its name is first read, so what an earlier launch kept would stay when the account ends. Import it there for its effect.`,
    },
  },
  createOnce(context) {
    return {
      before() {
        const file = repositoryPathOf(context.filename);
        return (
          file.startsWith(SOURCE) &&
          file !== REGISTRY &&
          !/\.test\.tsx?$/u.test(file) &&
          !loaded.has(file.replace(/\.tsx?$/u, ""))
        );
      },
      CallExpression(node) {
        if (node.callee.type === "Identifier" && node.callee.name === "onAccountEnd") {
          context.report({ node, messageId: "notLoaded" });
        }
      },
    };
  },
});
