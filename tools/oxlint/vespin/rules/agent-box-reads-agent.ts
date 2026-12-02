import { defineRule } from "@oxlint/plugins";

import { repositoryPathOf, TYPESCRIPT_SOURCE } from "../shared/repository-path.ts";

const AGENT_BOX_FILE = "packages/panel/src/tasks/agent-box.tsx";

const PANEL_SOURCE = "packages/panel/src/";

const AGENT_READS: ReadonlyMap<string, string> = new Map([
  ["useAgentModel", "use-agent-model.js"],
  ["useAgentPermissionMode", "agent-approvals.js"],
  ["useAgentServers", "use-agent-servers.js"],
]);

function isTest(file: string): boolean {
  return /\.test\.[cm]?[jt]sx?$/u.test(file) || /(?:^|\/)(?:tests|testing)\//u.test(file);
}

export const agentBoxReadsAgentRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Require a box writing to a started agent to read the agent through useAgentBox, never a hook of its own beside it.",
    },
    messages: {
      readOutsideBox:
        "`{{name}}` reads an agent for its box. Read it in `packages/panel/src/tasks/agent-box.tsx`'s `useAgentBox`, which the agent's tab and an Inbox thread's box both spread onto `AgentComposer`, so a chip added to one box stands on both.",
    },
  },
  createOnce(context) {
    return {
      before() {
        const file = repositoryPathOf(context.filename);
        return (
          TYPESCRIPT_SOURCE.test(file) &&
          file.startsWith(PANEL_SOURCE) &&
          file !== AGENT_BOX_FILE &&
          !isTest(file)
        );
      },
      ImportDeclaration(node) {
        const source = node.source.value;
        for (const specifier of node.specifiers) {
          if (specifier.type !== "ImportSpecifier") continue;
          const name =
            specifier.imported.type === "Identifier"
              ? specifier.imported.name
              : String(specifier.imported.value);
          const from = AGENT_READS.get(name);
          if (from === undefined || !(source === `./${from}` || source.endsWith(`/${from}`))) {
            continue;
          }
          context.report({ node: specifier, messageId: "readOutsideBox", data: { name } });
        }
      },
    };
  },
});
