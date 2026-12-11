import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { dateOfText } from "@repo/features/time-format";
import { SIGNED_OUT_WORDS } from "@repo/features/words";
import {
  WORKSPACE_ROLE,
  type Workspace,
  type WorkspaceExperimentChoice,
} from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import {
  type AccountExperiment,
  EXPERIMENT,
  type ExperimentChoices,
  type ExperimentEntry,
  experimentSwitchOn,
} from "@repo/settings";
import {
  EXPERIMENTAL_WORDS,
  experimentChangedLine,
  experimentFlipAsk,
  experimentGroups,
  experimentTurnedWords,
  type WorkspaceExperimentEntry,
} from "@repo/settings/experimental-page";
import {
  chosenInboxView,
  INBOX_VIEW_LABEL,
  INBOX_VIEW_LIST,
  INBOX_VIEW_WORDS,
  type InboxView,
  inboxViewsOn,
  inboxViewWrites,
  isInboxView,
} from "@repo/settings/inbox-view";
import { EXPERIMENT_ANCHOR } from "@repo/settings/settings-anchors";
import {
  CONFIRM_LOSS,
  ConfirmDialog,
  type DialogQuestion,
  EmptyState,
  SETTINGS_ROW_INDENT,
  SettingsRowStateLine,
  SettingsSection,
  TEXT_BUTTON_TONE,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  TextButton,
  useConfirmDialog,
  useMinute,
} from "@repo/ui";
import { ACTION_RESULT_STATUS, type ActionResult, actionRefused } from "@repo/wire";
import { useMutation } from "@tanstack/react-query";
import { FlaskConicalIcon } from "lucide-react";
import { Fragment, useState } from "react";
import { actMutation } from "../act-mutations.js";
import { ActorLine, ActorRef } from "../actor-ref.js";
import { useConfirmAct } from "../confirm-act.js";
import { confirmFailure } from "../failure-report.js";
import { MemberDirectory, usePerson } from "../member-directory.js";
import { useOpenFeedback } from "../open-feedback.js";
import { rowWrite } from "./row-write.js";
import { SelectRow } from "./select-row.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";
import { SwitchRow } from "./switch-row.js";

const SIGN_IN_NOTE = SIGNED_OUT_WORDS;

function flipQuestion(
  entry: WorkspaceExperimentEntry,
  on: boolean,
  workspace: Pick<Workspace, "name" | "memberCount">,
): DialogQuestion {
  return {
    ...experimentFlipAsk(entry, on, workspace),
    loss: CONFIRM_LOSS.AFFECTS_OTHERS,
    replayUnmasked: true,
    titleReplayMasked: true,
    bodyReplayMasked: true,
  };
}

const ACCEPTED: ActionResult = { status: ACTION_RESULT_STATUS.ACCEPTED };

function ExperimentDetail({ entry }: { entry: ExperimentEntry }): React.JSX.Element {
  const openFeedback = useOpenFeedback();

  return (
    <>
      {`${entry.detail} `}
      <TextButton tone={TEXT_BUTTON_TONE.ACCENT} onClick={() => openFeedback(entry.key)}>
        {EXPERIMENTAL_WORDS.SEND_FEEDBACK}
      </TextButton>
    </>
  );
}

function ChangedLine({ choice }: { choice: WorkspaceExperimentChoice }): React.JSX.Element {
  const now = useMinute();
  const { changedBy } = choice;

  const person = usePerson(
    changedBy === null ? undefined : { userId: changedBy.id, name: changedBy.name },
  );

  return (
    <SettingsRowStateLine block wrap>
      {changedBy === null ? (
        experimentChangedLine(choice, now)
      ) : (
        <ActorLine>
          {`${experimentTurnedWords(choice)} by `}
          <ActorRef actor={person} sentence />
          {` on ${dateOfText(choice.changedAt, now)}`}
        </ActorLine>
      )}
    </SettingsRowStateLine>
  );
}

function WorkspaceExperimentRow({
  entry,
  workspace,
}: {
  entry: WorkspaceExperimentEntry;
  workspace: Workspace;
}): React.JSX.Element {
  const choice = workspace.experiments?.find((each) => each.experiment === entry.key);
  const on = choice?.on === true;
  const admin = workspace.role !== WORKSPACE_ROLE.MEMBER;
  const [asked, setAsked] = useState<boolean | undefined>(undefined);
  const mutation = useMutation(actMutation(ACT_KIND.WORKSPACE_EXPERIMENT_SET));

  const act = useConfirmAct(mutation, {
    send: () =>
      mutation.mutateAsync({
        workspaceId: workspace.id,
        experiment: entry.key,
        on: asked === true,
      }),
    answered: () => ACCEPTED,
    failed: (error) => ({ status: ACTION_RESULT_STATUS.REJECTED, reason: error.message }),
  });

  const confirm = useConfirmDialog(
    { subject: asked !== undefined, surfaceOpen: true },
    act,
    confirmFailure(FAILURE_SURFACE.WORKSPACE_EXPERIMENT),
  );

  return (
    <>
      <SwitchRow
        label={entry.name}
        labelReplayUnmasked
        anchor={EXPERIMENT_ANCHOR[entry.key]}
        detail={
          <>
            <ExperimentDetail entry={entry} />
            {choice === undefined ? null : <ChangedLine choice={choice} />}
          </>
        }
        checked={on}
        locked={admin ? undefined : EXPERIMENTAL_WORDS.LOCKED}
        onChange={(next) => {
          setAsked(next);
          confirm.ask();
        }}
      />
      <ConfirmDialog
        open={asked !== undefined}
        confirm={confirm}
        question={flipQuestion(entry, asked === true, workspace)}
      />
    </>
  );
}

