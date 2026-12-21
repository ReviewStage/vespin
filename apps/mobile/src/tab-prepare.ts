import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useLaunchSettled } from "./host/host-provider.js";
import { hearLaunchPhases, LAUNCH_PHASE, launchPhaseMs } from "./launch-phases.js";

const PREPARE_IDLE_TIMEOUT_MS = 1_000;

const UNSETTLED_PREPARE_MS = 15_000;

const UNSTOOD_PREPARE_MS = 60_000;

const waiting: (() => boolean)[] = [];

const waitingLast: (() => boolean)[] = [];

let preparing = false;

function prepareNext(): void {
  if (preparing) return;
  const next = waiting.shift() ?? waitingLast.shift();

  if (next === undefined) return;
  preparing = true;

  requestIdleCallback(
    () => {
      if (next()) return;
      preparing = false;
      prepareNext();
    },
    { timeout: PREPARE_IDLE_TIMEOUT_MS },
  );
}

function finishPrepare(): void {
  preparing = false;
  prepareNext();
}

function queuePrepare(prepare: () => boolean, queue = waiting): () => void {
  queue.push(prepare);
  prepareNext();

  return () => {
    const at = queue.indexOf(prepare);

    if (at >= 0) queue.splice(at, 1);
  };
}

function useLaunchDrawn(): boolean {
  const settled = useLaunchSettled();

  const frontStood = useSyncExternalStore(
    hearLaunchPhases,
    () =>
      launchPhaseMs(LAUNCH_PHASE.ROWS_DRAWN) !== undefined ||
      launchPhaseMs(LAUNCH_PHASE.FRONT_FAILED) !== undefined,
  );

  const [waited, wait] = useState(false);
  const [gaveUp, giveUp] = useState(false);

  useEffect(() => {
    const lapse = setTimeout(() => wait(true), UNSETTLED_PREPARE_MS);
    const stall = setTimeout(() => giveUp(true), UNSTOOD_PREPARE_MS);

    return () => {
      clearTimeout(lapse);
      clearTimeout(stall);
    };
  }, []);

  return (frontStood && (settled || waited)) || gaveUp;
}

export function useTabPrepared(shown: boolean, preparable: boolean) {
  const drawn = useLaunchDrawn();
  const [prepared, prepare] = useState(false);
  const mounted = useRef(true);
  const holding = useRef(false);

  const onPrepared = useCallback(() => {
    if (!holding.current) return;
    holding.current = false;
    finishPrepare();
  }, []);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
      onPrepared();
    };
  }, [onPrepared]);

  useEffect(() => {
    if (!preparable || !drawn || prepared || shown) return undefined;

    return queuePrepare(() => {
      if (!mounted.current) return false;
      holding.current = true;
      prepare(true);

      return true;
    });
  }, [preparable, drawn, prepared, shown]);

  return { prepared, onPrepared };
}

export function useLastPrepared(preparable: boolean) {
  const drawn = useLaunchDrawn();
  const [prepared, prepare] = useState(false);
  const mounted = useRef(true);
  const holding = useRef(false);

  const onPrepared = useCallback(() => {
    if (!holding.current) return;
    holding.current = false;
    finishPrepare();
  }, []);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
      onPrepared();
    };
  }, [onPrepared]);

  useEffect(() => {
    if (!preparable || !drawn || prepared) return undefined;

    return queuePrepare(() => {
      if (!mounted.current) return false;
      holding.current = true;
      prepare(true);

      return true;
    }, waitingLast);
  }, [preparable, drawn, prepared]);

  return { prepared, onPrepared };
}
