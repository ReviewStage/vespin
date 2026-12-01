/**
 * gemini-permissions.test.ts -- which calls `agy` asks about each mode runs unasked, and which it holds for the member.
 */

import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  type AgyToolCall,
  PERMISSION_ANSWER,
  type PermissionRules,
  permissionAnswer,
} from "./gemini-permissions.js";
import { PERMISSION_MODE, type PermissionMode } from "./protocol.js";

const CWD = "/vercel/sandbox/repository";
const HOME = "/home/vercel-sandbox";

/** A launch's rules in the mode given: our server and one integration handed `agy`, `pnpm test` always allowed, and `make` allowed for the agent. */
function rules(mode: PermissionMode): PermissionRules {
  return {
    mode,
    cwd: CWD,
    home: HOME,
    servers: ["team", "notion-2"],
    allowedCommands: [["pnpm", "test"]],
    allowedForAgent: new Map([["execute", new Set(["make"])]]),
  };
}

const shell = (line: string): AgyToolCall => ({
  toolCallId: "call",
  name: "run_command",
  kind: "execute",
  title: line,
  rawInput: { CommandLine: line },
});

const edit = (path: string): AgyToolCall => ({
  toolCallId: "call",
  name: "edit_file",
  kind: "edit",
  title: "File",
  locations: [{ path }],
});

const READ_OUTSIDE: AgyToolCall = {
  toolCallId: "call",
  name: "read_file",
  kind: "read",
  locations: [{ path: "/etc/hosts" }],
};

const mcp = (tool: string): AgyToolCall => ({
  toolCallId: "call",
  kind: "other",
  title: `Run ${tool}`,
});

const { ALLOW, ASK, REFUSE } = PERMISSION_ANSWER;
const { FULL_ACCESS, ASK: ASK_MODE, AUTO } = PERMISSION_MODE;

describe("permissionAnswer", () => {
  it.each([
    ["full access runs any command", FULL_ACCESS, shell("rm -rf build"), ALLOW],
    [
      "full access refuses a command naming agy's folder by its absolute path",
      FULL_ACCESS,
      shell(`cat ${HOME}/.gemini/antigravity-cli/settings.json`),
      REFUSE,
    ],
    [
      "Auto refuses a command naming agy's folder from the home",
      AUTO,
      shell("tar c ~/.gemini"),
      REFUSE,
    ],
    [
      "Ask refuses an always-allowed command naming agy's login file",
      ASK_MODE,
      shell("pnpm test antigravity-oauth-token"),
      REFUSE,
    ],
    [
      "Auto holds a command naming a checkout's own .gemini",
      AUTO,
      shell("cat .gemini/styleguide.md"),
      ASK,
    ],
    ["Ask runs a read outside the checkout", ASK_MODE, READ_OUTSIDE, ALLOW],
    ["Ask holds a command", ASK_MODE, shell("rm -rf build"), ASK],
    ["Ask runs an always-allowed command", ASK_MODE, shell("pnpm test --run"), ALLOW],
    [
      "Ask holds an always-allowed command chained to another",
      ASK_MODE,
      shell("pnpm test && rm -rf /"),
      ASK,
    ],
    ["Ask runs a command allowed for the agent", ASK_MODE, shell("make"), ALLOW],
    ["Ask runs our MCP server's tool", ASK_MODE, mcp("mcp_team_post_thread"), ALLOW],
    ["Ask runs an integration's tool", ASK_MODE, mcp("mcp_notion_2_search"), ALLOW],
    ["Ask holds a server's tool it was not handed", ASK_MODE, mcp("mcp_teams_post"), ASK],
    ["Ask holds an edit in the checkout", ASK_MODE, edit(`${CWD}/src/a.ts`), ASK],
    ["Auto runs an edit in the checkout", AUTO, edit(`${CWD}/src/a.ts`), ALLOW],
    ["Auto holds an edit outside the checkout", AUTO, edit(`${CWD}-other/a.ts`), ASK],
    ["Auto holds a command", AUTO, shell("rm -rf build"), ASK],
  ] as const)("%s", (_case, mode, call, answer) => {
    expect(permissionAnswer(call, rules(mode))).toBe(answer);
  });
});

it("holds an edit in Auto that a link in the checkout carries outside it", () => {
  const root = mkdtempSync(join(tmpdir(), "gemini-permissions-"));

  try {
    const checkout = join(root, "repository");
    mkdirSync(checkout);
    mkdirSync(join(root, "outside"));
    symlinkSync(join(root, "outside"), join(checkout, "escape"));

    const answer = permissionAnswer(edit(join(checkout, "escape", "new.ts")), {
      ...rules(AUTO),
      cwd: checkout,
    });

    expect(answer).toBe(ASK);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it("holds an edit in Auto whose path runs through a file, rather than failing the ask", () => {
  const root = mkdtempSync(join(tmpdir(), "gemini-permissions-"));

  try {
    writeFileSync(join(root, "a-file"), "");

    const answer = permissionAnswer(edit(join(root, "a-file", "new.ts")), {
      ...rules(AUTO),
      cwd: root,
    });

    expect(answer).toBe(ASK);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
