import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { dateOfText } from "@repo/features/time-format";
import { SIGNED_OUT_WORDS } from "@repo/features/words";
import {
  WORKSPACE_ROLE,
  type Workspace,
  type WorkspaceExperimentChoice,
} from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { type ExperimentChoices, type ExperimentEntry, experimentOn } from "@repo/settings";
import {
  EXPERIMENTAL_WORDS,
  experimentChangedLine,
  experimentFlipAsk,
  experimentGroups,
  experimentTurnedWords,
  type WorkspaceExperimentEntry,
} from "@repo/settings/experimental-page";
import { EXPERIMENT_ANCHOR } from "@repo/settings/settings-anchors";
import {
  CONFIRM_LOSS,
  ConfirmDialog,
  type DialogQuestion,
  EmptyState,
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
import { useState } from "react";
import { actMutation } from "../act-mutations.js";
import { ActorLine, ActorRef } from "../actor-ref.js";
import { useConfirmAct } from "../confirm-act.js";
import { confirmFailure } from "../failure-report.js";
import { MemberDirectory, usePerson } from "../member-directory.js";
import { useOpenFeedback } from "../open-feedback.js";
import { refusalToast, rowWrite } from "./row-write.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";
import { SwitchRow } from "./switch-row.js";

/**
 * experimental-page.tsx -- Settings › Experimental: the features not yet finished, in two groups that each say whom a switch reaches and who may flip it, or the empty state between them.
 *
 * Each group lists its experiments alphabetically by name, sorted here so
 * the page never depends on the order the registry keeps.
 *
 * The first group is the workspace Settings shows: the experiments its
 * owners and admins choose for every member and agent in it (Dean,
 * 2026-11-06). Each row says, under what the experiment
 * brings, who last turned it on or off and when, the person as their chip;
 * the switch says whether it is on, so no word or dot says it again. A
 * member who is no owner or admin sees the same switches locked, the reason
 * their tooltip and nothing more. Every flip asks first, in a dialog saying
 * what changes for everyone in the workspace and that nothing is deleted
 * (`CONFIRM_LOSS.AFFECTS_OTHERS`), since it reaches every member; the
 * choice is drawn as the act is sent (`ACT_KIND.WORKSPACE_EXPERIMENT_SET`)
 * and stands once the workspace's live row agrees.
 *
 * The second group is the account's own experiments, which change the app
 * only for the reader, in every workspace: a row's
 * switch writes the account's choice at once, as every Settings switch
 * writes, and a write the service refused puts it back and is said in a
 * toast.
 *
 * Each row's Send feedback opens the window's feedback dialog about that
 * experiment. With none standing, the page draws the empty state the empty
 * Inbox draws, so a link or a search result that lands here never lands on
 * nothing.
 */

/** Why a signed-out page holds no switches: experiments are a workspace's or an account's. */
const SIGN_IN_NOTE = SIGNED_OUT_WORDS;

/** The question a flip of `entry` to `on` asks for everyone in `workspace`, as the dialog asks it. */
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

/** An act the host answered without refusing it. */
const ACCEPTED: ActionResult = { status: ACTION_RESULT_STATUS.ACCEPTED };

/** One experiment's detail: what turning it on brings, and the way to say how it went. */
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

/** Who last turned a workspace experiment on or off, as their chip, and the day; their words alone where that account is gone. */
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

/**
 * One workspace experiment's row: its switch, locked for a member who is no
 * owner or admin, what it brings, and who last changed it; a flip asks first.
 */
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
  // The state a flip asked for, which its question names until another flip asks again.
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

/** One of the account's own experiments: its switch, written at once, and what it brings. */
function AccountExperimentRow({
  entry,
  on,
}: {
  entry: ExperimentEntry;
  on: boolean;
}): React.JSX.Element {
  const mutation = useMutation({
    ...actMutation(ACT_KIND.EXPERIMENT_SET),
    onSettled: refusalToast(actionRefused),
  });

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

/** The page: the workspace's experiments and the account's own, each in its group, or the empty state while none stands; a note while signed out. */
export function ExperimentalPage({
  entries,
  experiments,
  signedIn,
  workspace,
  readerId,
}: {
  /** The experiments standing, in any order: `EXPERIMENTS`, which each group lists alphabetically by name. */
  entries: readonly ExperimentEntry[];
  /** The account's own choices, as the settings carry them. */
  experiments: ExperimentChoices;
  signedIn: boolean;
  /** The workspace Settings shows, whose experiments the first group holds; none while none is read. */
  workspace: Workspace | undefined;
  /** The reader's account, whose own change is named as theirs. */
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
            <AccountExperimentRow
              key={entry.key}
              entry={entry}
              on={experimentOn(experiments, entry.key)}
            />
          ))}
        </SettingsSection>
      )}
    </>
  );
}
