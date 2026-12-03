import { PRODUCT_NAME } from "@repo/features/product-name";
import { WORKSPACE_ROLE_WORDS } from "@repo/features/workspace-role";
import { ACT_KIND } from "@repo/host/acts";
import { selectAppSettingsView, selectWorkspaces } from "@repo/host/app-state-reads";
import {
  APP_SETTING_SCHEMA,
  joinedTeamOf,
  SETUP_AUDIENCE,
  SETUP_AUDIENCE_CHOICES,
  SETUP_STEP,
  SETUP_WORDS,
  type SetupStep,
  SURVEY_OPTIONS,
  SURVEY_OTHER,
  SURVEY_OTHER_MAX_CHARS,
  SURVEY_QUESTION,
  type SurveyOption,
  surveyInOfferedOrder,
} from "@repo/settings";
import {
  ActionRow,
  EmptyState,
  GLYPH,
  glyphSymbol,
  ListSection,
  PickRows,
  SCREEN_GROUND,
  Screen,
  SettingsForm,
  useColors,
  ValueRow,
  WORDS_LOOK,
  WordsField,
  WorkspaceRow,
} from "@repo/ui-native";
import { actionRefused } from "@repo/wire";
import { useQuery } from "@tanstack/react-query";
import { Redirect, Stack, useFocusEffect, useNavigation, useRouter } from "expo-router";
import { type ReactNode, useCallback, useEffectEvent } from "react";
import {
  AgentKeySections,
  agentConnected,
  useAgentKeyRemoval,
  useAgentKeys,
} from "../agent-keys/agent-keys.js";
import { useChosenWorkspace } from "../chosen-workspace.js";
import { GitHubSection } from "../github/github-connection.js";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import {
  askNewTaskAfterSetup,
  letGoNewTaskAfterSetup,
  SETUP_STEP_ROUTE,
  type SetupPlaceRead,
  useLivePlace,
  useSetupPlace,
} from "../setup/setup-place.js";
import { useSurvey } from "../setup/use-survey.js";
import { useSignOut } from "../sign-out.js";
import { useWorkspaceRepositories } from "../tasks/use-start.js";
import { useWrite } from "../use-write.js";
import { selectPhotos, switcherWorkspace } from "../workspace-switcher.js";
import {
  NEW_WORKSPACE_FORM_WORDS,
  NewWorkspaceSection,
  useNewWorkspaceForm,
} from "./workspace-screens.js";

const WORDS = {
  READING: "Reading your account",
  WELCOME: `Welcome to ${PRODUCT_NAME}`,
  JOINING: (team: string) => `You're joining ${team}`,
  INVITED_BY: (inviter: string) => `Invited by ${inviter}`,
  SURVEY: "Tell us about yourself",
  OTHER: "Tell us more",
  TEAM_MADE: "Your team workspace",
  AGENT: "Connect an agent",
  GITHUB: SETUP_WORDS.GITHUB,
  /** Under GitHub's row, the workspace it connects, since the bar's title has no room for its name. */
  GITHUB_FOR: (workspace: string) => `Agents in ${workspace} reach the repositories you add.`,
  PERSONAL: "your personal workspace",
  TOOLS: "Connect your tools",
  TOOLS_PURPOSE:
    "Agents read and update Linear, Slack, Sentry, and Notion with your own access. Connect them anytime in Settings › Integrations.",
  CONTINUE: "Continue",
  SKIP: "Skip",
  FINISH: "Finish",
  BACK: "Back",
  SIGN_OUT: "Sign out",
} as const;

const AUDIENCES = SETUP_AUDIENCE_CHOICES.map((choice) => ({
  id: choice.value,
  label: choice.label,
  hint: choice.detail,
}));

interface StepPress {
  readonly label: string;
  readonly onPress: () => void;
  readonly disabled?: boolean | undefined;
  readonly skip?: boolean | undefined;
}

function useSetupWorkspace(read: SetupPlaceRead) {
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const { chosen, choose } = useChosenWorkspace(workspaces);
  const personal = workspaces.find((workspace) => workspace.personal === true)?.id;
  const { audience, team } = read.place;

  return {
    workspaces,
    personal,
    joined: joinedTeamOf(workspaces),
    choose,
    workspaceId: (audience === SETUP_AUDIENCE.TEAM ? team : personal) ?? chosen?.id,
  };
}

