import { PRODUCT_SURFACE } from "@repo/features/analytics";
import { TranscriptWarmup } from "@repo/ui-native";
import { useCallback, useEffect, useState } from "react";
import { surfaceOpenedYet } from "./surface-open.js";
import { useLastPrepared } from "./tab-prepare.js";
import { touchQuietFor } from "./touch-quiet.js";

const QUIET_MS = 1_500;

const RETRY_MS = 1_000;

const RETRIES = 30;

const WARMUP = {
  WAITING: "waiting",
  WARMING: "warming",
  DONE: "done",
} as const;

type Warmup = (typeof WARMUP)[keyof typeof WARMUP];

let warmedThisLaunch = false;

function chatOpened(): boolean {
  return surfaceOpenedYet(PRODUCT_SURFACE.MANAGER) || surfaceOpenedYet(PRODUCT_SURFACE.AGENT);
}

export function ChatWarmup() {
  const [skipped] = useState(() => warmedThisLaunch || chatOpened());
  const { prepared, onPrepared } = useLastPrepared(!skipped);
  const [phase, setPhase] = useState<Warmup>(WARMUP.WAITING);

  useEffect(() => {
    if (!prepared || phase !== WARMUP.WAITING) return undefined;
    let tries = RETRIES;
    let idle: number | undefined;
    let lapse: ReturnType<typeof setTimeout> | undefined;

    const look = () => {
      if (warmedThisLaunch || chatOpened() || tries <= 0) {
        setPhase(WARMUP.DONE);
        onPrepared();

        return;
      }

      if (touchQuietFor(QUIET_MS)) {
        warmedThisLaunch = true;
        setPhase(WARMUP.WARMING);

        return;
      }

      tries -= 1;
      lapse = setTimeout(() => {
        idle = requestIdleCallback(look, { timeout: RETRY_MS });
      }, RETRY_MS);
    };

    look();

    return () => {
      clearTimeout(lapse);

      if (idle !== undefined) cancelIdleCallback(idle);
    };
  }, [prepared, phase, onPrepared]);

  const warmed = useCallback(() => {
    setPhase(WARMUP.DONE);
    onPrepared();
  }, [onPrepared]);

  return phase === WARMUP.WARMING ? <TranscriptWarmup onDone={warmed} /> : null;
}
