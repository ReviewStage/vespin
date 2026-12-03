import { PRODUCT_NAME } from "@repo/features/product-name";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import type { SlackListedChannel } from "@repo/features/slack-bot-wire";
import { noMatchWords, readFailedWords, readingWords, TERM } from "@repo/features/words";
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
import { AddMenuButton } from "./add-menu-button.js";
import { useInstantWorkspaceWrites, useRefusalToast } from "./instant-writes.js";
import { MenuRow } from "./menu-row.js";
import { Picker, PickerRow } from "./picker-row.js";

/**
 * slack-bot-channels.tsx -- where an owner or admin sends the workspace's Slack starts: the channels the bot is in, each with its repository, and the repository every other start works in.
 *
 * Drawn on Settings › Workspace › Slack's Channels, whose head holds Add
 * channel (`AddSlackChannel`), as GitHub's page's Accounts and repositories
 * holds Add repository: the Default repository picker, then one row per
 * channel the bot is in. A Slack start works in the repository its message
 * names, else its channel's, else the default. Remove from channel asks
 * first, since the bot leaves the channel for everyone in it.
 */

/** The menu row that picks no repository: the default in a channel's menu, none in the default's. */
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
} as const;

const ACCEPTED: ActionResult = { status: ACTION_RESULT_STATUS.ACCEPTED };

/** A channel as a sentence names it, as Slack writes one. */
function channelName(channel: SlackListedChannel): string {
  return `#${channel.name}`;
}

/** A channel's mark, which says its kind so its name need not: Slack's hash for a public one, a lock for a private one. */
function ChannelMark({ channel }: { channel: SlackListedChannel }): React.JSX.Element {
  return channel.private ? <GLYPH.PRIVATE_CHANNEL /> : <GLYPH.CHANNEL />;
}

/**
 * The repositories the workspace reaches, held by the host while the row
 * stands (`LIVE_READ.REPOSITORY_LISTS`); a picker opened over a read that
 * never answered asks for it again.
 */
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
      ? readingWords(TERM.REPOSITORY.many)
      : undefined;

  return {
    read: failed ? () => retry(repositoryScope(workspaceId)) : () => undefined,
    note,
    pictures,
    rows,
  };
}

/**
 * Add channel and its menu, at the head of the bot's channels: the public
 * channels the bot is not in, one picked putting the bot in it, and where
 * none is left, how a private one is joined. A refusal is handed to the
 * page to say.
 */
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

/** The workspace's default repository for Slack starts, named or cleared from its picker. */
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

/** One channel the bot is in, its repository the default until one is named (`repository`). */
function ChannelRow({
  workspace,
  channel,
  repository: named,
  defaultRepository,
}: {
  workspace: Workspace;
  channel: SlackListedChannel;
  repository: string | undefined;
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

  // Note that under Instant surfaces the question goes as Remove is pressed, the channel already drawn gone, and a refusal, the channel back, is said in a toast.
  const removeAtOnce = useInstantWorkspaceWrites(workspaceId);
  const removeRefusalToast = useRefusalToast(FAILURE_SURFACE.WORKSPACE_SLACK_BOT_CHANNEL);

  const removeAct = useConfirmAct(
    leaving,
    {
      send: () => leaving.mutateAsync({ workspaceId, channelId, member: false }),
      answered: () => ACCEPTED,
      failed: (refused): ActionResult => ({
        status: ACTION_RESULT_STATUS.REJECTED,
        reason: refused.message,
      }),
    },
    { on: removeAtOnce, answered: () => ACCEPTED, said: removeRefusalToast },
  );

  const remove = useConfirmDialog(
    { subject: channel.member, surfaceOpen: true },
    removeAct,
    confirmFailure(FAILURE_SURFACE.WORKSPACE_SLACK_BOT_CHANNEL),
  );

  const pick = (id: string) => {
    setRefusal(undefined);
    const repository = id === NONE_ROW ? null : id;
    sendWorkspaceSlackBotChannel({ workspaceId, channelId, repository }).catch((refused: Error) =>
      setRefusal(refused.message),
    );
  };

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
              label={`${name} repository`}
              describedBy={control["aria-describedby"]}
              invalid={control["aria-invalid"]}
              value={named ?? NONE_ROW}
              valueLabel={named ?? WORDS.DEFAULT}
              valueReplayMasked={named !== undefined}
              valueIcon={
                named === undefined ? undefined : (
                  <RepositoryPicture repository={named} pictures={repositories.pictures} />
                )
              }
              rows={[
                {
                  id: NONE_ROW,
                  label: WORDS.DEFAULT,
                  detail: defaultRepository ?? WORDS.NONE,
                },
                ...repositories.rows,
              ]}
              placeholder={WORDS.REPOSITORY_SEARCH}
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
          body: `Members of ${name} can no longer start ${PRODUCT_NAME} agents there, and its repository is forgotten. Anyone in the channel can add the bot back with /invite.`,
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

/**
 * A connected bot's channels, to an owner or admin, each a row of the
 * card: the default repository, then each channel the bot is in, or
 * one row saying it is in none; where Slack's channels have not been
 * listed, the default alone.
 */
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

  return (
    <>
      <DefaultRepositoryRow workspaceId={workspace.id} chosen={slack.defaultRepository} />
      {joined?.map((channel) => (
        <ChannelRow
          key={channel.id}
          workspace={workspace}
          channel={channel}
          repository={slack.channelRepositories[channel.id]}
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
