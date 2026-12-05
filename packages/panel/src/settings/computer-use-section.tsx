import { signedInAccountId } from "@repo/credentials/snapshot";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ACT_KIND } from "@repo/host/acts";
import type { ComputerUseStatus } from "@repo/host/contract";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { type GuidedPermission, MAC_PERMISSION } from "@repo/settings/mac-permissions";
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
import { usePermissionArt } from "./permission-art.js";
import type { SettingRefusal } from "./row-write.js";

const STATUS_READ_EVERY_MS = 1000;

interface ComputerUseRead {
  readonly status: ComputerUseStatus | undefined;
  readonly fresh: ComputerUseStatus | undefined;
  readonly readAgain: () => void;
}

export function useComputerUseStatus(background: boolean): ComputerUseRead {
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

const STATUS_KEY = {
  FULL_DISK_ACCESS: "fullDiskAccess",
  SCREEN_RECORDING: "screenRecording",
  ACCESSIBILITY: "accessibility",
} as const satisfies Record<string, keyof ComputerUseStatus["permissions"]>;

export const GUIDED_GRANTS = [
  {
    permission: MAC_PERMISSION.FULL_DISK_ACCESS,
    key: STATUS_KEY.FULL_DISK_ACCESS,
    icon: FullDiskAccessIcon,
    label: "Full Disk Access",
    purpose: "To let agents on this Mac open files in protected folders without asking each time.",
  },
  {
    permission: MAC_PERMISSION.SCREEN_RECORDING,
    key: STATUS_KEY.SCREEN_RECORDING,
    icon: ScreenRecordingIcon,
    label: "Screen Recording",
    purpose: "To let agents see the windows of the apps you allow.",
  },
  {
    permission: MAC_PERMISSION.ACCESSIBILITY,
    key: STATUS_KEY.ACCESSIBILITY,
    icon: AccessibilityIcon,
    label: "Accessibility",
    purpose: "To let agents click and type in the apps you allow.",
  },
] as const satisfies readonly {
  permission: GuidedPermission;
  key: keyof ComputerUseStatus["permissions"];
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
  const art = usePermissionArt();

  const { status, fresh, readAgain } = useComputerUseStatus(flow.open);

  const guiding = useMutation({
    mutationFn: (permission: GuidedPermission) =>
      askAct(ACT_KIND.PERMISSION_GUIDE_OPEN, { permission }),
    onSettled: readAgain,
  });

  const { mutate: openPane } = useMutation(pressMutation(ACT_KIND.PERMISSION_PANE_OPEN));

  const guideRefused: SettingRefusal | undefined =
    guiding.error === null
      ? undefined
      : { words: actFailureWords(guiding.error), cause: guiding.error };

  const permissions = status?.permissions;

  useForwardOnGrant(
    flow,
    GUIDED_GRANTS.map((grant) => fresh?.permissions[grant.key] ?? true),
  );

  if (permissions === undefined) return null;
  const missing = GUIDED_GRANTS.some((grant) => permissions[grant.key] === false);

  return (
    <>
      {GUIDED_GRANTS.map((grant) => (
        <PermissionRow
          key={grant.key}
          mark={<PermissionMark glyph={<grant.icon />} symbol={art.symbolOf(grant.permission)} />}
          label={grant.label}
          standing={grantStanding(permissions[grant.key])}
          purpose={grant.purpose}
          error={
            guiding.variables === grant.permission
              ? refusalShown(guideRefused, FAILURE_SURFACE.COMPUTER_USE_PERMISSIONS)
              : undefined
          }
          onGrant={flow.sent(
            () =>
              guiding.mutateAsync(grant.permission).then(
                () => undefined,
                () => undefined,
              ),
            missing,
          )}
          onOpenSettings={() => openPane({ permission: grant.permission })}
        />
      ))}
    </>
  );
}
