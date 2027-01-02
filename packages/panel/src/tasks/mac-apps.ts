import type { MachineAllowedAppsAnswer } from "@repo/features/host-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { MacApp } from "@repo/host/contract";
import { HOST_CAPABILITY } from "@repo/settings";
import { PICTURE_STATE } from "@repo/ui/picture-read";
import { queryOptions, skipToken, useQuery, useQueryClient } from "@tanstack/react-query";
import { askAct } from "../act.js";
import { QUERY_ROOT } from "../query-keys.js";
import { selectCapability, useAppStateSlice } from "../use-app-state.js";
import { useKeptPicture } from "./agent-pictures.js";

const APPS_FRESH_MS = 30_000;

const NO_APPS: readonly MacApp[] = [];

type MachineAllowedApps = MachineAllowedAppsAnswer["machines"][number];

const NO_MACHINES: readonly MachineAllowedApps[] = [];

function iconQuery(app: string, reads: boolean) {
  return queryOptions({
    queryKey: [QUERY_ROOT.COMPUTER_USE_APP_ICON, app],
    queryFn: reads ? () => askAct(ACT_KIND.COMPUTER_USE_APP_ICON, { app }) : skipToken,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });
}

export function macAppIconAddress(iconPng: string | undefined): string | undefined {
  return iconPng === undefined ? undefined : `data:image/png;base64,${iconPng}`;
}

export function useMacAppsReadable(): boolean {
  return useAppStateSlice(selectCapability(HOST_CAPABILITY.MACHINE_COMMANDS)) === true;
}

export interface MacAppsRead {
  readonly apps: readonly MacApp[];
  readonly reading: boolean;
  readonly failed: boolean;
  readonly retry: () => void;
}

export function useMacApps(asked: boolean): MacAppsRead {
  const readable = useMacAppsReadable();
  const queryClient = useQueryClient();
  const reads = asked && readable;

  const apps = useQuery({
    queryKey: [QUERY_ROOT.COMPUTER_USE_APPS],
    queryFn: async () => {
      const answer = await askAct(ACT_KIND.COMPUTER_USE_APPS, {});

      for (const app of answer.apps) {
        if (app.iconPng === undefined) continue;
        queryClient.setQueryData(iconQuery(app.bundleId ?? app.name, true).queryKey, {
          iconPng: app.iconPng,
        });
      }

      return answer.apps;
    },
    enabled: reads,
    staleTime: APPS_FRESH_MS,
    retry: false,
  });

  return {
    apps: reads ? (apps.data ?? NO_APPS) : NO_APPS,
    reading: reads && apps.isPending && !apps.isError,
    failed: reads && apps.isError && !apps.isFetching,
    retry: () => void apps.refetch(),
  };
}

export function useMacAppIcon(app: string): string | undefined {
  const readable = useMacAppsReadable();

  return macAppIconAddress(useQuery(iconQuery(app, readable)).data?.iconPng);
}

function allowedAppsQuery(reads: boolean) {
  return queryOptions({
    queryKey: [QUERY_ROOT.MACHINE_ALLOWED_APPS],
    queryFn: async () => {
      const answer = await askAct(ACT_KIND.HOSTS_ALLOWED_APPS, {});

      if ("failure" in answer) throw new Error("The apps your machines allow could not be read.");

      return answer.machines;
    },
    enabled: reads,
    staleTime: APPS_FRESH_MS,
    retry: false,
  });
}

export interface AllowedAppsRead {
  readonly machines: readonly MachineAllowedApps[];
  readonly reading: boolean;
  readonly failed: boolean;
  readonly retry: () => void;
}

export function useAllowedApps(asked: boolean): AllowedAppsRead {
  const reads = asked;
  const machines = useQuery(allowedAppsQuery(reads));

  return {
    machines: reads ? (machines.data ?? NO_MACHINES) : NO_MACHINES,
    reading: reads && machines.isPending && !machines.isError,
    failed: reads && machines.isError && !machines.isFetching,
    retry: () => void machines.refetch(),
  };
}

const ASKED_ICON_MISSING_MS = 5 * 60_000;

export function useAskedAppIcon(app: string, asks: boolean): string | undefined {
  const onMac = useMacAppsReadable();
  const reads = asks && !onMac;

  const icon = useQuery({
    queryKey: [QUERY_ROOT.MAC_APP_ICON_ASKED, app],
    queryFn: async () => {
      const answer = await askAct(ACT_KIND.HOSTS_APP_ICON, { app });

      if ("failure" in answer) throw new Error("The app's icon could not be read.");

      return answer.iconPng ?? null;
    },
    enabled: reads,
    staleTime: (query) =>
      query.state.data === null ? ASKED_ICON_MISSING_MS : Number.POSITIVE_INFINITY,
    retry: false,
  }).data;

  return reads ? macAppIconAddress(icon ?? undefined) : undefined;
}

export function useAllowedAppIcon(app: string): string | undefined {
  const onMac = useMacAppsReadable();
  const reads = !onMac;

  const icon = useQuery({
    ...allowedAppsQuery(reads),
    select: (machines) =>
      machines
        .flatMap((machine) => machine.looks ?? [])
        .find((look) => look.app === app && look.iconPng !== undefined)?.iconPng,
  }).data;

  return reads ? macAppIconAddress(icon) : undefined;
}

export function useMacAppIconAddress(app: string, kept: string | undefined): string | undefined {
  const onMac = useMacAppIcon(app);
  const posted = useAllowedAppIcon(app);
  const own = onMac ?? posted;
  const keptState = useKeptPicture(own === undefined ? kept : undefined);
  const keptUrl = keptState.kind === PICTURE_STATE.READY ? keptState.url : undefined;
  const asked = useAskedAppIcon(app, own === undefined && kept === undefined);

  return own ?? keptUrl ?? asked;
}
