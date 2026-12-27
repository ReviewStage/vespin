import type { ESTree } from "@oxlint/plugins";
import { defineRule } from "@oxlint/plugins";

import {
  isModelFile,
  POSITIONAL_SCOPE_BASELINE,
  scopeParameterOf,
} from "../shared/positional-scope-guard.ts";
import { repositoryPathOf } from "../shared/repository-path.ts";

interface ScopedFunction {
  readonly node: ESTree.Node;
  readonly parameter: string;
}

export const noPositionalScopeRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Hold exported model functions to reading through a viewer's database handle, never a positional account, workspace, or agent id, from a baseline that only shrinks.",
    },
    messages: {
      positionalScope:
        "`{{name}}` takes `{{parameter}}` as a positional scope. Take the viewer's handle instead, the `db` a procedure is handed (`ScopedDatabase` from `packages/database/src/core/scoped-db.ts`), which reads only what its viewer may.",
      staleBaseline:
        "`{{name}}` no longer takes a positional scope here: delete it from `tools/oxlint/vespin/positional-scope-baseline.json` and lower `models-with-positional-scope` in `budgets.json`.",
    },
  },
  createOnce(context) {
    let baselined: ReadonlySet<string> = new Set();
    let scoped = new Map<string, ScopedFunction>();
    let exported = new Set<string>();

    const declare = (name: string, node: ESTree.Node, declared: ESTree.Node | null): void => {
      const parameter = scopeParameterOf(declared);
      if (parameter !== undefined && !scoped.has(name)) scoped.set(name, { node, parameter });
    };

    const read = (statement: ESTree.Node): void => {
      if (statement.type === "FunctionDeclaration" || statement.type === "TSDeclareFunction") {
        if (statement.id !== null) declare(statement.id.name, statement.id, statement);
      } else if (statement.type === "VariableDeclaration") {
        for (const { id, init } of statement.declarations) {
          if (id.type === "Identifier") declare(id.name, id, init);
        }
      }
    };

    const exportNames = (node: ESTree.ExportNamedDeclaration): void => {
      const { declaration } = node;
      if (
        declaration?.type === "FunctionDeclaration" ||
        declaration?.type === "TSDeclareFunction"
      ) {
        if (declaration.id !== null) exported.add(declaration.id.name);
      } else if (declaration?.type === "VariableDeclaration") {
        for (const { id } of declaration.declarations) {
          if (id.type === "Identifier") exported.add(id.name);
        }
      }
      if (node.source !== null) return;
      for (const { local } of node.specifiers) {
        if (local.type === "Identifier") exported.add(local.name);
      }
    };

    return {
      before() {
        const file = repositoryPathOf(context.filename);
        if (!isModelFile(file)) return false;
        baselined = new Set(POSITIONAL_SCOPE_BASELINE[file]);
        scoped = new Map();
        exported = new Set();
        return true;
      },
      "Program:exit"(program) {
        for (const statement of program.body) {
          if (statement.type !== "ExportNamedDeclaration") {
            read(statement);
            continue;
          }
          exportNames(statement);
          if (statement.declaration !== null) read(statement.declaration);
        }
        for (const [name, { node, parameter }] of scoped) {
          if (!exported.has(name) || baselined.has(name)) continue;
          context.report({ node, messageId: "positionalScope", data: { name, parameter } });
        }
        for (const name of baselined) {
          if (scoped.has(name) && exported.has(name)) continue;
          context.report({ node: program, messageId: "staleBaseline", data: { name } });
        }
      },
    };
  },
});
