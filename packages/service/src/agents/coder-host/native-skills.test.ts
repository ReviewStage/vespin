import assert from "node:assert/strict";
import { describe, it } from "@effect/vitest";
import type { AgentSkill } from "../agent-runtime/skills.js";
import { nativeSkillFiles } from "./native-skills.js";

/**
 * The installed skills' folders as a native harness is handed them: a skill
 * no model may load on its own carries Codex's settings saying so beside
 * the frontmatter Claude Code and Cursor read, unless it carries its own.
 *
 * Synthetic skills throughout.
 */

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** A skill whose `SKILL.md` says whether a model may load it on its own, with any other files. */
function skill(
  name: string,
  modelInvocable: boolean,
  files?: Readonly<Record<string, Uint8Array>>,
): AgentSkill {
  const flag = modelInvocable ? "" : "disable-model-invocation: true\n";

  return {
    name,
    description: `Does ${name}.`,
    markdown: `Do ${name}.`,
    skillFile: encoder.encode(
      `---\nname: ${name}\ndescription: Does ${name}.\n${flag}---\n\nDo ${name}.\n`,
    ),
    ...(files === undefined ? undefined : { files }),
  };
}

describe("nativeSkillFiles", () => {
  it("writes Codex's explicit-only settings beside a skill no model loads on its own, and keeps a skill's own", () => {
    const own = encoder.encode("interface:\n  display_name: Own\n");

    const written = nativeSkillFiles(
      [
        skill("deploy", false),
        skill("review", true),
        skill("release", false, { "agents/openai.yaml": own }),
      ],
      "/up",
    );

    const settings = new Map(
      written
        .filter((file) => file.path.endsWith("/agents/openai.yaml"))
        .map((file) => [file.path, decoder.decode(file.contents)]),
    );

    assert.deepEqual(
      settings,
      new Map([
        ["/up/skills/deploy/agents/openai.yaml", "policy:\n  allow_implicit_invocation: false\n"],
        ["/up/skills/release/agents/openai.yaml", "interface:\n  display_name: Own\n"],
      ]),
    );
  });
});
