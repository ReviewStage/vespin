import { defineRule } from "@oxlint/plugins";
import { moduleName } from "../shared/jsx.ts";
import { isSpecifierOf, TYPESCRIPT_SOURCE } from "../shared/repository-path.ts";

const APP_STATE_MODULES = ["use-app-state.js", "use-app-state", "@repo/panel/use-app-state"];
const APP_STATE_QUERY = "appStateQuery";
const QUERY_HOOKS: ReadonlySet<string> = new Set(["useQuery", "useSuspenseQuery"]);

function isAppStateModule(source: string): boolean {
  return APP_STATE_MODULES.some((module) => isSpecifierOf(source, module));
}

export const appStateThroughSliceRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow a selected read of the panel's app state through useQuery; read it through useAppStateSlice.",
    },
    messages: {
      selected:
        "Read a slice of the app state with `useAppStateSlice(select)` (`packages/panel/src/use-app-state.ts`): a `useQuery` observer on the document re-runs on every write the window takes, a live read's included, where a shared slice wakes only when its answer moves.",
    },
  },
  createOnce(context) {
    let documents = new Set<string>();

    return {
      before() {
        documents = new Set();

        return TYPESCRIPT_SOURCE.test(context.filename);
      },
      ImportDeclaration(node) {
        if (typeof node.source.value !== "string" || !isAppStateModule(node.source.value)) return;

        for (const specifier of node.specifiers) {
          if (specifier.type !== "ImportSpecifier") continue;
          const imported = specifier.imported;
          const name = moduleName(imported);

          if (name === APP_STATE_QUERY) documents.add(specifier.local.name);
        }
      },
      CallExpression(node) {
        const { callee } = node;
        const [options] = node.arguments;

        if (callee.type !== "Identifier" || !QUERY_HOOKS.has(callee.name)) return;

        if (options?.type !== "ObjectExpression") return;

        const spreadsDocument = options.properties.some(
          (property) =>
            property.type === "SpreadElement" &&
            property.argument.type === "Identifier" &&
            documents.has(property.argument.name),
        );

        const selects = options.properties.some(
          (property) =>
            property.type === "Property" &&
            property.key.type === "Identifier" &&
            property.key.name === "select",
        );

        if (spreadsDocument && selects) context.report({ node, messageId: "selected" });
      },
    };
  },
});