function AccountExperimentRow({
  entry,
  on,
}: {
  entry: ExperimentEntry;
  on: boolean;
}): React.JSX.Element {
  const mutation = useMutation(actMutation(ACT_KIND.EXPERIMENT_SET));

  return (
    <SwitchRow
      label={entry.name}
      labelReplayUnmasked
      anchor={EXPERIMENT_ANCHOR[entry.key]}
      detail={<ExperimentDetail entry={entry} />}
      checked={on}
      write={rowWrite(mutation, {
        ask: (next: boolean) => ({ experiment: entry.key, on: next }),
        refused: actionRefused,
        drawn: (asked) => asked.on,
      })}
    />
  );
}

const INBOX_VIEW_OPTIONS = INBOX_VIEW_LIST.map((view) => ({
  value: view,
  label: INBOX_VIEW_LABEL[view],
}));

function parseInboxView(raw: string): InboxView | undefined {
  return isInboxView(raw) ? raw : undefined;
}

async function writeInOrder(
  writes: readonly { readonly experiment: AccountExperiment; readonly on: boolean }[],
  send: (write: { experiment: AccountExperiment; on: boolean }) => Promise<ActionResult>,
): Promise<void> {
  for (const write of writes) {
    const answer = await send({ ...write });

    if (actionRefused(answer) !== undefined) return;
  }
}

function InboxViewRow({ experiments }: { experiments: ExperimentChoices }): React.JSX.Element {
  const mutation = useMutation(actMutation(ACT_KIND.EXPERIMENT_SET));

  return (
    <SelectRow
      label={INBOX_VIEW_WORDS.LABEL}
      labelReplayUnmasked
      detail={INBOX_VIEW_WORDS.DETAIL}
      indent={SETTINGS_ROW_INDENT.MARK}
      value={chosenInboxView(experiments)}
      options={INBOX_VIEW_OPTIONS}
      parse={parseInboxView}
      busy={mutation.isPending}
      onChange={(next) => {
        void writeInOrder(inboxViewWrites(experiments, next), mutation.mutateAsync);
      }}
    />
  );
}

export function ExperimentalPage({
  entries,
  experiments,
  signedIn,
  workspace,
  readerId,
}: {
  entries: readonly ExperimentEntry[];
  experiments: ExperimentChoices;
  signedIn: boolean;
  workspace: Workspace | undefined;
  readerId: string | undefined;
}): React.JSX.Element {
  if (!signedIn) {
    return (
      <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
        {SIGN_IN_NOTE}
      </Text>
    );
  }

  if (entries.length === 0) {
    return (
      <EmptyState icon={<FlaskConicalIcon />} replayUnmasked>
        {EXPERIMENTAL_WORDS.NO_EXPERIMENTS}
      </EmptyState>
    );
  }

  const { workspace: workspaceEntries, account: accountEntries } = experimentGroups(entries);

  return (
    <>
      {workspace === undefined || workspaceEntries.length === 0 ? null : (
        <MemberDirectory workspace={workspace} readerId={readerId}>
          <SettingsSection
            {...settingsSectionHead(SECTION.EXPERIMENTS_WORKSPACE, { workspace })}
            caption={EXPERIMENTAL_WORDS.WORKSPACE_CAPTION}
          >
            {workspaceEntries.map((entry) => (
              <WorkspaceExperimentRow key={entry.key} entry={entry} workspace={workspace} />
            ))}
          </SettingsSection>
        </MemberDirectory>
      )}
      {accountEntries.length === 0 ? null : (
        <SettingsSection {...settingsSectionHead(SECTION.EXPERIMENTS_ACCOUNT)}>
          {accountEntries.map((entry) => (
            <Fragment key={entry.key}>
              <AccountExperimentRow entry={entry} on={experimentSwitchOn(experiments, entry.key)} />
              {entry.key === EXPERIMENT.INBOX_VIEWS && inboxViewsOn(experiments) ? (
                <InboxViewRow experiments={experiments} />
              ) : null}
            </Fragment>
          ))}
        </SettingsSection>
      )}
    </>
  );
}