function SignOutSection() {
  const signOut = useSignOut();

  return (
    <ListSection>
      <ActionRow label={WORDS.SIGN_OUT} destructive centered onPress={() => void signOut()} />
    </ListSection>
  );
}

function StepFrame({
  read,
  at,
  title,
  press,
  children,
}: {
  readonly read: SetupPlaceRead;
  readonly at: number;
  readonly title: string;
  readonly press: StepPress;
  readonly children: ReactNode;
}) {
  const colors = useColors();
  const router = useRouter();
  const navigation = useNavigation();
  const before = read.steps[at - 1];

  return (
    <>
      <Stack.Screen options={{ title }} />
      {navigation.canGoBack() || before === undefined ? null : (
        <Stack.Toolbar placement="left">
          <Stack.Toolbar.Button
            icon={glyphSymbol(GLYPH.BACK)}
            accessibilityLabel={WORDS.BACK}
            onPress={() => router.replace({ pathname: SETUP_STEP_ROUTE, params: { step: before } })}
          >
            {WORDS.BACK}
          </Stack.Toolbar.Button>
        </Stack.Toolbar>
      )}
      <Stack.Toolbar placement="right">
        {press.skip === true ? (
          <Stack.Toolbar.Button onPress={press.onPress}>{press.label}</Stack.Toolbar.Button>
        ) : (
          <Stack.Toolbar.Button
            variant="prominent"
            tintColor={colors.ACCENT}
            disabled={press.disabled === true}
            onPress={press.onPress}
          >
            {press.label}
          </Stack.Toolbar.Button>
        )}
      </Stack.Toolbar>
      <Screen ground={SCREEN_GROUND.GROUPED}>
        <SettingsForm>
          {children}
          {at === 0 ? <SignOutSection /> : null}
        </SettingsForm>
      </Screen>
    </>
  );
}

interface StepProps {
  readonly read: SetupPlaceRead;
  readonly at: number;
  readonly forward: () => void;
}

function WelcomeStep({ read, at, forward }: StepProps) {
  const { personal, choose } = useSetupWorkspace(read);
  const { audience, team } = read.place;

  const pick = (id: string) => {
    const chosen = AUDIENCES.find((one) => one.id === id)?.id;

    if (chosen === undefined || chosen === audience) return;
    read.move({ audience: chosen });
    const listed = chosen === SETUP_AUDIENCE.TEAM ? team : personal;

    if (team !== undefined && listed !== undefined) choose(listed);
  };

  return (
    <StepFrame
      read={read}
      at={at}
      title={WORDS.WELCOME}
      press={{ label: WORDS.CONTINUE, onPress: forward }}
    >
      <ListSection title={SETUP_WORDS.AUDIENCE}>
        <PickRows options={AUDIENCES} picked={audience} onPick={pick} />
      </ListSection>
    </StepFrame>
  );
}

/** The team an invited account joins, in Welcome's place: its tile and name, and who invited the account where the service says, else the account's role in it. */
function JoiningStep({ read, at, forward }: StepProps) {
  const { joined } = useSetupWorkspace(read);
  const { data: photos } = useQuery({ ...appStateQuery, select: selectPhotos });
  const inviter = joined?.invitedBy?.name;

  return (
    <StepFrame
      read={read}
      at={at}
      title={joined === undefined ? WORDS.WELCOME : WORDS.JOINING(joined.name)}
      press={{ label: WORDS.CONTINUE, onPress: forward }}
    >
      {joined === undefined ? null : (
        <ListSection>
          <WorkspaceRow
            workspace={switcherWorkspace(joined, false, photos)}
            line={
              inviter === undefined ? WORKSPACE_ROLE_WORDS[joined.role] : WORDS.INVITED_BY(inviter)
            }
          />
        </ListSection>
      )}
    </StepFrame>
  );
}

