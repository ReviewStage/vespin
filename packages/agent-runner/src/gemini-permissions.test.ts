import assert from "node:assert/strict";
import { it } from "vitest";
import { PERMISSION_ANSWER, type PermissionRules, permissionAnswer } from "./gemini-permissions.js";
import { PERMISSION_MODE } from "./protocol.js";

const HOME = "/home/agent";

const SPILLED = `${HOME}/.gemini/antigravity-cli/brain/3f1c9a52-7d4e-4b8a-9c1f-2e6d8b0a4c17/.system_generated/steps/17/output.txt`;

const RULES: PermissionRules = {
  mode: PERMISSION_MODE.FULL_ACCESS,
  cwd: `${HOME}/repository`,
  home: HOME,
  servers: [],
  allowedCommands: [],
  allowedForAgent: new Map(),
};

function answerFor(line: string) {
  return permissionAnswer(
    { toolCallId: "call", kind: "execute", rawInput: { CommandLine: line } },
    RULES,
  );
}

it.each([
  `python3 -c "import json; print(json.load(open('${SPILLED}'))['items'][0])"`,
  `jq '.items | length' ~/.gemini/antigravity-cli/brain/3f1c9a52/.system_generated/steps/4/output.txt`,
  `grep -l notion "$HOME/.gemini/antigravity-cli/mcp/notion/tools.json"`,
])("in Full access, lets a shell command read agy's spilled output or MCP schema: %s", (line) => {
  assert.equal(answerFor(line), PERMISSION_ANSWER.ALLOW);
});

it.each([
  "cat ~/.gemini/antigravity-cli/antigravity-oauth-token",
  "cp cache/acp-auth-state.json /tmp/state",
  `cat ${HOME}/.gemini/antigravity-cli/settings.json`,
  "cat ~/.gemini/antigravity-cli/brain/../settings.json",
  `cd ${HOME}/.gemini/antigravity-cli/brain && cat ../cache/*`,
  "ls -R ~/.gemini/antigravity-cli",
  "tar czf /tmp/all.tgz ${HOME}/.gemini",
  "cat ~/.gemini/antigravity-cli/brain/$NAME",
  `cd ~ && grep -r token .gemini/antigravity-cli/ ${SPILLED}`,
  `cat ~/.gemini/antigravity-cli/brain"$(printf '/%c%c/cache/' 46 46)"*`,
  `cd ~/.gemini/antigravity-cli/brain && cat .'.'/cache/*`,
  `cat ~/.gemini/antigravity-cli/brain/"$(printf .; printf .)"/antigravity-oauth-"token"`,
])("in Full access, still refuses a shell command reaching agy's login: %s", (line) => {
  assert.equal(answerFor(line), PERMISSION_ANSWER.REFUSE);
});
