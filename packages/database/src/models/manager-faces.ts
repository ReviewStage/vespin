import { createHash } from "node:crypto";
import { AGENT_KIND } from "@repo/features/agent-wire";
import {
  drawableManagerFace,
  MANAGER_FACE_CHARACTER,
  MANAGER_FACE_COLOR,
  MANAGER_FACE_PICK_COLORS,
  type ManagerFace,
  type ManagerFaceColor,
  managerFaceSchema,
} from "@repo/features/manager-face";
import { and, eq, isNotNull, isNull, ne } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";

const EMOJI = [
  "🦊",
  "🐼",
  "🐨",
  "🐯",
  "🦁",
  "🐸",
  "🐙",
  "🦉",
  "🐧",
  "🐢",
  "🐳",
  "🐬",
  "🦋",
  "🐝",
  "🦄",
  "🦖",
  "🌵",
  "🌻",
  "🍀",
  "🍄",
  "🌈",
  "🌊",
  "🍋",
  "🍉",
  "🍒",
  "🥑",
  "🥨",
  "🍩",
  "🚀",
  "⛵",
  "🎈",
  "🎸",
  "🎲",
  "🧩",
  "🧭",
  "🔭",
  "💎",
  "🪁",
] as const;

const COLORS = MANAGER_FACE_PICK_COLORS;

const FACES: readonly ManagerFace[] = COLORS.flatMap((_, diagonal) =>
  EMOJI.map((emoji, step) => ({
    character: MANAGER_FACE_CHARACTER.GHOST,
    color: COLORS[(step + diagonal) % COLORS.length] ?? MANAGER_FACE_COLOR.YELLOW,
    emoji,
  })),
);

const FACE_SEED_DIGITS = 8;

function seedOf(agentId: string): number {
  const digest = createHash("md5").update(agentId).digest("hex");

  return Number.parseInt(digest.slice(0, FACE_SEED_DIGITS), 16) % FACES.length;
}

function drawnColor(color: ManagerFaceColor): ManagerFaceColor {
  return color === MANAGER_FACE_COLOR.PEACH ? MANAGER_FACE_COLOR.ORANGE : color;
}

function faceFor(agentId: string, worn: readonly ManagerFace[]): ManagerFace {
  const seed = seedOf(agentId);

  const unwornEmoji = (face: ManagerFace) => !worn.some((other) => other.emoji === face.emoji);

  const unwornPair = (face: ManagerFace) =>
    !worn.some((other) => other.emoji === face.emoji && drawnColor(other.color) === face.color);

  const walk = [...FACES.slice(seed), ...FACES.slice(0, seed)];
  const picked = walk.find(unwornEmoji) ?? walk.find(unwornPair) ?? walk[0];

  if (picked === undefined) throw new Error("the faces are empty");

  return picked;
}

const findWornFaces = SqlSchema.findAll({
  Request: Schema.Struct({ agentId: Schema.String, workspaceId: Schema.String }),
  Result: Schema.Struct({ face: managerFaceSchema }),
  execute: ({ agentId, workspaceId }) =>
    Database.use((db) =>
      db
        .select({ face: agentTable.face })
        .from(agentTable)
        .where(
          and(
            eq(agentTable.organizationId, workspaceId),
            eq(agentTable.kind, AGENT_KIND.MANAGER),
            isNull(agentTable.archivedAt),
            isNotNull(agentTable.face),
            ne(agentTable.id, agentId),
          ),
        ),
    ),
});

const storeFace = SqlSchema.void({
  Request: Schema.Struct({ agentId: Schema.String, face: managerFaceSchema }),
  execute: ({ agentId, face }) =>
    Database.use((db) => db.update(agentTable).set({ face }).where(eq(agentTable.id, agentId))),
});

export const pickManagerFace = (
  agentId: string,
  workspaceId: string,
  picked: ManagerFace | undefined,
): Effect.Effect<ManagerFace, StoreFailure, DatabaseServices> =>
  Effect.gen(function* () {
    if (picked !== undefined) {
      const drawable = drawableManagerFace(picked);
      yield* storeFace({ agentId, face: drawable });

      return drawable;
    }

    const client = yield* SqlClient.SqlClient;
    yield* client`select pg_advisory_xact_lock(hashtextextended(${workspaceId}, 41))`;

    const worn = yield* findWornFaces({ agentId, workspaceId });

    const face = faceFor(
      agentId,
      worn.map((row) => row.face),
    );

    yield* storeFace({ agentId, face });

    return face;
  });
