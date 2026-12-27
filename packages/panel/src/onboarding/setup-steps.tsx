import { GITHUB_APPROVAL_WORDS } from "@repo/features/github-held-elsewhere";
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
  type SetupSurface,
  setupAtOf,
  setupGate,
  setupInvitedOf,
  setupPlaceFrom,
  setupPlaceOf,
  setupPlacesJson,
  setupStepsOn,
} from "@repo/settings";
import {
  AuthPage,
  AuthStepFoot,
  ChoiceList,
  CONFIRM_LOSS,
  ConfirmConsequences,
  ConfirmDialog,
  ProductMark,
  useConfirmDialog,
} from "@repo/ui";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Schema } from "effect";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePreferencesWorkspace } from "../account-choices.js";
import { actMutation } from "../act-mutations.js";
import { browserOnMac } from "../app-platform.js";
import { ANSWER_ACCEPTED, refusedWith, useConfirmAct } from "../confirm-act.js";
import { useListsTask, welcomed } from "../desktop/desktop-welcome.js";
import { TILE_SIZE, WorkspaceTile } from "../desktop/workspace-tile.js";
import { useHoldExpiredServerToasts } from "../expired-server-toasts.js";
import { confirmFailure } from "../failure-report.js";
import { providerKeysQuery, workspaceMembersQuery } from "../live-reads.js";
import { MacDownloadLink } from "../mac-download-link.js";
import { signOutSayingFailure } from "../settings/account-section.js";
import { AgentConnectSection } from "../settings/agent-auth-section.js";
import { DELETE_WORDS } from "../settings/workspace-page.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import {
  selectAppSettingsView,
  selectWorkspacesFailed,
  useAppStateSlice,
} from "../use-app-state.js";
import { keptKey, useKept } from "../use-kept.js";
import { countSetupStepErrored, countSetupStepLeft, useSetupStepShown } from "./setup-counts.js";
import { useGitHubApprovalPending, useGitHubReached } from "./setup-github.js";
import { GitHubInstallStep } from "./setup-github-install.js";
import { SurveyQuestions, useSurvey } from "./setup-survey.js";
import { TeamForm, useTeamForm } from "./setup-team.js";

const SETUP_FINISHED = keptKey(
  "app.setupFinished",
  Schema.fromJsonString(Schema.Array(Schema.String)),
);

const SETUP_PLACES = keptKey("app.setupPlace", setupPlacesJson);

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
  const [placesOnDevice] = useKept(SETUP_PLACES, {});
  const [startedHere, setStartedHere] = useState<string>();
  const settings = useAppStateSlice(selectAppSettingsView);
  const localPlace = accountId === undefined ? undefined : placesOnDevice[accountId];

  const workspacesFailed = useAppStateSlice(selectWorkspacesFailed) === true;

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
      (startedHere === accountId ||
        localPlace !== undefined ||
        setupPlaceFrom(settings?.setupPlace) !== undefined),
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

  return <SetupStep {...props} />;
}

interface SetupStepsProps {
  tasks: TasksControl;
  accountId: string;
  onFinish: () => void;
}

