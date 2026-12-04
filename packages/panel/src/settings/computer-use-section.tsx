import { signedInAccountId } from "@repo/credentials/snapshot";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ACT_KIND } from "@repo/host/acts";
import type { ComputerUseStatus } from "@repo/host/contract";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import {
  AccessibilityIcon,
  FullDiskAccessIcon,
  PERMISSION_STANDING,
  PermissionMark,
  PermissionRow,
  type PermissionStanding,
  ScreenRecordingIcon,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { actFailureWords, askAct } from "../act.js";
import { pressMutation } from "../act-mutations.js";
import { refusalShown } from "../failure-report.js";
import { computerUseStatusQuery, computerUseStatusRetryMutation, useHeld } from "../live-reads.js";
import { QUERY_ROOT } from "../query-keys.js";
import { selectAccount, useAppStateSlice } from "../use-app-state.js";
import { useForwardOnGrant, useGrantFlow } from "./forward-on-grant.js";
import type { SettingRefusal } from "./row-write.js";

const STATUS_READ_EVERY_MS = 1000;

interface ComputerUseRead {
  readonly status: ComputerUseStatus | undefined;
  readonly fresh: ComputerUseStatus | undefined;
  readonly readAgain: () => void;
}

function useComputerUseStatus(background: boolean): ComputerUseRead {
  const accountId = signedInAccountId(useAppStateSlice(selectAccount));
  const held = useHeld(computerUseStatusQuery(accountId));
  const { mutateAsync: askAgain } = useMutation(computerUseStatusRetryMutation());

  useQuery({
    queryKey: [QUERY_ROOT.COMPUTER_USE_STATUS_ASKED, accountId],
    queryFn: () =>
      accountId === undefined ? null : askAgain({ userId: accountId }).then(() => null),
    enabled: accountId !== undefined,
    refetchInterval: STATUS_READ_EVERY_MS,
    refetchIntervalInBackground: background,
    notifyOnChangeProps: [],
  });

  return {
    status: heldValue(held),
    fresh: held.standing === HELD_STANDING.LIVE ? held.value : undefined,
    readAgain: () =>
      void (accountId === undefined
        ? undefined
        : askAgain({ userId: accountId }).catch(() => undefined)),
  };
}

const MAC_GRANT = {
  FULL_DISK_ACCESS: "fullDiskAccess",
  SCREEN_RECORDING: "screenRecording",
  ACCESSIBILITY: "accessibility",
} as const;

type MacGrant = (typeof MAC_GRANT)[keyof typeof MAC_GRANT];

const MAC_GRANTS = [
  {
    key: MAC_GRANT.FULL_DISK_ACCESS,
    icon: FullDiskAccessIcon,
    label: "Full Disk Access",
    purpose: "To let agents on this Mac open files in protected folders without asking each time.",
  },
  {
    key: MAC_GRANT.SCREEN_RECORDING,
    icon: ScreenRecordingIcon,
    label: "Screen Recording",
    purpose: "To let agents see the windows of the apps you allow.",
  },
  {
    key: MAC_GRANT.ACCESSIBILITY,
    icon: AccessibilityIcon,
    label: "Accessibility",
    purpose: "To let agents click and type in the apps you allow.",
  },
] as const satisfies readonly {
  key: MacGrant;
  icon: () => React.JSX.Element;
  label: string;
  purpose: string;
}[];

function grantStanding(held: boolean | undefined): PermissionStanding {
  if (held === undefined) return PERMISSION_STANDING.UNKNOWN;

  return held ? PERMISSION_STANDING.ALLOWED : PERMISSION_STANDING.ASK;
}

export function ComputerUsePermissionRows(): React.JSX.Element | null {
  const flow = useGrantFlow();

  const { status, fresh, readAgain } = useComputerUseStatus(flow.open);

  const asking = useMutation({
    mutationFn: () => askAct(ACT_KIND.COMPUTER_USE_ASK_PERMISSIONS, {}),
    onSettled: readAgain,
  });

  const { mutate: openFullDiskAccessSettings } = useMutation(
    pressMutation(ACT_KIND.FULL_DISK_ACCESS_OPEN_SETTINGS),
  );

  const askComputerUse = () =>
    asking.mutateAsync().then(
      () => undefined,
      () => undefined,
    );

  const grant = {
    [MAC_GRANT.FULL_DISK_ACCESS]: () => openFullDiskAccessSettings(),
    [MAC_GRANT.SCREEN_RECORDING]: askComputerUse,
    [MAC_GRANT.ACCESSIBILITY]: askComputerUse,
  } as const satisfies Record<MacGrant, () => Promise<void> | void>;

  const askRefused: SettingRefusal | undefined =
    asking.error === null
      ? undefined
      : { words: actFailureWords(asking.error), cause: asking.error };

  const permissions = status?.permissions;

  useForwardOnGrant(
    flow,
    MAC_GRANTS.map((entry) => fresh?.permissions[entry.key] ?? true),
  );

  if (permissions === undefined) return null;
  const missing = MAC_GRANTS.some((entry) => permissions[entry.key] === false);

  const firstComputerUseMissing = MAC_GRANTS.find(
    (entry) => entry.key !== MAC_GRANT.FULL_DISK_ACCESS && !permissions[entry.key],
  );

  return (
    <>
      {MAC_GRANTS.map((entry) => (
        <PermissionRow
          key={entry.key}
          mark={<PermissionMark glyph={<entry.icon />} />}
          label={entry.label}
          standing={grantStanding(permissions[entry.key])}
          purpose={entry.purpose}
          error={
            firstComputerUseMissing === entry
              ? refusalShown(askRefused, FAILURE_SURFACE.COMPUTER_USE_PERMISSIONS)
              : undefined
          }
          onGrant={flow.sent(grant[entry.key], missing)}
        />
      ))}
    </>
  );
}
