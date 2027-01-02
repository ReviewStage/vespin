import { createHmac } from "node:crypto";
import fs from "node:fs";
import { DEVICE_MODEL_MAX_CHARS, type DeviceMachine } from "@repo/features/device-agent-wire";
import { Effect } from "effect";
import type { ChildProcessSpawner } from "effect/process";
import { printedInTime } from "./printed.js";

const APP_KEY = Buffer.from("03efad7e1cf04d1592434cb89b617d34", "hex");

const MAC_UUID =
  /"IOPlatformUUID" = "([0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12})"/u;

const MAC_PRODUCT_NAME = /"product-name" = <"([^"]+)">/u;

const LINUX_MACHINE_ID = /^[0-9a-f]{32}$/u;

const LINUX_MACHINE_ID_FILES = ["/etc/machine-id", "/var/lib/dbus/machine-id"] as const;

function held(file: string): string {
  try {
    return fs.readFileSync(file, "utf8").trim();
  } catch {
    return "";
  }
}

function keyed(raw: string): string {
  return createHmac("sha256", APP_KEY).update(raw.toLowerCase()).digest("hex");
}

function machineOf(raw: string | undefined, model: string): DeviceMachine {
  return {
    ...(raw === undefined ? undefined : { machineId: keyed(raw) }),
    ...(model.length === 0 ? undefined : { model: model.slice(0, DEVICE_MODEL_MAX_CHARS) }),
  };
}

export const macMachine: Effect.Effect<
  DeviceMachine,
  never,
  ChildProcessSpawner.ChildProcessSpawner
> = Effect.gen(function* () {
  const platform = yield* printedInTime("/usr/sbin/ioreg", [
    "-rd1",
    "-c",
    "IOPlatformExpertDevice",
  ]);

  const productName = MAC_PRODUCT_NAME.exec(platform)?.[1]?.replaceAll("\0", "").trim() ?? "";

  const model =
    productName.length > 0
      ? productName
      : yield* printedInTime("/usr/sbin/sysctl", ["-n", "hw.model"]);

  return machineOf(MAC_UUID.exec(platform)?.[1], model);
});

export const linuxMachine: Effect.Effect<DeviceMachine> = Effect.sync(() => {
  const raw = LINUX_MACHINE_ID_FILES.map(held).find((id) => LINUX_MACHINE_ID.test(id));

  return machineOf(raw, "");
});
