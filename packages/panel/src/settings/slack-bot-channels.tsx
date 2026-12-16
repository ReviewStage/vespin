import type { ListedAgent } from "@repo/features/agent-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import type { SlackListedChannel } from "@repo/features/slack-bot-wire";
import { loadingWords, noMatchWords, readFailedWords, TERM } from "@repo/features/words";
import type { WorkspaceSlack } from "@repo/features/workspace-integrations-live";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import {
  CONFIRM_LOSS,
  ConfirmDialog,
  type MenuRow as MenuRowChoice,
  RepositoryPicture,
  repositoryMenuRow,
  SettingsRow,
  SettingsRowMark,
  useConfirmDialog,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { actMutation } from "../act-mutations.js";
import { useConfirmAct } from "../confirm-act.js";
import { confirmFailure, refusedShown } from "../failure-report.js";
import {
  repositoryListsQuery,
  repositoryListsRetryMutation,
  repositoryScope,
} from "../live-reads.js";
import { useRepositoryPictures } from "../repository-pictures.js";
import { ManagerMark } from "../tasks/task-standing.js";
import { useWorkspaceManagers } from "../tasks/workspace-managers.js";
import { AddMenuButton } from "./add-menu-button.js";
import { managersWithOwnApp } from "./manager-slack-app-list.js";
import { MenuRow } from "./menu-row.js";
import { Picker, PickerRow } from "./picker-row.js";

const NONE_ROW = "none";

const WORDS = {
  DEFAULT_LABEL: "Default repository",
  NONE: "None",
  DEFAULT: "Default",
  REPOSITORY_SEARCH: "Search repositories",
  ADD: "Add channel",
  CHANNEL_SEARCH: "Search channels",
  INVITE: `For a private channel, run /invite @${PRODUCT_NAME} in it.`,
  ALL_PUBLIC: "The bot is in every public channel.",
  NO_CHANNELS: "Not in any channels yet",
  NO_CHANNELS_DETAIL: `Add a public channel here, or run /invite @${PRODUCT_NAME} in any channel.`,
  REMOVE: "Remove from channel",
  MANAGERS: TERM.MANAGER.many,
  REPOSITORIES: "Repositories",
  CHANNEL_SEARCH_ANSWERER: "Search repositories and Managers",
} as const;

const NO_MANAGERS: readonly ListedAgent[] = [];

const ACCEPTED: ActionResult = { status: ACTION_RESULT_STATUS.ACCEPTED };

function channelName(channel: SlackListedChannel): string {
  return `#${channel.name}`;
}

function ChannelMark({ channel }: { channel: SlackListedChannel }): React.JSX.Element {
  return channel.private ? <GLYPH.PRIVATE_CHANNEL /> : <GLYPH.CHANNEL />;
}

function useRepositoryRows(workspaceId: string) {
  const pictures = useRepositoryPictures();
  const list = useQuery(repositoryListsQuery(workspaceId));
  const { mutate: retry } = useMutation(repositoryListsRetryMutation());
  const listed = list.data;

  const rows: readonly MenuRowChoice[] = useMemo(
    () => listed?.repositories.map((one) => repositoryMenuRow(one.fullName, pictures)) ?? [],
    [listed, pictures],
  );

  const failed = list.isError;

  const note = failed
    ? readFailedWords(TERM.REPOSITORY.many)
    : listed === undefined
      ? loadingWords(TERM.REPOSITORY.many)
      : undefined;

  return {
    read: failed ? () => retry(repositoryScope(workspaceId)) : () => undefined,
    note,
    pictures,
    rows,
  };
}

export function AddSlackChannel({
  workspaceId,
  channels,
  onRefused,
}: {
  workspaceId: string;
  channels: readonly SlackListedChannel[];
  onRefused: (refusal: string | undefined) => void;
}): React.JSX.Element {
  const { mutateAsync: sendWorkspaceSlackBotChannel } = useMutation(
    actMutation(ACT_KIND.WORKSPACE_SLACK_BOT_CHANNEL),
  );

  const addable = channels.filter((channel) => !channel.private && !channel.member);

  const pick = (channelId: string) => {
    onRefused(undefined);
    sendWorkspaceSlackBotChannel({ workspaceId, channelId, member: true }).catch((refused: Error) =>
      onRefused(refused.message),
    );
  };

  return (
    <AddMenuButton
      label={WORDS.ADD}
      placeholder={WORDS.CHANNEL_SEARCH}
      noMatch={noMatchWords(TERM.CHANNEL)}
      rows={addable.map((channel) => ({
        id: channel.id,
        label: channel.name,
        icon: <ChannelMark channel={channel} />,
      }))}
      note={addable.length === 0 ? `${WORDS.ALL_PUBLIC} ${WORDS.INVITE}` : undefined}
      onPick={pick}
    />
  );
}

function useChannelManagers(workspaceId: string): readonly ListedAgent[] {
  const { managers } = useWorkspaceManagers(workspaceId, true, true);
  const ownApps = useQuery(managersWithOwnApp(workspaceId)).data;

  return useMemo(
    () =>
      managers === undefined || ownApps === undefined
        ? NO_MANAGERS
        : managers.filter((manager) => !ownApps.has(manager.id)),
    [managers, ownApps],
  );
}

function managerName(manager: Pick<ListedAgent, "title">): string {
  return manager.title ?? TERM.MANAGER.one;
}

function managerMenuRow(manager: ListedAgent): MenuRowChoice {
  const label = managerName(manager);

  return {
    id: manager.id,
    label,
    icon: <ManagerMark face={manager.face} />,
    terms: [label],
    section: WORDS.MANAGERS,
    replayMasked: true,
  };
}

function DefaultRepositoryRow({
  workspaceId,
  chosen,
}: {
  workspaceId: string;
  chosen: string | undefined;
}): React.JSX.Element {
  const { mutateAsync: sendWorkspaceSlackBotRepository } = useMutation(
    actMutation(ACT_KIND.WORKSPACE_SLACK_BOT_REPOSITORY),
  );

  const repositories = useRepositoryRows(workspaceId);
  const [refusal, setRefusal] = useState<string>();
  const [saves, setSaves] = useState(0);

  const pick = (id: string) => {
    setRefusal(undefined);
    const repository = id === NONE_ROW ? null : id;
    sendWorkspaceSlackBotRepository({ workspaceId, repository }).then(
      () => setSaves((count) => count + 1),
      (refused: Error) => setRefusal(refused.message),
    );
  };

  return (
    <PickerRow
      label={WORDS.DEFAULT_LABEL}
      labelReplayUnmasked
      value={chosen ?? NONE_ROW}
      valueLabel={chosen ?? WORDS.NONE}
      valueReplayMasked={chosen !== undefined}
      valueIcon={
        chosen === undefined ? undefined : (
          <RepositoryPicture repository={chosen} pictures={repositories.pictures} />
        )
      }
      rows={[{ id: NONE_ROW, label: WORDS.NONE }, ...repositories.rows]}
      placeholder={WORDS.REPOSITORY_SEARCH}
      noMatch={noMatchWords(TERM.REPOSITORY)}
      note={repositories.note}
      onOpen={repositories.read}
      onPick={pick}
      saves={saves}
      error={refusedShown(refusal, FAILURE_SURFACE.WORKSPACE_SLACK_BOT_REPOSITORY)}
    />
  );
}

function ChannelRow({
  workspace,
  channel,
  repository: named,
  managerId,
  managers,
  defaultRepository,
}: {
  workspace: Workspace;
  channel: SlackListedChannel;
  repository: string | undefined;
  managerId: string | undefined;
  managers: readonly ListedAgent[];
  defaultRepository: string | undefined;
}): React.JSX.Element {
  const { mutateAsync: sendWorkspaceSlackBotChannel } = useMutation(
    actMutation(ACT_KIND.WORKSPACE_SLACK_BOT_CHANNEL),
  );

  const workspaceId = workspace.id;
  const channelId = channel.id;
  const repositories = useRepositoryRows(workspaceId);
  const [refusal, setRefusal] = useState<string>();
  const name = channelName(channel);
  const leaving = useMutation(actMutation(ACT_KIND.WORKSPACE_SLACK_BOT_CHANNEL));

  const removeAct = useConfirmAct(leaving, {
    send: () => leaving.mutateAsync({ workspaceId, channelId, member: false }),
    answered: () => ACCEPTED,
    failed: (refused): ActionResult => ({
      status: ACTION_RESULT_STATUS.REJECTED,
      reason: refused.message,
    }),
  });

  const remove = useConfirmDialog(
    { subject: channel.member, surfaceOpen: true },
    removeAct,
    confirmFailure(FAILURE_SURFACE.WORKSPACE_SLACK_BOT_CHANNEL),
  );

  const manager = managers.find((one) => one.id === managerId);
  const managerRows = managers.map(managerMenuRow);
  const chosenManagerRow = managerRows.find((row) => row.id === managerId);

  const pick = (id: string) => {
    setRefusal(undefined);

    const change =
      id === managerId || managerRows.some((row) => row.id === id)
        ? { managerId: id }
        : { repository: id === NONE_ROW ? null : id };

    sendWorkspaceSlackBotChannel({ workspaceId, channelId, ...change }).catch((refused: Error) =>
      setRefusal(refused.message),
    );
  };

  const value = managerId ?? named ?? NONE_ROW;

  const valueLabel =
    managerId === undefined
      ? (named ?? WORDS.DEFAULT)
      : manager === undefined
        ? TERM.MANAGER.one
        : managerName(manager);

  const valueIcon =
    managerId !== undefined ? (
      <ManagerMark face={manager?.face} />
    ) : named === undefined ? undefined : (
      <RepositoryPicture repository={named} pictures={repositories.pictures} />
    );

  return (
    <>
      <MenuRow
        thing={name}
        alone
        actions={[
          [
            {
              label: WORDS.REMOVE,
              danger: true,
              onSelect: () => remove.ask(),
            },
          ],
        ]}
        row={{
          leading: (
            <SettingsRowMark>
              <ChannelMark channel={channel} />
            </SettingsRowMark>
          ),
          label: <ReplayMask>{channel.name}</ReplayMask>,
          error: refusedShown(refusal, FAILURE_SURFACE.WORKSPACE_SLACK_BOT_CHANNEL),
          describedControl: (control) => (
            <Picker
              label={`${name} repository or Manager`}
              describedBy={control["aria-describedby"]}
              invalid={control["aria-invalid"]}
              value={value}
              valueLabel={valueLabel}
              valueReplayMasked={value !== NONE_ROW}
              valueIcon={valueIcon}
              rows={[
                {
                  id: NONE_ROW,
                  label: WORDS.DEFAULT,
                  detail: defaultRepository ?? WORDS.NONE,
                },
                ...(managerId !== undefined && chosenManagerRow === undefined
                  ? [{ id: managerId, label: valueLabel, section: WORDS.MANAGERS }]
                  : []),
                ...managerRows,
                ...repositories.rows.map((row) => ({ ...row, section: WORDS.REPOSITORIES })),
              ]}
              placeholder={WORDS.CHANNEL_SEARCH_ANSWERER}
              noMatch={noMatchWords(TERM.REPOSITORY)}
              note={repositories.note}
              onOpen={repositories.read}
              onPick={pick}
            />
          ),
        }}
      />
      <ConfirmDialog
        open
        confirm={remove}
        question={{
          title: `Remove the Slack bot from ${name}?`,
          body: `Members of ${name} can no longer reach ${PRODUCT_NAME} there, and its repository or Manager is forgotten. Anyone in the channel can add the bot back with /invite.`,
          verb: "Remove Slack bot",
          running: "Removing",
          loss: CONFIRM_LOSS.AFFECTS_OTHERS,
          replayUnmasked: true,
          titleReplayMasked: true,
          bodyReplayMasked: true,
        }}
      />
    </>
  );
}

export function SlackBotChannelRows({
  workspace,
  slack,
  channels,
}: {
  workspace: Workspace;
  slack: WorkspaceSlack;
  channels: readonly SlackListedChannel[] | undefined;
}): React.JSX.Element {
  const joined = channels?.filter((channel) => channel.member);
  const managers = useChannelManagers(workspace.id);

  return (
    <>
      <DefaultRepositoryRow workspaceId={workspace.id} chosen={slack.defaultRepository} />
      {joined?.map((channel) => (
        <ChannelRow
          key={channel.id}
          workspace={workspace}
          channel={channel}
          repository={slack.channelRepositories[channel.id]}
          managerId={slack.channelManagers[channel.id]}
          managers={managers}
          defaultRepository={slack.defaultRepository}
        />
      ))}
      {joined?.length === 0 ? (
        <SettingsRow
          leading={
            <SettingsRowMark>
              <GLYPH.CHANNEL />
            </SettingsRowMark>
          }
          label={WORDS.NO_CHANNELS}
          description={WORDS.NO_CHANNELS_DETAIL}
        >
          {() => null}
        </SettingsRow>
      ) : null}
    </>
  );
}
