// pill-look.test.ts -- a pill draws what its chip draws once the words are sent, and a file's marker the file it names.

import { ENTITY_KIND } from "@repo/features/entity-kind";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "@repo/features/manager-face";
import { filePill, mentionPill } from "@repo/features/pill-words";
import { describe, expect, it } from "vitest";
import { CHIP_MARK, type ChipMarkOf, chipMarkOf } from "./chip-mark-model.js";
import { GLYPH } from "./glyph.js";
import { pillLook } from "./pill-look.js";

const READING = { repository: "ReviewStage/vespin", now: Date.UTC(2026, 10, 20, 16), zone: "UTC" };

describe("pillLook", () => {
  it.each([
    [
      "an agent",
      mentionPill("Fix the refresh", "https://vespin.dev/stage/agent/a1"),
      "Fix the refresh",
      GLYPH.AGENT,
    ],
    ["a task", mentionPill("iOS app", "https://vespin.dev/stage/task/t1"), "iOS app", GLYPH.TASK],
    ["a picture", filePill("Picture 1"), "Picture 1", GLYPH.IMAGE],
    ["a file", filePill("spec.pdf"), "spec.pdf", GLYPH.FILE],
  ])("draws %s with its kind's glyph and its name", (_, pill, words, glyph) => {
    expect(pillLook(pill, READING)).toMatchObject({ words, glyph });
  });

  // Note that the regression this catches is a file's pill drawn with the page glyph while its row in the @ list and its chip once sent wear its type's icon.
  it("draws a file's pill with its type's icon, by its picture's name in the asset catalog", () => {
    const pill = mentionPill(
      "invite.ts",
      "https://github.com/ReviewStage/vespin/blob/HEAD/src/members/invite.ts",
    );

    const markOf: ChipMarkOf = (entity) =>
      chipMarkOf(entity, {
        taskStatus: () => undefined,
        agentModel: () => undefined,
        managerFace: () => undefined,
        member: () => undefined,
        workspace: () => undefined,
        macAppIcon: () => undefined,
      });

    expect(pillLook(pill, READING, markOf)).toMatchObject({
      words: "invite.ts",
      glyph: "FileTypeIcons/typescript",
    });
  });

  // Note that the name is the one the app's config writes into the asset catalog, so a rename on either side leaves the pill blank.
  it("draws a Manager's pill with its face at rest, by its picture's name in the asset catalog", () => {
    const pill = mentionPill("Release manager", "https://vespin.dev/stage/agent/a-manager");

    const markOf: ChipMarkOf = (entity) =>
      entity.kind === ENTITY_KIND.AGENT && entity.agentId === "a-manager"
        ? {
            kind: CHIP_MARK.MANAGER,
            face: { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.PINK },
            working: true,
          }
        : undefined;

    expect(pillLook(pill, READING, markOf)).toMatchObject({
      words: "Release manager",
      glyph: "ManagerFaces/cat-rest-pink",
    });
  });

  it("draws a Manager's pill that wears an emoji with its emoji, never its character alone", () => {
    const pill = mentionPill("Release manager", "https://vespin.dev/stage/agent/a-manager");

    const markOf: ChipMarkOf = () => ({
      kind: CHIP_MARK.MANAGER,
      face: {
        character: MANAGER_FACE_CHARACTER.CAT,
        color: MANAGER_FACE_COLOR.PINK,
        emoji: "\u{1F680}",
      },
      working: false,
    });

    expect(pillLook(pill, READING, markOf)).toMatchObject({ emoji: "\u{1F680}" });
  });
});
