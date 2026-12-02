import { IOS_TAB, type IosTab } from "@repo/features/ios-app-links";
import { selectAppSettingsView } from "@repo/host/app-state-reads";
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { Settings } from "react-native";
import { appStateQuery } from "../host/app-state-query.js";

const KEPT = { KEY: "keptInboxTab", OFF: "off", ON: "on" } as const;

export function useInboxShown(): boolean {
  const { data: inbox } = useQuery({
    ...appStateQuery,
    select: (state) => selectAppSettingsView(state)?.inbox,
  });

  return inbox !== false;
}

export function useKeepInboxShown(shown: boolean): void {
  useEffect(() => {
    Settings.set({ [KEPT.KEY]: shown ? KEPT.ON : KEPT.OFF });
  }, [shown]);
}

export function inboxShownKept(): boolean {
  return Settings.get(KEPT.KEY) !== KEPT.OFF;
}

export function standingWithoutInbox(
  standing: IosTab | undefined,
  shown: boolean,
): IosTab | undefined {
  return standing ?? (shown ? undefined : IOS_TAB.TASKS);
}
