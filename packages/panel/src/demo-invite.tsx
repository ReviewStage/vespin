import { useEffect, useSyncExternalStore } from "react";
import { DemoInviteDialog } from "./demo-invite-dialog.js";
import { DEMO_WEB_PATH, selectDemoRun } from "./demo-run.js";
import { divertDangerToasts } from "./toast.js";
import { selectFixtureStaged, useAppStateSlice } from "./use-app-state.js";

const readers = new Set<() => void>();

let invited = false;

function told(next: boolean): void {
  if (next === invited) return;
  invited = next;

  for (const reader of readers) reader();
}

function subscribe(reader: () => void): () => void {
  readers.add(reader);

  return () => readers.delete(reader);
}

export function inviteFromDemo(): void {
  told(true);
}

export function useInDemo(): boolean {
  return useAppStateSlice(selectDemoRun) === true;
}

export function useStagedSkip(): () => boolean {
  const staged = useAppStateSlice(selectFixtureStaged) === true;
  const demo = useInDemo();

  return () => {
    if (staged && demo) inviteFromDemo();

    return staged;
  };
}

export function DemoInvite(): React.JSX.Element | null {
  const demo = useInDemo();
  const open = useSyncExternalStore(subscribe, () => invited);
  useEffect(() => (demo ? divertDangerToasts(inviteFromDemo) : undefined), [demo]);

  if (!demo) return null;

  return <DemoInviteDialog open={open} webHref={DEMO_WEB_PATH} onDismiss={() => told(false)} />;
}