function SurveyQuestion<Value extends string>({
  title,
  options,
  picked,
  other,
  onPick,
  onOther,
}: {
  readonly title: string;
  readonly options: readonly SurveyOption<Value>[];
  readonly picked: readonly Value[];
  readonly other: string | undefined;
  readonly onPick: (picked: readonly Value[]) => void;
  readonly onOther: (words: string) => void;
}) {
  const toggle = (id: string) => {
    const value = options.find((option) => option.value === id)?.value;

    if (value === undefined) return;
    onPick(picked.includes(value) ? picked.filter((one) => one !== value) : [...picked, value]);
  };

  return (
    <ListSection title={title}>
      <PickRows
        options={options.map((option) => ({ id: option.value, label: option.label }))}
        picked={picked}
        onPick={toggle}
      />
      {picked.some((one) => one === SURVEY_OTHER) ? (
        <WordsField
          look={WORDS_LOOK.LINE}
          placeholder={WORDS.OTHER}
          label={`${title} Other`}
          initialWords={other}
          maxLength={SURVEY_OTHER_MAX_CHARS}
          onWords={onOther}
        />
      ) : null}
    </ListSection>
  );
}

function SurveyStep({ read, at, forward }: StepProps) {
  const { answers, answered, answer, keep } = useSurvey();

  const onward = () => {
    keep();
    forward();
  };

  return (
    <StepFrame
      read={read}
      at={at}
      title={WORDS.SURVEY}
      press={{ label: answered ? WORDS.CONTINUE : WORDS.SKIP, onPress: onward, skip: !answered }}
    >
      <SurveyQuestion
        title={SURVEY_QUESTION.REFERRAL}
        options={SURVEY_OPTIONS.REFERRAL}
        picked={answers.referral ?? []}
        other={answers.referralOther}
        onPick={(picked) =>
          answer({ referral: surveyInOfferedOrder(SURVEY_OPTIONS.REFERRAL, picked) })
        }
        onOther={(referralOther) => answer({ referralOther })}
      />
      <SurveyQuestion
        title={SURVEY_QUESTION.ROLE}
        options={SURVEY_OPTIONS.ROLE}
        picked={answers.role ?? []}
        other={answers.roleOther}
        onPick={(picked) => answer({ role: surveyInOfferedOrder(SURVEY_OPTIONS.ROLE, picked) })}
        onOther={(roleOther) => answer({ roleOther })}
      />
      <SurveyQuestion
        title={SURVEY_QUESTION.INTENT}
        options={SURVEY_OPTIONS.INTENT}
        picked={answers.intent ?? []}
        other={answers.intentOther}
        onPick={(picked) => answer({ intent: surveyInOfferedOrder(SURVEY_OPTIONS.INTENT, picked) })}
        onOther={(intentOther) => answer({ intentOther })}
      />
    </StepFrame>
  );
}

function TeamStep({ read, at, forward }: StepProps) {
  const { workspaces, choose } = useSetupWorkspace(read);
  const { team } = read.place;
  const placeRead = useQuery({ ...appStateQuery, select: selectAppSettingsView }).data?.accountRead;

  const form = useNewWorkspaceForm((workspaceId) => {
    read.move({ team: workspaceId });
    choose(workspaceId);
    forward();
  });

  if (team !== undefined) {
    const made = workspaces.find((workspace) => workspace.id === team)?.name ?? form.name;

    return (
      <StepFrame
        read={read}
        at={at}
        title={WORDS.TEAM_MADE}
        press={{ label: WORDS.CONTINUE, onPress: forward }}
      >
        <ListSection>
          <ValueRow label={NEW_WORKSPACE_FORM_WORDS.WORKSPACE} value={made} />
        </ListSection>
      </StepFrame>
    );
  }

  return (
    <StepFrame
      read={read}
      at={at}
      title={NEW_WORKSPACE_FORM_WORDS.TITLE}
      press={{
        label: form.createLabel,
        onPress: form.create,
        disabled: !form.creatable || placeRead !== true,
      }}
    >
      <NewWorkspaceSection form={form} />
    </StepFrame>
  );
}

function AgentStep({ read, at, forward }: StepProps) {
  const removal = useAgentKeyRemoval();
  const connected = agentConnected(useAgentKeys().answer) === true;

  return (
    <>
      <StepFrame
        read={read}
        at={at}
        title={WORDS.AGENT}
        press={{
          label: at === read.steps.length - 1 ? WORDS.FINISH : WORDS.CONTINUE,
          onPress: forward,
          disabled: !connected,
        }}
      >
        <ListSection footer={SETUP_WORDS.AGENT_PLAN}>{null}</ListSection>
        <AgentKeySections onRemove={removal.remove} />
      </StepFrame>
      {removal.ask}
    </>
  );
}