function SetupStep({ tasks, accountId, onFinish }: SetupStepsProps): React.JSX.Element {
  const { mutate: updateSetting } = useMutation(actMutation(ACT_KIND.SETTING_UPDATE));
  const { mutateAsync: signOut } = useMutation(actMutation(ACT_KIND.ACCOUNT_SIGN_OUT));

  const { mutate: deleteWorkspace } = useMutation({
    ...actMutation(ACT_KIND.WORKSPACE_DELETE),
    onError: (error) => console.warn("Setup's team workspace was left standing.", error),
  });

  const { mutateAsync: sendTeamDelete, ...deletingTeam } = useMutation(
    actMutation(ACT_KIND.WORKSPACE_DELETE),
  );

  const [, , keepFinished] = useKept(SETUP_FINISHED, []);
  const [placesOnDevice, , changePlaces] = useKept(SETUP_PLACES, {});
  const stored = useAppStateSlice(selectAppSettingsView)?.setupPlace;
  const kept = placesOnDevice[accountId] ?? setupPlaceFrom(stored);
  const { workspaces } = tasks.newTask;
  const place = setupPlaceOf(kept, workspaces);
  const joinedTeam = joinedTeamOf(workspaces);
  const { audience, team } = place;
  const personal = workspaces.find((workspace) => workspace.personal === true)?.id;

  const move = useCallback(
    (change: Partial<SetupPlace>) => {
      changePlaces((places) => {
        const current = setupPlaceOf(places[accountId] ?? setupPlaceFrom(stored), workspaces);

        return { ...places, [accountId]: { ...current, ...change } };
      });
    },
    [accountId, changePlaces, stored, workspaces],
  );

  const setAt = (step: number) => move({ at: step });
  const [agent, setAgent] = useState(false);
  const github = useGitHubReached();
  const [tokenOpen, setTokenOpen] = useState(false);
  const onConnected = useCallback((connected: boolean) => setAgent(connected), []);
  const keys = useQuery(providerKeysQuery(accountId, usePreferencesWorkspace()));
  const survey = useSurvey();

  const surface = browserOnMac() ? SETUP_SURFACE.MAC_BROWSER : SETUP_SURFACE.ELSEWHERE;

  const steps = setupStepsOn(audience, surface);
  const at = setupAtOf(place, surface);
  const step = steps[at] ?? SETUP_STEP.GITHUB;
  const last = at === steps.length - 1;
  useSetupStepShown(step, audience);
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
    teamDeleteAct,
    confirmFailure(FAILURE_SURFACE.WORKSPACE_DELETE),
    { subject: leftTeam !== undefined, surfaceOpen: last },
  );

  const finishing = useRef(false);

  const leave = (skipped: boolean) =>
    countSetupStepLeft({ step, audience }, { skipped, keys: keys.data, github: github.reached });

  const finish = () => {
    if (leftTeam === undefined) return finishNow();

    if (joined.length > 0) return teamDelete.ask();
    deleteWorkspace({ workspaceId: leftTeam, ifAlone: true });
    finishNow();
  };

  function finishNow(): void {
    leave(finishing.current);
    updateSetting({ field: APP_SETTING_SCHEMA.setupFinished.field, value: true });
    keepFinished((finished) =>
      finished.includes(accountId) ? finished : [...finished, accountId],
    );
    changePlaces(({ [accountId]: _done, ...rest }) => rest);

    if (audience === SETUP_AUDIENCE.INVITED && joinedTeam !== undefined) {
      tasks.onChooseWorkspace(joinedTeam.id);
    }

    onFinish();
  }

  const onward = (skipped: boolean) => {
    if (last) {
      finishing.current = skipped;
      finish();

      return;
    }

    leave(skipped);
    setAt(at + 1);
  };

  const forward = () => onward(false);
  const skip = () => onward(true);

  const back = at === 0 ? undefined : () => setAt(at - 1);

  const workspaceId =
    (audience === SETUP_AUDIENCE.TEAM ? team : personal) ?? tasks.newTask.workspaceId;

  const approvalPending = useGitHubApprovalPending(workspaceId);

  const foot = (done: boolean, label = "Continue", skippable = false) => (
    <AuthStepFoot
      at={at + 1}
      total={steps.length}
      onBack={back}
      onSkip={skippable && !done ? skip : undefined}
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
      if (failed.length > 0) {
        countSetupStepErrored({ step, audience });

        return;
      }

      leave(false);
      setAt(at + 1);
    },
  });

  if (step === SETUP_STEP.WELCOME) {
    return (
      <WelcomeStep
        key={accountId}
        audience={audience}
        at={at}
        surface={surface}
        exit={exit}
        onBack={back}
        onContinue={(chosen) => {
          const listed = chosen === SETUP_AUDIENCE.TEAM ? team : personal;

          if (team !== undefined && listed !== undefined) tasks.onChooseWorkspace(listed);
          countSetupStepLeft(
            { step, audience: chosen },
            { skipped: false, keys: keys.data, github: github.reached },
          );
          move({ audience: chosen, at: at + 1 });
        }}
      />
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
            <ReplayPrivate>
              <WorkspaceTile workspace={joinedTeam} size={TILE_SIZE.PAGE} />
            </ReplayPrivate>
          )
        }
        exit={exit}
        title={
          joinedTeam === undefined ? (
            JOINING_WORDS.UNREAD
          ) : (
            <>
              {JOINING_WORDS.TITLE}
              <ReplayPrivate>{joinedTeam.name}</ReplayPrivate>
            </>
          )
        }
        description={
          inviter === undefined ? undefined : (
            <>
              {JOINING_WORDS.INVITED_BY}
              <ReplayPrivate>{inviter}</ReplayPrivate>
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
                    skip();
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
        title={SETUP_WORDS.AGENT}
        foot={foot(agent, last ? "Finish" : "Continue")}
      >
        <AgentConnectSection onConnected={onConnected} />
      </AuthPage>
    );
  }

  const leftName = workspaces.find((one) => one.id === leftTeam)?.name;
  const teamName = leftName ?? TEAM_DELETE_WORDS.UNNAMED;
  const finishLabel = last ? "Finish" : "Continue";

  const page =
    step === SETUP_STEP.GITHUB ? (
      <AuthPage
        mark={<ProductMark />}
        exit={exit}
        title={SETUP_WORDS.GITHUB}
        foot={
          <AuthStepFoot
            at={at + 1}
            total={steps.length}
            onBack={github.saving ? undefined : tokenOpen ? () => setTokenOpen(false) : back}
            onSkip={github.ready || leftUnread || approvalPending ? undefined : skip}
            next={
              github.ready
                ? {
                    label: finishLabel,
                    onPress: () =>
                      github.saveThen(forward, () => countSetupStepErrored({ step, audience })),
                    disabled: leftUnread,
                    busy: github.saving,
                    busyLabel: "Saving",
                  }
                : approvalPending
                  ? { label: GITHUB_APPROVAL_WORDS.SKIP, onPress: skip, disabled: leftUnread }
                  : undefined
            }
          />
        }
      >
        {workspaceId === undefined ? null : (
          <GitHubInstallStep
            key={workspaceId}
            workspaceId={workspaceId}
            tokenOpen={tokenOpen}
            onTokenOpen={setTokenOpen}
            onReached={github.onReached}
          />
        )}
      </AuthPage>
    ) : (
      <AuthPage
        mark={<ProductMark />}
        title={MAC_APP_WORDS.TITLE}
        foot={foot(!leftUnread, finishLabel)}
        exit={exit}
      >
        <MacDownloadLink />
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

interface WelcomeStepProps {
  readonly audience: SetupAudience;
  readonly at: number;
  readonly surface: SetupSurface;
  readonly exit: { readonly label: string; readonly onPress: () => void };
  readonly onBack: (() => void) | undefined;
  readonly onContinue: (chosen: SetupAudience) => void;
}

function WelcomeStep({
  audience,
  at,
  surface,
  exit,
  onBack,
  onContinue,
}: WelcomeStepProps): React.JSX.Element {
  const [picked, setPicked] = useState<SetupAudience>(audience);
  const total = setupStepsOn(picked, surface).length;

  return (
    <AuthPage
      mark={<ProductMark />}
      exit={exit}
      title={`Welcome to ${PRODUCT_NAME}`}
      foot={
        <AuthStepFoot
          at={at + 1}
          total={total}
          onBack={onBack}
          next={{ label: "Continue", onPress: () => onContinue(picked) }}
        />
      }
    >
      <ChoiceList
        legend={SETUP_WORDS.AUDIENCE}
        options={SETUP_AUDIENCE_CHOICES}
        value={[picked]}
        onChange={([chosen]) => {
          if (chosen !== undefined) setPicked(chosen);
        }}
      />
    </AuthPage>
  );
}
