import { HARNESS_INFO, HARNESSES_DRAWN } from "@repo/features/agent-credentials-model";
import {
  hasConnectedProvider,
  type OtherWorkspaceProviders,
  type ProviderKeysAnswer,
} from "@repo/features/provider-key-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ACT_KIND } from "@repo/host/acts";
import {
  Badge,
  BUTTON_VARIANT,
  Button,
  CARD_LOOK,
  CARD_PADDING,
  CARD_SHADOW,
  Card,
  GAP,
  HarnessMark,
  Inline,
  JUSTIFY,
  Stack,
  TEXT_VARIANT,
  Text,
} from "@repo/ui";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { useMutation } from "@tanstack/react-query";
import { useId } from "react";
import { actMutation } from "../act-mutations.js";
import { TILE_SIZE, WorkspaceTile } from "../desktop/workspace-tile.js";
import { selectWorkspaces, useAppStateSlice } from "../use-app-state.js";
import { rejectedWith, useRefusalToast } from "./instant-writes.js";

export const CONNECT_ANOTHER_PROVIDER = "Connect another provider";

export function connectionSources(
  answer: ProviderKeysAnswer | undefined,
  onboarding = false,
): readonly OtherWorkspaceProviders[] {
  if (answer === undefined || (!onboarding && hasConnectedProvider(answer))) return [];

  return (answer.otherWorkspaces ?? []).flatMap((source) => {
    const providers = source.providers.filter(
      (provider) => !hasConnectedProvider(answer, provider),
    );

    return providers.length === 0 ? [] : [{ ...source, providers }];
  });
}

export function useCopyConnections(workspaceId: string | undefined, onCopied?: () => void) {
  const mutation = useMutation(actMutation(ACT_KIND.PROVIDER_KEYS_COPY));
  const refusalToast = useRefusalToast(FAILURE_SURFACE.AGENT_KEY_SAVE);
  const failed = () => refusalToast(rejectedWith("Couldn't add your connections. Try again."));

  return {
    copyingFrom: mutation.isPending ? mutation.variables.sourceWorkspaceId : undefined,
    copy(source: OtherWorkspaceProviders) {
      if (workspaceId === undefined || mutation.isPending) return;
      mutation.mutate(
        { sourceWorkspaceId: source.workspaceId, workspaceId, providers: source.providers },
        {
          onError: failed,
          onSuccess: (answer) => {
            if ("failure" in answer) return failed();

            if (
              !source.providers.every((provider) => answer.connectedFromSource?.includes(provider))
            ) {
              refusalToast(
                rejectedWith("Some connections are no longer available. Check your providers."),
              );
            }

            if (hasConnectedProvider(answer)) onCopied?.();
          },
        },
      );
    },
  };
}

export function ConnectionSource({
  source,
  copyingFrom,
  copy,
  onboarding = false,
  multiple = false,
  onConnect,
}: ReturnType<typeof useCopyConnections> & {
  source: OtherWorkspaceProviders;
  onboarding?: boolean;
  multiple?: boolean;
  onConnect?: () => void;
}): React.JSX.Element {
  const id = useId();

  const workspace = useAppStateSlice(selectWorkspaces)?.find(
    (one) => one.id === source.workspaceId,
  );

  const tile = (
    <ReplayPrivate>
      <WorkspaceTile
        workspace={workspace ?? { id: source.workspaceId, name: source.workspaceName }}
        size={TILE_SIZE.HEAD}
      />
    </ReplayPrivate>
  );

  const title = (
    <Text variant={onboarding ? TEXT_VARIANT.SECTION : TEXT_VARIANT.LABEL} id={id}>
      {onboarding ? (multiple ? "From " : "Connections from ") : "Your connections from "}
      <ReplayPrivate>{source.workspaceName}</ReplayPrivate>
    </Text>
  );

  const providers = (
    <Inline gap={GAP.ITEM}>
      {HARNESSES_DRAWN.filter((provider) => source.providers.includes(provider)).map((provider) => (
        <Badge key={provider} icon={<HarnessMark provider={provider} />}>
          {HARNESS_INFO[provider].name}
        </Badge>
      ))}
    </Inline>
  );

  const add = (
    <Button
      variant={onboarding ? BUTTON_VARIANT.INK : BUTTON_VARIANT.PRIMARY}
      aria-describedby={id}
      busy={copyingFrom === source.workspaceId}
      busyLabel="Adding"
      disabled={copyingFrom !== undefined && copyingFrom !== source.workspaceId}
      onClick={() => copy(source)}
    >
      Add all
    </Button>
  );

  if (onboarding) {
    return (
      <Card look={CARD_LOOK.TINT} padding={CARD_PADDING.NONE} shadow={CARD_SHADOW.NONE}>
        <Stack gap={GAP.BLOCK} className="p-ui-16 pointer-coarse:p-ui-12">
          <Inline justify={JUSTIFY.BETWEEN} wrap={false}>
            <Inline gap={GAP.BLOCK} wrap={false}>
              {tile}
              {title}
            </Inline>
            {add}
          </Inline>
          {providers}
        </Stack>
      </Card>
    );
  }

  return (
    <Inline
      justify={JUSTIFY.BETWEEN}
      gap={GAP.BLOCK}
      className="px-settings-row-inline py-settings-row-block"
    >
      <Inline gap={GAP.BLOCK} wrap={false}>
        {tile}
        <Stack gap={GAP.ITEM}>
          {title}
          {providers}
        </Stack>
      </Inline>
      <Inline>
        {onConnect === undefined ? null : (
          <Button variant={BUTTON_VARIANT.QUIET} onClick={onConnect}>
            {CONNECT_ANOTHER_PROVIDER}
          </Button>
        )}
        {add}
      </Inline>
    </Inline>
  );
}
