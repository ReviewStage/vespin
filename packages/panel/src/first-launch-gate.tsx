import { FIRST_LAUNCH_LOOK, FirstLaunch, type FirstLaunchLook, type Profile } from "@repo/ui";
import { useState } from "react";
import { appPlatform } from "./app-platform.js";
import { readKeptText, writeKeptText } from "./kept-storage.js";

export const FIRST_LAUNCH_KEPT = "vespin.firstLaunch.shown";

const SHOWN = "1";

export interface FirstLaunchAsk {
  readonly profile: Profile;
  readonly replay: boolean;
  readonly look?: FirstLaunchLook | undefined;
}

interface FirstLaunchGateProps {
  signedOut: boolean;
  fixture: boolean;
}

function playsNow({ signedOut, fixture }: FirstLaunchGateProps, ask: FirstLaunchAsk): boolean {
  if (ask.replay) return true;

  if (fixture || readKeptText(FIRST_LAUNCH_KEPT) === SHOWN) return false;

  if (!signedOut) {
    writeKeptText(FIRST_LAUNCH_KEPT, SHOWN);

    return false;
  }

  return true;
}

export function FirstLaunchGate(props: FirstLaunchGateProps): React.JSX.Element | null {
  const [ask] = useState(() => appPlatform().firstLaunch?.());
  const [playing, setPlaying] = useState(() => ask !== undefined && playsNow(props, ask));

  if (ask === undefined || !playing) return null;

  return (
    <FirstLaunch
      look={ask.look ?? FIRST_LAUNCH_LOOK.BEAM}
      profile={ask.profile}
      onDone={() => {
        writeKeptText(FIRST_LAUNCH_KEPT, SHOWN);
        setPlaying(false);
      }}
    />
  );
}
