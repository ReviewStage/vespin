import { Schema } from "effect";
import { describe, expect, it } from "vitest";
import { AGENT_BOUNDS } from "./agent-wire.js";
import { managerFacePickSchema } from "./manager-face.js";
import { MANAGER_TEMPLATE_DRAFT, MANAGER_TEMPLATES } from "./manager-templates.js";

describe("MANAGER_TEMPLATE_DRAFT", () => {
  it.each(MANAGER_TEMPLATES)("%s is created as it stands", (template) => {
    const { name, face } = MANAGER_TEMPLATE_DRAFT[template];

    expect(Schema.is(managerFacePickSchema)(face)).toBe(true);
    expect(name.length).toBeLessThanOrEqual(AGENT_BOUNDS.MAX_TITLE_CHARS);
  });
});
