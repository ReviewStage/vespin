import { hostUserCodeOf } from "@repo/features/host-wire";
import { heldValue, useHeldValue } from "@repo/ui-native";
import { useRouter } from "expo-router";
import { useEffect } from "react";
import { launchHostConnect } from "./host/launch-arguments.js";
import { SETTINGS_ROUTE } from "./settings-button.js";

const handed = heldValue<string | undefined>(undefined);

let launchHanded = false;

export function handHostConnect(code: string): void {
  handed.set(code);
}

export function useHostConnectLink(open: boolean): void {
  const router = useRouter();
  const code = useHeldValue(handed);
  useEffect(() => {
    if (launchHanded) return;
    launchHanded = true;
    const launched = hostUserCodeOf(launchHostConnect() ?? "");

    if (launched !== undefined) handHostConnect(launched);
  }, []);
  useEffect(() => {
    if (!open || code === undefined) return;
    handed.set(undefined);
    router.push(
      { pathname: SETTINGS_ROUTE.MACHINE_CONNECT, params: { code } },
      { withAnchor: true },
    );
  }, [open, code, router]);
}
