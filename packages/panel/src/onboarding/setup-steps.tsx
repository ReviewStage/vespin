import { DESKTOP_DOWNLOAD_URL } from "@repo/features/desktop-download";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { IRREVERSIBLE_WORDS } from "@repo/features/words";
import { NEW_WORKSPACE_WORDS } from "@repo/features/workspace-settings-words";
import { ACT_KIND } from "@repo/host/acts";
import {
  APP_SETTING_SCHEMA,
  joinedTeamOf,
  SETUP_AUDIENCE,
  SETUP_AUDIENCE_CHOICES,
  SETUP_GATE,
  SETUP_STEP,
  SETUP_SURFACE,
  SETUP_WORDS,
  type SetupAudience,
  type SetupGate,
  type SetupPlace,
  setupAtOf,
  setupGate,
  setupInvitedOf,
  setupPlaceFrom,
  setupPlaceOf,
  setupPlaceStored,
  setupStepsOn,
} from "@repo/settings";
import {
  AuthPage,
  AuthStepFoot,
  BUTTON_VARIANT,
  ButtonLink,
  ChoiceList,
  CONFIRM_LOSS,
  ConfirmConsequences,
  ConfirmDialog,
  DownloadIcon,
  ProductMark,
  Stack,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  useConfirmDialog,
} from "@repo/ui";
import { ReplayMask, ReplayUnmask } from "@repo/ui/session-replay-marks";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Schema } from "effect";
import { useCallback, useEffect, useRef, useState } from "react";
import { actMutation } from "../act-mutations.js";
import { appPlatform } from "../app-platform.js";
import { ANSWER_ACCEPTED, refusedWith, useConfirmAct } from "../confirm-act.js";
import { useListsTask, welcomed } from "../desktop/desktop-welcome.js";
import { TILE_SIZE, WorkspaceTile } from "../desktop/workspace-tile.js";
import { useHoldExpiredServerToasts } from "../expired-server-toasts.js";
import { confirmFailure } from "../failure-report.js";
import { workspaceMembersQuery } from "../live-reads.js";
import { signOutSayingFailure } from "../settings/account-section.js";
import { AgentConnectSection } from "../settings/agent-auth-section.js";
import { DELETE_WORDS } from "../settings/workspace-page.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { appStateQuery, selectAppSettingsView, selectWorkspacesFailed } from "../use-app-state.js";
import { keptKey, useKept } from "../use-kept.js";
import { GitHubSetup } from "./setup-github.js";
import { SurveyQuestions, useSurvey } from "./setup-survey.js";
import { TeamForm, useTeamForm } from "./setup-team.js";
import { TOOLS_PURPOSE, ToolRows } from "./setup-tools.js";

const SETUP_FINISHED = keptKey(
  "app.setupFinished",
  Schema.fromJsonString(Schema.Array(Schema.String)),
);

const TEAM_DELETE_WORDS = {
  TITLE: (name: string) => `Delete ${name}?`,
  BODY: `You chose Just me. Others joined it, so deleting it deletes it for them too. ${IRREVERSIBLE_WORDS}`,
  JOINED: (names: readonly string[]) => `${NAMES_LISTED.format(names)} joined it.`,
  VERB: "Delete and finish",
  KEEP: "Keep it and finish",
  RUNNING: "Deleting",
  UNNAMED: "your team workspace",
} as const;

const MAC_APP_WORDS = {
  TITLE: `Download ${PRODUCT_NAME} for Mac`,
  PURPOSE:
    "Agents can then run commands, use apps, and start Claude Code or Codex on your Mac, but only as you allow. Without it, agents still run in the cloud.",
  DOWNLOAD: "Download for Mac",
  REQUIRES: "Apple silicon, macOS 14 or later. Open it and sign in with this account.",
} as const;

const NAMES_LISTED = new Intl.ListFormat("en", { type: "conjunction" });

const JOINING_WORDS = {
  TITLE: "You're joining ",
  INVITED_BY: "Invited by ",
  UNREAD: `Welcome to ${PRODUCT_NAME}`,
} as const;

