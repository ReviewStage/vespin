import { Schema } from "effect";
import { describe, expect, it } from "vitest";
import { AGENT_BOUNDS, AGENT_KIND, MANAGER_ROLE } from "./agent-wire.js";
import { managerFacePickSchema } from "./manager-face.js";
import {
  chiefOfStaffStarterInstructions,
  MANAGER_TEMPLATE_DRAFT,
  MANAGER_TEMPLATES,
  managerTemplateMatchingInstructions,
  resolvedManagerInstructions,
} from "./manager-templates.js";

describe("MANAGER_TEMPLATE_DRAFT", () => {
  it.each(MANAGER_TEMPLATES)("%s is created as it stands", (template) => {
    const { name, face } = MANAGER_TEMPLATE_DRAFT[template];

    expect(Schema.is(managerFacePickSchema)(face)).toBe(true);
    expect(name.length).toBeLessThanOrEqual(AGENT_BOUNDS.MAX_TITLE_CHARS);
  });

  it("matches untouched template starter text and ignores custom or blank text", () => {
    for (const template of MANAGER_TEMPLATES) {
      expect(
        managerTemplateMatchingInstructions(`  ${MANAGER_TEMPLATE_DRAFT[template].instructions}\n`),
      ).toBe(template);
    }

    expect(managerTemplateMatchingInstructions("Own billing.")).toBeUndefined();
    expect(managerTemplateMatchingInstructions("   ")).toBeUndefined();
  });

  it("resolves live starter text for uncustomized Chiefs of Staff and template Managers while preserving custom edits", () => {
    expect(
      resolvedManagerInstructions(
        { kind: AGENT_KIND.MANAGER, managerRole: MANAGER_ROLE.CHIEF_OF_STAFF, instructions: null },
        "Dean",
      ),
    ).toBe(chiefOfStaffStarterInstructions("Dean"));

    expect(
      resolvedManagerInstructions(
        { kind: AGENT_KIND.MANAGER, managerRole: MANAGER_ROLE.CHIEF_OF_STAFF, instructions: null },
        "   ",
      ),
    ).toBe(chiefOfStaffStarterInstructions(""));

    expect(
      resolvedManagerInstructions(
        {
          kind: AGENT_KIND.MANAGER,
          managerRole: MANAGER_ROLE.CHIEF_OF_STAFF,
          instructions: "Focus on mobile.",
        },
        "Dean",
      ),
    ).toBe("Focus on mobile.");

    expect(
      resolvedManagerInstructions(
        { kind: AGENT_KIND.MANAGER, managerRole: MANAGER_ROLE.CHIEF_OF_STAFF, instructions: "" },
        "Dean",
      ),
    ).toBeNull();

    expect(
      resolvedManagerInstructions({
        kind: AGENT_KIND.MANAGER,
        managerTemplate: "backend",
        instructions: null,
      }),
    ).toBe(MANAGER_TEMPLATE_DRAFT.backend.instructions);

    expect(
      resolvedManagerInstructions({
        kind: AGENT_KIND.MANAGER,
        managerTemplate: "backend",
        instructions: "Own payments.",
      }),
    ).toBe("Own payments.");

    expect(
      resolvedManagerInstructions({
        kind: AGENT_KIND.MANAGER,
        managerRole: null,
        managerTemplate: null,
        instructions: null,
      }),
    ).toBeNull();

    expect(
      resolvedManagerInstructions({
        kind: AGENT_KIND.CODER,
        managerRole: MANAGER_ROLE.CHIEF_OF_STAFF,
        instructions: null,
      }),
    ).toBeNull();
  });
});
