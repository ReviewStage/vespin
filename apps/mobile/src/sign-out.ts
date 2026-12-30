import { ACT_KIND } from "@repo/host/acts";
import { useRef } from "react";
import { useHostActs } from "./host/host-provider.js";
import { reregisterPushDevice, unregisterPushDevice, useFixtureRun } from "./push-device.js";
import { useWrite } from "./use-write.js";

interface SignOutSaying {
  readonly inPlace?: ((words: string) => void) | undefined;
}

export function useSignOut(): (saying?: SignOutSaying) => Promise<boolean> {
  const acts = useHostActs();
  const write = useWrite();
  const fixture = useFixtureRun();
  const signingOut = useRef(false);

  return (saying = {}) => {
    if (signingOut.current) return Promise.resolve(false);

    const signOut = () => {
      if (signingOut.current) return Promise.resolve();
      signingOut.current = true;

      return unregisterPushDevice(acts, fixture)
        .then(() => acts[ACT_KIND.ACCOUNT_SIGN_OUT]())
        .then(
          () => undefined,
          (cause: unknown) => {
            void reregisterPushDevice(acts, fixture);
            throw cause;
          },
        )
        .finally(() => {
          signingOut.current = false;
        });
    };

    return write(signOut, { inPlace: saying.inPlace, retry: saying.inPlace === undefined });
  };
}
