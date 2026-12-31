import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { expect, test } from "vitest";
import { GLYPH } from "./glyph.js";
import { HARNESS_MARK_ASSET } from "./mark-look.js";
import { VIA_MARK, viaLookOf } from "./via-mark-model.js";

test("a write an outside app made names that app with the mark Settings draws for it, the CLI as CLI, and a nameless or unknown app with the agent glyph", () => {
  expect(viaLookOf({ clientId: "client-claude-code", name: "Claude Code" })).toEqual({
    app: "Claude Code",
    mark: {
      kind: VIA_MARK.ASSET,
      asset: HARNESS_MARK_ASSET[MODEL_PROVIDER.ANTHROPIC],
      inked: false,
    },
    heard: "via Claude Code",
  });

  for (const name of ["codex", "ChatGPT"]) {
    expect(viaLookOf({ clientId: "client-openai", name }).mark).toEqual({
      kind: VIA_MARK.ASSET,
      asset: HARNESS_MARK_ASSET[MODEL_PROVIDER.OPENAI],
      inked: true,
    });
  }

  for (const name of ["Cursor", "Grok Build"]) {
    expect(viaLookOf({ clientId: "client-cursor", name }).mark).toEqual({
      kind: VIA_MARK.ASSET,
      asset: HARNESS_MARK_ASSET[MODEL_PROVIDER.CURSOR],
      inked: true,
    });
  }

  expect(viaLookOf({ clientId: "client-vs-code", name: "Visual Studio Code" }).mark).toEqual({
    kind: VIA_MARK.ASSET,
    asset: "FileTypeIcons/vscode",
    inked: false,
  });

  expect(viaLookOf({ clientId: "vespin-cli", name: "Vespin CLI" })).toEqual({
    app: "CLI",
    mark: { kind: VIA_MARK.GLYPH, glyph: GLYPH.TERMINAL },
    heard: "via CLI",
  });

  expect(viaLookOf({ clientId: "client-gone" })).toEqual({
    app: "an app",
    mark: { kind: VIA_MARK.GLYPH, glyph: GLYPH.AGENT },
    heard: "via an app",
  });

  expect(viaLookOf({ clientId: "client-zed", name: "Zed" }).mark).toEqual({
    kind: VIA_MARK.GLYPH,
    glyph: GLYPH.AGENT,
  });
});
