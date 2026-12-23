import {
  HARNESS_INFO,
  HARNESSES_DRAWN,
  keyStanding,
  keysOf,
  planStanding,
  plansOf,
} from "@repo/features/agent-credentials-model";
import {
  type OtherWorkspaceProviders,
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_STATUS,
  type ProviderKeyProvider,
  type ProviderKeysAnswer,
} from "@repo/features/provider-key-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ACT_KIND } from "@repo/host/acts";
import {
  BANNER_LOOK,
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  Checkbox,
  GAP,
  NoticeCard,
  PlugIcon,
  SETTINGS_ROW_CONTROLS,
  SettingsRow,
  SettingsSection,
  Stack,
} from "@repo/ui";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { useMutation } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { actMutation } from "../act-mutations.js";
import { rejectedWith, useRefusalToast } from "./instant-writes.js";

export const COPY_CONNECTIONS_FAILED = "Couldn't add your connections. Try again.";

export function connectedProvidersOf(
  answer: ProviderKeysAnswer | undefined,
): readonly ProviderKeyProvider[] {
  if (answer === undefined) return [];

  return HARNESSES_DRAWN.filter(
    (provider) =>
      plansOf(answer, provider).some(
        (plan) =>
          plan.kind !== PROVIDER_KEY_KIND.CHATGPT_OAUTH &&
          planStanding(plan) &&
          plan.status !== PROVIDER_KEY_STATUS.LIMIT_REACHED,
      ) || keysOf(answer, provider).some((key) => keyStanding(key.status)),
  );
}

function joinProviders(providers: readonly ProviderKeyProvider[]): string {
  const ordered = HARNESSES_DRAWN.filter((provider) => providers.includes(provider));

  const names = (ordered.length > 0 ? ordered : providers).map(
    (provider) => HARNESS_INFO[provider].name,
  );

  if (names.length <= 1) return names[0] ?? "";

  if (names.length === 2) return `${names[0]} & ${names[1]}`;

  return `${names.slice(0, -1).join(", ")} & ${names[names.length - 1]}`;
}

function carryOverTitle(source: OtherWorkspaceProviders): React.JSX.Element {
  const count = source.providers.length;
  const noun = count === 1 ? "connection" : "connections";

  return (
    <>
      {`Use your existing ${joinProviders(source.providers)} ${noun} from `}
      <ReplayMask>{source.workspaceName}</ReplayMask>
    </>
  );
}

export function addFromLabel(source: OtherWorkspaceProviders): React.JSX.Element {
  return (
    <>
      {"Add from "}
      <ReplayMask>{source.workspaceName}</ReplayMask>
    </>
  );
}

export interface CopyConnectionsState {
  readonly copyingFrom: string | undefined;
  readonly copy: (sourceWorkspaceId: string) => Promise<void>;
}

export function useCopyConnections(workspaceId: string | undefined): CopyConnectionsState {
  const { mutateAsync: copyProviderKeys } = useMutation(actMutation(ACT_KIND.PROVIDER_KEYS_COPY));
  const refusalToast = useRefusalToast(FAILURE_SURFACE.AGENT_KEY_SAVE);
  const [copyingFrom, setCopyingFrom] = useState<string | undefined>(undefined);

  const copy = useCallback(
    async (sourceWorkspaceId: string) => {
      if (workspaceId === undefined || copyingFrom !== undefined) return;
      setCopyingFrom(sourceWorkspaceId);

      try {
        const answer = await copyProviderKeys({ sourceWorkspaceId, workspaceId });

        if ("failure" in answer) refusalToast(rejectedWith(COPY_CONNECTIONS_FAILED));
      } catch {
        refusalToast(rejectedWith(COPY_CONNECTIONS_FAILED));
      } finally {
        setCopyingFrom(undefined);
      }
    },
    [workspaceId, copyingFrom, copyProviderKeys, refusalToast],
  );

  return { copyingFrom, copy };
}

export function CarryOverCard({
  sources,
  workspaceId,
}: {
  sources: readonly OtherWorkspaceProviders[];
  workspaceId: string;
}): React.JSX.Element | null {
  const { copyingFrom, copy } = useCopyConnections(workspaceId);

  if (sources.length === 0) return null;

  return (
    <Stack gap={GAP.SECTION}>
      {sources.map((source) => {
        const copying = copyingFrom === source.workspaceId;

        return (
          <NoticeCard
            key={source.workspaceId}
            look={BANNER_LOOK.CARD}
            glyph={<PlugIcon />}
            title={carryOverTitle(source)}
            actions={
              <Button
                size={BUTTON_SIZE.CONTROL}
                variant={BUTTON_VARIANT.PRIMARY}
                busy={copying}
                busyLabel="Adding"
                disabled={copyingFrom !== undefined}
                onClick={() => void copy(source.workspaceId)}
              >
                {addFromLabel(source)}
              </Button>
            }
          />
        );
      })}
    </Stack>
  );
}

export function CarryOverOption({
  source,
  checked,
  disabled,
  onChange,
}: {
  source: OtherWorkspaceProviders;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}): React.JSX.Element {
  return (
    <SettingsSection>
      <SettingsRow
        leading={<PlugIcon />}
        controls={SETTINGS_ROW_CONTROLS.BESIDE}
        labelsControl
        label={carryOverTitle(source)}
      >
        {(control) => (
          <Checkbox
            id={control.controlId}
            label="Use existing connections"
            checked={checked}
            disabled={disabled}
            onChange={onChange}
          />
        )}
      </SettingsRow>
    </SettingsSection>
  );
}