export function useSetupGate(
  tasks: TasksControl,
  accountId: string | undefined,
  finishedHere: boolean,
): SetupGate {
  const [finishedOnDevice] = useKept(SETUP_FINISHED, []);
  const [startedHere, setStartedHere] = useState<string>();
  const settings = useQuery({ ...appStateQuery, select: selectAppSettingsView }).data;

  const workspacesFailed =
    useQuery({ ...appStateQuery, select: selectWorkspacesFailed }).data === true;

  const finishedOnAccount = settings?.setupFinished === true;

  const finished =
    finishedHere ||
    finishedOnAccount ||
    (accountId !== undefined && finishedOnDevice.includes(accountId));

  const { models, modelsFailed } = tasks.newTask;
  const listed = useListsTask(undefined);
  const fresh = tasks.listRead ? welcomed(tasks, listed) : tasks.listFailed ? false : undefined;

  const read =
    models !== undefined
      ? models.some((model) => model.credentialMissing !== true)
      : modelsFailed
        ? true
        : undefined;

  const [settled, setSettled] = useState<{ readonly accountId: string; readonly agent: boolean }>();
  useEffect(() => {
    if (accountId !== undefined && read !== undefined) setSettled({ accountId, agent: read });
  }, [accountId, read]);

  const agent =
    read ?? (settled !== undefined && settled.accountId === accountId ? settled.agent : undefined);

  const gate = setupGate({
    id: accountId,
    fresh,
    finished,
    accountRead: settings?.accountRead === true,
    started:
      accountId !== undefined &&
      (startedHere === accountId || setupPlaceFrom(settings?.setupPlace) !== undefined),
    invited: setupInvitedOf(tasks.newTask.workspaces, workspacesFailed),
    agent,
  });

  useEffect(() => {
    if (gate === SETUP_GATE.OWED && accountId !== undefined) setStartedHere(accountId);
  }, [gate, accountId]);

  return gate;
}

export function SetupSteps(props: SetupStepsProps): React.JSX.Element {
  useHoldExpiredServerToasts();

  return (
    <ReplayUnmask>
      <SetupStep {...props} />
    </ReplayUnmask>
  );
}

interface SetupStepsProps {
  tasks: TasksControl;
  accountId: string;
  onFinish: () => void;
}

