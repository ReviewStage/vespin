// manager-templates.test.ts -- every starter Manager is one the service takes as it stands: a face it accepts and a name that fits.

import { Schema } from "effect";
import { describe, expect, it } from "vitest";
import { AGENT_BOUNDS } from "./agent-wire.js";
import { managerFacePickSchema } from "./manager-face.js";
import { MANAGER_TEMPLATE_DRAFT, MANAGER_TEMPLATES } from "./manager-templates.js";

describe("MANAGER_TEMPLATE_DRAFT", () => {
  // Note that the regression this catches is a template edited to a face the service refuses, such as two emoji or an emoji and a glyph, so Create fails for every member who picks it.
  it.each(MANAGER_TEMPLATES)("%s is created as it stands", (template) => {
    const { name, face } = MANAGER_TEMPLATE_DRAFT[template];

    expect(Schema.is(managerFacePickSchema)(face)).toBe(true);
    expect(name.length).toBeLessThanOrEqual(AGENT_BOUNDS.MAX_TITLE_CHARS);
  });
});
