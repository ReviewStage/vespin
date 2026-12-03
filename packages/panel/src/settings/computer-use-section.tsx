import { signedInAccountId } from "@repo/credentials/snapshot";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ACT_KIND } from "@repo/host/acts";
import type { ComputerUseStatus } from "@repo/host/contract";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { AccessibilityIcon, ScreenRecordingIcon } from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { actFailureWords, askAct } from "../act.js";
import { pressMutation } from "../act-mutations.js";
import { refusalShown } from "../failure-report.js";
import { computerUseStatusQuery, computerUseStatusRetryMutation, useHeld } from "../live-reads.js";
import { QUERY_ROOT } from "../query-keys.js";
import { selectAccount, useAppStateSlice } from "../use-app-state.js";
import { useForwardOnGrant, useGrantFlow } from "./forward-on-grant.js";
import { PERMISSION_STANDING, PermissionRow } from "./permission-row.js";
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

const COMPUTER_USE_GRANTS = [
  {
    key: "screenRecording",
    icon: ScreenRecordingIcon,
    label: "Screen Recording",
    purpose: "To let agents see the windows of the apps you allow.",
  },
  {
    key: "accessibility",
    icon: AccessibilityIcon,
    label: "Accessibility",
    purpose: "To let agents click and type in the apps you allow.",
  },
] as const satisfies readonly {
  key: keyof ComputerUseStatus["permissions"];
  icon: () => React.JSX.Element;
  label: string;
  purpose: string;
}[];

export function ComputerUsePermissionRows(): React.JSX.Element | null {
  const flow = useGrantFlow();

  const { status, fresh, readAgain } = useComputerUseStatus(flow.open);

  const asking = useMutation({
    mutationFn: () => askAct(ACT_KIND.COMPUTER_USE_ASK_PERMISSIONS, {}),
    onSettled: readAgain,
  });

  const { mutate: openScreenRecordingSettings } = useMutation(
    pressMutation(ACT_KIND.SCREEN_RECORDING_OPEN_SETTINGS),
  );

  const { mutate: openAccessibilitySettings } = useMutation(
    pressMutation(ACT_KIND.ACCESSIBILITY_OPEN_SETTINGS),
  );

  const openSettings = {
    screenRecording: () => openScreenRecordingSettings(),
    accessibility: () => openAccessibilitySettings(),
  } as const satisfies Record<(typeof COMPUTER_USE_GRANTS)[number]["key"], () => void>;

  const askRefused: SettingRefusal | undefined =
    asking.error === null
      ? undefined
      : { words: actFailureWords(asking.error), cause: asking.error };

  const permissions = status?.permissions;

  useForwardOnGrant(
    flow,
    COMPUTER_USE_GRANTS.map((grant) => fresh?.permissions[grant.key] ?? true),
  );

  if (permissions === undefined) return null;
  const firstMissing = COMPUTER_USE_GRANTS.find((grant) => !permissions[grant.key]);
  const missing = firstMissing !== undefined;

  return (
    <>
      {COMPUTER_USE_GRANTS.map((grant) => (
        <PermissionRow
          key={grant.key}
          icon={<grant.icon />}
          label={grant.label}
          standing={permissions[grant.key] ? PERMISSION_STANDING.ALLOWED : PERMISSION_STANDING.ASK}
          purpose={grant.purpose}
          error={
            firstMissing === grant
              ? refusalShown(askRefused, FAILURE_SURFACE.COMPUTER_USE_PERMISSIONS)
              : undefined
          }
          onOpenSettings={flow.sent(openSettings[grant.key], missing)}
          onAllow={flow.sent(
            () =>
              asking.mutateAsync().then(
                () => undefined,
                () => undefined,
              ),
            missing,
          )}
        />
      ))}
    </>
  );
}
