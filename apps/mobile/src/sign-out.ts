import { ACT_KIND } from "@repo/host/acts";
import { useRef } from "react";
import { useHostActs } from "./host/host-provider.js";
import { forgetKeptWorkspaceName } from "./kept-workspace-name.js";
import { clearAccountNotifications } from "./notifications.js";
import { forgetPictureFiles } from "./picture-files.js";
import { reregisterPushDevice, unregisterPushDevice, useFixtureRun } from "./push-device.js";
import { forgetServiceFiles } from "./service-file.js";
import { useWrite } from "./use-write.js";
import { forgetKeptViewChoices } from "./view-choices.js";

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
          () =>
            Promise.all([
              Promise.resolve()
                .then(() => {
                  forgetKeptWorkspaceName();
                  forgetKeptViewChoices();
                })
                .catch((cause: unknown) =>
                  console.error(
                    "The account's kept workspace name and view were not let go.",
                    cause,
                  ),
                ),
              clearAccountNotifications().catch((cause: unknown) =>
                console.error("The account's notifications were not cleared.", cause),
              ),
              forgetPictureFiles().catch((cause: unknown) =>
                console.error("The account's pictures were not let go.", cause),
              ),
              Promise.resolve()
                .then(forgetServiceFiles)
                .catch((cause: unknown) =>
                  console.error("The account's downloaded files were not let go.", cause),
                ),
            ]).then(() => undefined),
          (cause: unknown) => {
            reregisterPushDevice(acts, fixture).catch(() => undefined);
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