function GitHubStep({ read, at, forward }: StepProps) {
  const { workspaces, workspaceId } = useSetupWorkspace(read);
  const connected = workspaces.find((workspace) => workspace.id === workspaceId);
  const reached = useWorkspaceRepositories(workspaceId).listed.length > 0;

  return (
    <StepFrame
      read={read}
      at={at}
      title={WORDS.GITHUB}
      press={{ label: reached ? WORDS.CONTINUE : WORDS.SKIP, onPress: forward, skip: !reached }}
    >
      {workspaceId === undefined ? null : (
        <GitHubSection
          key={workspaceId}
          workspaceId={workspaceId}
          footer={
            connected === undefined
              ? undefined
              : WORDS.GITHUB_FOR(connected.personal === true ? WORDS.PERSONAL : connected.name)
          }
        />
      )}
    </StepFrame>
  );
}

function ToolsStep({ read, at, forward }: StepProps) {
  const { workspaceId } = useSetupWorkspace(read);
  const reached = useWorkspaceRepositories(workspaceId).listed.length > 0;

  const finish = () => {
    if (reached) askNewTaskAfterSetup();
    forward();
  };

  return (
    <StepFrame
      read={read}
      at={at}
      title={WORDS.TOOLS}
      press={{ label: WORDS.FINISH, onPress: finish }}
    >
      <ListSection footer={WORDS.TOOLS_PURPOSE}>{null}</ListSection>
    </StepFrame>
  );
}

function useFinishSetup(read: SetupPlaceRead): () => void {
  const acts = useHostActs();
  const write = useWrite();
  const { joined, choose } = useSetupWorkspace(read);

  return () => {
    // Note that an invited account opens on the team it joined, since its own first workspace holds nothing of the team's.
    if (read.place.audience === SETUP_AUDIENCE.INVITED && joined !== undefined) choose(joined.id);

    void write(
      () =>
        acts[ACT_KIND.SETTING_UPDATE]({
          field: APP_SETTING_SCHEMA.setupFinished.field,
          value: true,
        }),
      { refused: actionRefused, retry: true },
    ).then((went) => {
      if (!went) letGoNewTaskAfterSetup();
    });
  };
}

export function SetupWaitScreen() {
  return (
    <Screen ground={SCREEN_GROUND.GROUPED}>
      <EmptyState loading title={WORDS.READING} symbol={GLYPH.WAIT} />
    </Screen>
  );
}

export function SetupStepScreen({ step }: { readonly step: SetupStep }) {
  const router = useRouter();
  const read = useSetupPlace();
  const finish = useFinishSetup(read);
  const at = read.steps.indexOf(step);
  useLivePlace(step);

  const keep = useEffectEvent(() => {
    if (at >= 0) read.keepAt(at);
  });

  useFocusEffect(useCallback(() => keep(), []));

  if (at < 0) return <Redirect href="/setup" />;

  // Note that the next step is read at the press, because Welcome's next step differs by audience and the one just picked is written but not yet read back.
  const forward = () => {
    const next = read.latestSteps()[at + 1];

    if (next === undefined) return finish();
    read.move({ at: at + 1 });
    router.push({ pathname: SETUP_STEP_ROUTE, params: { step: next } });
  };

  const props = { read, at, forward };

  switch (step) {
    case SETUP_STEP.WELCOME:
      return <WelcomeStep {...props} />;
    case SETUP_STEP.JOINING:
      return <JoiningStep {...props} />;
    case SETUP_STEP.SURVEY:
      return <SurveyStep {...props} />;
    case SETUP_STEP.TEAM:
      return <TeamStep {...props} />;
    case SETUP_STEP.AGENT:
      return <AgentStep {...props} />;
    case SETUP_STEP.GITHUB:
      return <GitHubStep {...props} />;
    case SETUP_STEP.TOOLS:
      return <ToolsStep {...props} />;
  }
}
