import { DEVICE_ARCH, DEVICE_PLATFORM } from "@repo/features/device-agent-wire";
import { Effect } from "effect";
import { Database } from "../core/query.js";
import { Redis, type RedisFailure } from "../core/redis.js";
import { type DeviceDatabase, scopedDb } from "../core/scoped-db.js";
import type { DeviceRegistration } from "../models/device-store.js";
import { deviceListenerKey } from "../models/machine-listeners.js";

export const DEVICE_LAYOUT: DeviceRegistration = {
  platform: DEVICE_PLATFORM.DARWIN,
  arch: DEVICE_ARCH.ARM64,
  home: "/Users/fixture",
  tempFolder: "/var/folders/fx/fixture/T/vespin",
  attachmentsFolder: "/Users/fixture/.local/state/vespin-host/attachments",
  claudeExecutable: "/Applications/Vespin.app/Contents/Resources/claude-code/cli.js",
};

export function deviceDb(
  userId: string,
  deviceId: string,
): Effect.Effect<DeviceDatabase, never, Database> {
  return Effect.map(Database, (db) => scopedDb(db).forDevice({ userId, deviceId }));
}

export function machineGoesQuiet(deviceId: string): Effect.Effect<void, RedisFailure, Redis> {
  return Redis.use(({ use }) =>
    Effect.asVoid(use((client) => client.pexpireat(deviceListenerKey(deviceId), 1))),
  );
}
