import { Predicate, Schema } from "effect";
import type { MemberDatabase } from "./scoped-db.js";

export const MemberDatabaseSchema = Schema.declare((value): value is MemberDatabase =>
  Predicate.hasProperty(value, "userId"),
);
