import { Predicate, Schema } from "effect";
import type { AccountDatabase, DeviceDatabase, MemberDatabase } from "./scoped-db.js";

export const MemberDatabaseSchema = Schema.declare((value): value is MemberDatabase =>
  Predicate.hasProperty(value, "userId"),
);

export const AccountDatabaseSchema = Schema.declare((value): value is AccountDatabase =>
  Predicate.hasProperty(value, "userId"),
);

export const DeviceDatabaseSchema = Schema.declare((value): value is DeviceDatabase =>
  Predicate.hasProperty(value, "deviceId"),
);
