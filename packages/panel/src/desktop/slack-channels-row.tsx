import { SLACK_WORDS } from "@repo/features/automation-editor-words";
import { SLACK_CHANNEL_ID } from "@repo/features/automation-list-model";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { slackChannelNamed } from "@repo/features/slack-bot-wire";
import { readFailedWords } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import {
  CHIP_WIDTH,
  ErrorState,
  type FootRow,
  POPOVER_WIDTH,
  SETTINGS_ROW_REACH,
  SettingsRow,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { inputProblem } from "@repo/ui/reported-failure";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { askAct } from "../act.js";
import { failureShown } from "../failure-report.js";
import { QUERY_ROOT } from "../query-keys.js";
import { Picker } from "../settings/picker-row.js";

const CHANNELS_UNREAD = readFailedWords("the workspace's Slack channels");

const MAX_NAMED_CHARS = 28;

function slackChannelsQuery(workspaceId: string | undefined, connected: boolean) {
  return queryOptions({
    queryKey: [QUERY_ROOT.WORKSPACE_SLACK_CHANNELS, workspaceId],
    queryFn: () =>
      workspaceId === undefined
        ? Promise.reject(new Error("No workspace is listed."))
        : askAct(ACT_KIND.WORKSPACE_SLACK_CHANNELS_READ, { workspaceId }),
    enabled: connected && workspaceId !== undefined,
    retry: false,
    gcTime: 0,
  });
}

function bareName(value: string): string {
  return value.trim().replace(/^#/u, "").toLowerCase();
}

function pickedWords(names: readonly (string | undefined)[]): string {
  if (names.length === 0) return SLACK_WORDS.SELECT_CHANNELS;
  const named = names.join(", ");

  if (!names.includes(undefined) && named.length <= MAX_NAMED_CHARS) return named;

  return names.length === 1 && names[0] !== undefined
    ? names[0]
    : `${names.length} ${names.length === 1 ? "channel" : "channels"}`;
}

export function SlackChannelsRow({
  workspaceId,
  connected,
  values,
  problem,
  onValues,
}: {
  workspaceId: string | undefined;
  connected: boolean | undefined;
  values: readonly string[];
  problem: string | undefined;
  onValues: (values: readonly string[]) => void;
}): React.JSX.Element {
  const read = useQuery(slackChannelsQuery(workspaceId, connected === true));
  const [query, setQuery] = useState("");
  const listed = read.data?.channels ?? [];

  const picked = values.map((value) => {
    const channel = slackChannelNamed(listed, value);

    return {
      value,
      id: channel?.id ?? value,
      listed: channel !== undefined,
      name:
        channel === undefined
          ? SLACK_CHANNEL_ID.test(value)
            ? undefined
            : `#${bareName(value)}`
          : `#${channel.name}`,
    };
  });

  const checked = new Set(picked.map(({ id }) => id));

  const rows = [
    ...picked
      .filter((each) => !each.listed && (each.name !== undefined || !read.isLoading))
      .map(({ id, name }) => ({ id, label: name ?? SLACK_WORDS.UNLISTED_CHANNEL })),
    ...listed
      .toSorted((one, other) => one.name.localeCompare(other.name))
      .map(({ id, name, joined }) => ({
        id,
        label: `#${name}`,
        terms: [id],
        end: joined ? SLACK_WORDS.ALREADY_IN_CHANNEL : undefined,
      })),
  ];

  const toggle = (id: string) => {
    if (checked.has(id)) {
      onValues(picked.filter((each) => each.id !== id).map(({ value }) => value));

      return;
    }

    const channel = listed.find((each) => each.id === id);

    if (channel !== undefined) onValues([...values, `#${channel.name}`]);
  };

  const typed = bareName(query);
  const added = SLACK_CHANNEL_ID.test(query.trim()) ? query.trim() : `#${typed}`;

  const foot: readonly FootRow[] =
    typed === "" ||
    /[\s,]/u.test(typed) ||
    rows.some(({ id, label }) => id === added || bareName(label) === typed)
      ? []
      : [
          {
            id: "add",
            label: `Add ${added}`,
            icon: <GLYPH.ADD />,
            onPress: () => onValues([...values, added]),
          },
        ];

  return (
    <SettingsRow
      label={SLACK_WORDS.CHANNELS}
      description={SLACK_WORDS.CHANNELS_PICKED_DETAIL}
      error={inputProblem(problem)}
      reach={SETTINGS_ROW_REACH.VALUE}
    >
      {(control) => (
        <Picker
          label={SLACK_WORDS.CHANNELS}
          describedBy={control["aria-describedby"]}
          invalid={control["aria-invalid"]}
          value={undefined}
          checked={checked}
          valueLabel={pickedWords(picked.map(({ name }) => name))}
          valueReplayMasked={picked.length > 0}
          width={CHIP_WIDTH.MIN_FIELD}
          menuWidth={POPOVER_WIDTH.REGULAR}
          placeholder={SLACK_WORDS.SEARCH_CHANNELS}
          lead={
            <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
              {SLACK_WORDS.PRIVATE_CHANNELS}
            </Text>
          }
          rows={rows}
          foot={foot}
          note={
            read.isError ? (
              <ErrorState
                onRetry={() => void read.refetch()}
                failure={failureShown({
                  surface: FAILURE_SURFACE.WORKSPACE_SLACK_CHANNELS_READ,
                  cause: read.error,
                })}
              >
                {CHANNELS_UNREAD}
              </ErrorState>
            ) : read.isLoading ? (
              SLACK_WORDS.LOADING_CHANNELS
            ) : undefined
          }
          noMatch={SLACK_WORDS.NO_CHANNELS}
          onOpen={() => setQuery("")}
          onQuery={setQuery}
          onPick={toggle}
        />
      )}
    </SettingsRow>
  );
}