function SetupStep({ tasks, accountId, onFinish }: SetupStepsProps): React.JSX.Element {
  const placing = useMutation(actMutation(ACT_KIND.SETTING_UPDATE));
  const { mutate: updateSetting } = placing;
  const { mutateAsync: signOut } = useMutation(actMutation(ACT_KIND.ACCOUNT_SIGN_OUT));

  const { mutate: deleteWorkspace } = useMutation({
    ...actMutation(ACT_KIND.WORKSPACE_DELETE),
    onError: (error) => console.warn("Setup's team workspace was left standing.", error),
  });

  const { mutateAsync: sendTeamDelete, ...deletingTeam } = useMutation(
    actMutation(ACT_KIND.WORKSPACE_DELETE),
  );

  const [, , keepFinished] = useKept(SETUP_FINISHED, []);
  const stored = useQuery({ ...appStateQuery, select: selectAppSettingsView }).data?.setupPlace;

  const asked =
    placing.isPending && placing.variables.field === APP_SETTING_SCHEMA.setupPlace.field
      ? setupPlaceFrom(placing.variables.value)
      : undefined;

  const kept = asked ?? setupPlaceFrom(stored);
  const { workspaces } = tasks.newTask;
  const place = setupPlaceOf(kept, workspaces);
  const joinedTeam = joinedTeamOf(workspaces);
  const { audience, team } = place;
  const personal = workspaces.find((workspace) => workspace.personal === true)?.id;
  const written = useRef<SetupPlace | undefined>(undefined);
  const placeOut = asked !== undefined;

  useEffect(() => {
    if (!placeOut) written.current = setupPlaceFrom(stored);
  }, [stored, placeOut]);

  const keep = useCallback(
    (next: SetupPlace) => {
      written.current = next;
      updateSetting({ field: APP_SETTING_SCHEMA.setupPlace.field, value: setupPlaceStored(next) });
    },
    [updateSetting],
  );

  const move = (change: Partial<SetupPlace>) =>
    keep({ ...setupPlaceOf(written.current ?? place, workspaces), ...change });

  const setAudience = (chosen: SetupAudience) => {
    move({ audience: chosen });
    const listed = chosen === SETUP_AUDIENCE.TEAM ? team : personal;

    if (team !== undefined && listed !== undefined) tasks.onChooseWorkspace(listed);
  };

  const setAt = (step: number) => move({ at: step });
  const [agent, setAgent] = useState(false);
  const [reached, setReached] = useState(false);
  const onConnected = useCallback((connected: boolean) => setAgent(connected), []);
  const onReached = useCallback((now: boolean) => setReached(now), []);
  const survey = useSurvey();

  const surface =
    appPlatform().macAppLink === undefined ? SETUP_SURFACE.ELSEWHERE : SETUP_SURFACE.MAC_BROWSER;

  const steps = setupStepsOn(audience, surface);
  const at = setupAtOf(place, surface);
  const step = steps[at] ?? SETUP_STEP.TOOLS;
  const last = at === steps.length - 1;
  const leftTeam = audience === SETUP_AUDIENCE.ME ? team : undefined;

  const leftRead = useQuery({
    ...workspaceMembersQuery(leftTeam),
    enabled: leftTeam !== undefined && last,
  });

  const leftMembers = leftRead.data;
  const leftUnread = leftTeam !== undefined && leftMembers === undefined && !leftRead.isError;

  const joined =
    leftMembers === undefined
      ? []
      : [
          ...leftMembers.members.filter((member) => member.userId !== accountId),
          ...(leftMembers.former ?? []),
        ].map((member) => member.name);

  const teamDeleteAct = useConfirmAct(deletingTeam, {
    send: () =>
      leftTeam === undefined
        ? Promise.resolve()
        : sendTeamDelete({ workspaceId: leftTeam }).then(finishNow),
    answered: () => ANSWER_ACCEPTED,
    failed: refusedWith,
  });

  const teamDelete = useConfirmDialog(
    { subject: leftTeam !== undefined, surfaceOpen: last },
    teamDeleteAct,
    confirmFailure(FAILURE_SURFACE.WORKSPACE_DELETE),
  );

  const finish = () => {
    if (leftTeam === undefined) return finishNow();

    if (joined.length > 0) return teamDelete.ask();
    deleteWorkspace({ workspaceId: leftTeam, ifAlone: true });
    finishNow();
  };

  function finishNow(): void {
    updateSetting({ field: APP_SETTING_SCHEMA.setupFinished.field, value: true });
    keepFinished((finished) => [...finished, accountId]);

    if (audience === SETUP_AUDIENCE.INVITED && joinedTeam !== undefined) {
      tasks.onChooseWorkspace(joinedTeam.id);
    }

    onFinish();
  }

  const forward = () => (last ? finish() : setAt(at + 1));
  const back = at === 0 ? undefined : () => setAt(at - 1);

  const workspaceId =
    (audience === SETUP_AUDIENCE.TEAM ? team : personal) ?? tasks.newTask.workspaceId;

  const foot = (done: boolean, label = "Continue", skippable = false) => (
    <AuthStepFoot
      at={at + 1}
      total={steps.length}
      onBack={back}
      onSkip={skippable && !done ? forward : undefined}
      next={done || !skippable ? { label, onPress: forward, disabled: !done } : undefined}
    />
  );

  const exit = {
    label: "Sign out",
    onPress: () =>
      void signOutSayingFailure(async () => {
        await signOut();
      }),
  };

  const teamForm = useTeamForm({
    made:
      team === undefined
        ? undefined
        : { id: team, name: workspaces.find((one) => one.id === team)?.name },
    onCreated: (made) => {
      move({ team: made });
      tasks.onChooseWorkspace(made);
    },
    onDone: (failed) => {
      if (failed.length === 0) setAt(at + 1);
    },
  });

  if (step === SETUP_STEP.WELCOME) {
    return (
      <AuthPage
        mark={<ProductMark />}
        exit={exit}
        title={`Welcome to ${PRODUCT_NAME}`}
        foot={foot(true)}
      >
        <ChoiceList
          legend={SETUP_WORDS.AUDIENCE}
          options={SETUP_AUDIENCE_CHOICES}
          value={[audience]}
          onChange={([chosen]) => {
            if (chosen !== undefined) setAudience(chosen);
          }}
        />
      </AuthPage>
    );
  }

  if (step === SETUP_STEP.JOINING) {
    const inviter = joinedTeam?.invitedBy?.name;

    return (
      <AuthPage
        mark={
          joinedTeam === undefined ? (
            <ProductMark />
          ) : (
            <ReplayMask>
              <WorkspaceTile workspace={joinedTeam} size={TILE_SIZE.PAGE} />
            </ReplayMask>
          )
        }
        exit={exit}
        title={
          joinedTeam === undefined ? (
            JOINING_WORDS.UNREAD
          ) : (
            <>
              {JOINING_WORDS.TITLE}
              <ReplayMask>{joinedTeam.name}</ReplayMask>
            </>
          )
        }
        description={
          inviter === undefined ? undefined : (
            <>
              {JOINING_WORDS.INVITED_BY}
              <ReplayMask>{inviter}</ReplayMask>
            </>
          )
        }
        foot={foot(true)}
      />
    );
  }

  if (step === SETUP_STEP.SURVEY) {
    return (
      <AuthPage
        mark={<ProductMark />}
        exit={exit}
        title="Tell us about yourself"
        foot={
          <AuthStepFoot
            at={at + 1}
            total={steps.length}
            onBack={back}
            onSkip={
              survey.answered
                ? undefined
                : () => {
                    survey.keep();
                    forward();
                  }
            }
            next={
              survey.answered
                ? {
                    label: "Continue",
                    onPress: () => {
                      survey.keep();
                      forward();
                    },
                  }
                : undefined
            }
          />
        }
      >
        <SurveyQuestions survey={survey} />
      </AuthPage>
    );
  }

  if (step === SETUP_STEP.TEAM) {
    return (
      <AuthPage
        mark={<ProductMark />}
        exit={exit}
        title={NEW_WORKSPACE_WORDS.TITLE}
        foot={
          <AuthStepFoot
            at={at + 1}
            total={steps.length}
            onBack={teamForm.busy ? undefined : back}
            next={{
              label: teamForm.label,
              onPress: teamForm.create,
              disabled: !teamForm.ready,
              busy: teamForm.busy,
              busyLabel: teamForm.busyLabel,
            }}
          />
        }
      >
        <TeamForm form={teamForm} disabled={teamForm.busy} />
      </AuthPage>
    );
  }

  if (step === SETUP_STEP.AGENT) {
    return (
      <AuthPage
        mark={<ProductMark />}
        exit={exit}
        title="Connect an agent"
        foot={foot(agent, last ? "Finish" : "Continue")}
      >
        <AgentConnectSection onConnected={onConnected} />
      </AuthPage>
    );
  }

  if (step === SETUP_STEP.GITHUB) {
    const connected = workspaces.find((one) => one.id === workspaceId);

    return (
      <AuthPage
        mark={<ProductMark />}
        exit={exit}
        title={
          connected === undefined ? (
            SETUP_WORDS.GITHUB
          ) : connected.personal === true ? (
            SETUP_WORDS.GITHUB_TO_PERSONAL
          ) : (
            <>
              {SETUP_WORDS.GITHUB_TO}
              <ReplayMask>{connected.name}</ReplayMask>
            </>
          )
        }
        foot={foot(reached, "Continue", true)}
      >
        {workspaceId === undefined ? null : (
          <GitHubSetup key={workspaceId} workspaceId={workspaceId} onReached={onReached} />
        )}
      </AuthPage>
    );
  }

  const leftName = workspaces.find((one) => one.id === leftTeam)?.name;
  const teamName = leftName ?? TEAM_DELETE_WORDS.UNNAMED;
  const finishLabel = last ? "Finish" : "Continue";

  const page =
    step === SETUP_STEP.MAC ? (
      <AuthPage
        mark={<ProductMark />}
        title={MAC_APP_WORDS.TITLE}
        description={MAC_APP_WORDS.PURPOSE}
        foot={foot(!leftUnread, finishLabel)}
        exit={exit}
      >
        <Stack>
          <ButtonLink
            variant={BUTTON_VARIANT.OUTLINE}
            icon={<DownloadIcon />}
            href={DESKTOP_DOWNLOAD_URL}
          >
            {MAC_APP_WORDS.DOWNLOAD}
          </ButtonLink>
          <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
            {MAC_APP_WORDS.REQUIRES}
          </Text>
        </Stack>
      </AuthPage>
    ) : (
      <AuthPage
        mark={<ProductMark />}
        title="Connect your tools"
        description={TOOLS_PURPOSE}
        foot={foot(!last || !leftUnread, finishLabel)}
        exit={exit}
      >
        <ToolRows />
      </AuthPage>
    );

  return (
    <>
      {page}
      <ConfirmDialog
        open
        confirm={teamDelete}
        gate={leftName}
        other={{ verb: TEAM_DELETE_WORDS.KEEP, onPress: finishNow }}
        question={{
          title: TEAM_DELETE_WORDS.TITLE(teamName),
          body: TEAM_DELETE_WORDS.BODY,
          verb: TEAM_DELETE_WORDS.VERB,
          running: TEAM_DELETE_WORDS.RUNNING,
          loss: CONFIRM_LOSS.IRREVERSIBLE,
          replayUnmasked: true,
          titleReplayMasked: true,
        }}
      >
        <ConfirmConsequences
          lines={[
            TEAM_DELETE_WORDS.JOINED(joined),
            DELETE_WORDS.GONE,
            DELETE_WORDS.AGENTS,
            DELETE_WORDS.INSTALLED,
          ]}
        />
      </ConfirmDialog>
    </>
  );
}
