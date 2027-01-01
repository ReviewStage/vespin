import { describe, expect, it } from "@effect/vitest";
import {
  drawableManagerFace,
  MANAGER_FACE_CHARACTER,
  MANAGER_FACE_COLOR,
  type ManagerFace,
  managerFacePickSchema,
} from "@repo/features/manager-face";
import { eq } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
import { getTestDB, openAccount, openManagerAgent, openWorkspace } from "../../testing/index.js";
import { pickManagerFace } from "../manager-faces.js";

const wear = (agentId: string, face: ManagerFace) =>
  Database.use((db) => db.update(agentTable).set({ face }).where(eq(agentTable.id, agentId)));

const faceWornBy = (agentId: string) =>
  Database.use((db) =>
    db.select({ face: agentTable.face }).from(agentTable).where(eq(agentTable.id, agentId)),
  ).pipe(Effect.map((rows) => rows[0]?.face));

it.layer(getTestDB())("the face a manager starts with", (it) => {
  describe("with no face picked", () => {
    it.effect("is an emoji no other manager wears, and leaves a character face as it was", () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const workspace = yield* openWorkspace(owner);

        const [made, character, other, another] = yield* Effect.all([
          openManagerAgent(owner, workspace),
          openManagerAgent(owner, workspace),
          openManagerAgent(owner, workspace),
          openManagerAgent(owner, workspace),
        ]);

        const cat = { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.PEACH };
        yield* wear(character.id, cat);

        const first = yield* pickManagerFace(made.id, workspace, undefined);
        yield* wear(other.id, first);
        const second = yield* pickManagerFace(made.id, workspace, undefined);

        const { RED, BLUE } = MANAGER_FACE_COLOR;
        yield* wear(another.id, { ...second, color: second.color === RED ? BLUE : RED });
        const third = yield* pickManagerFace(made.id, workspace, undefined);

        for (const face of [first, second, third]) {
          expect(face.emoji).toBeDefined();
          expect(Schema.is(managerFacePickSchema)(face)).toBe(true);
          expect(drawableManagerFace(face)).toEqual(face);
        }

        expect(new Set([first.emoji, second.emoji, third.emoji]).size).toBe(3);
        expect(yield* faceWornBy(made.id)).toEqual(third);
        expect(yield* faceWornBy(character.id)).toEqual(cat);
      }),
    );
  });

  it.effect("is the character picked, when one is", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const workspace = yield* openWorkspace(owner);
      const made = yield* openManagerAgent(owner, workspace);
      const cat = { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.TEAL };

      expect(yield* pickManagerFace(made.id, workspace, cat)).toEqual(cat);
      expect(yield* faceWornBy(made.id)).toEqual(cat);
    }),
  );
});
