import { PRODUCT_NAME } from "@repo/features/product-name";
import { ACT_UNREACHED_WORDS } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import { selectAppSettingsView, selectWorkspaces } from "@repo/host/app-state-reads";
import {
  APP_SETTING_SCHEMA,
  SETUP_AUDIENCE,
  SETUP_STEP,
  type SetupAudience,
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
  FOOTER_TONE,
  GLYPH,
  glyphSymbol,
  ListSection,
  PickRows,
  SCREEN_GROUND,
  Screen,
  SettingsForm,
  useAsyncAction,
  useColors,
  ValueRow,
  WORDS_LOOK,
  WordsField,
} from "@repo/ui-native";
import { actionRefused } from "@repo/wire";
import { useQuery } from "@tanstack/react-query";
import { Redirect, Stack, useFocusEffect, useNavigation, useRouter } from "expo-router";
import { type ReactNode, useCallback, useEffectEvent, useState } from "react";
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

const WORDS = {
  READING: "Reading your account",
  WELCOME: `Welcome to ${PRODUCT_NAME}`,
  AUDIENCE: "Who you'll use it with",
  SURVEY: "Tell us about yourself",
  OTHER: "Tell us more",
  TEAM_NEW: "Create a team workspace",
  TEAM_MADE: "Your team workspace",
  TEAM_NAME: "Team name",
  WORKSPACE: "Workspace",
  AGENT: "Connect an agent",
  AGENT_PURPOSE: "Set up a plan or an API key.",
  GITHUB: "Connect GitHub",
  TOOLS: "Connect your tools",
  TOOLS_PURPOSE:
    "Agents read and update Linear, Slack, Sentry, and Notion with your own access. Connect them anytime in Settings › Integrations.",
  CONTINUE: "Continue",
  SKIP: "Skip",
  FINISH: "Finish",
  CREATE: "Create",
  CREATING: "Creating",
  BACK: "Back",
  SIGN_OUT: "Sign out",
} as const;

const AUDIENCES = [
  { id: SETUP_AUDIENCE.ME, label: "Just me" },
  { id: SETUP_AUDIENCE.TEAM, label: "With my team" },
] as const satisfies readonly { id: SetupAudience; label: string }[];

const TEAM_NAME_FIELD_ID = "setup-team-name";

type Said = { words?: string };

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
  subtitle,
  press,
  children,
}: {
  readonly read: SetupPlaceRead;
  readonly at: number;
  readonly title: string;
  readonly subtitle?: string | undefined;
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
      <Screen ground={SCREEN_GROUND.GROUPED} subtitle={subtitle}>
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
      <ListSection title={WORDS.AUDIENCE}>
        <PickRows options={AUDIENCES} picked={audience} onPick={pick} />
      </ListSection>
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
  const acts = useHostActs();
  const write = useWrite();
  const { workspaces, choose } = useSetupWorkspace(read);
  const [name, setName] = useState("");
  const create = useAsyncAction(() => ACT_UNREACHED_WORDS);
  const { team } = read.place;
  const placeRead = useQuery({ ...appStateQuery, select: selectAppSettingsView }).data?.accountRead;

  const make = () => {
    void create.run(() => {
      const said: Said = {};

      return write(
        () =>
          acts[ACT_KIND.WORKSPACE_CREATE]({ name: name.trim() }).then((workspace) => {
            read.move({ team: workspace.id });
            choose(workspace.id);
            forward();
          }),
        {
          inPlace: (words) => {
            said.words = words;
          },
        },
      ).then(() => said.words);
    });
  };

  if (team !== undefined) {
    const made = workspaces.find((workspace) => workspace.id === team)?.name ?? name.trim();

    return (
      <StepFrame
        read={read}
        at={at}
        title={WORDS.TEAM_MADE}
        press={{ label: WORDS.CONTINUE, onPress: forward }}
      >
        <ListSection>
          <ValueRow label={WORDS.WORKSPACE} value={made} />
        </ListSection>
      </StepFrame>
    );
  }

  return (
    <StepFrame
      read={read}
      at={at}
      title={WORDS.TEAM_NEW}
      press={{
        label: create.running ? WORDS.CREATING : WORDS.CREATE,
        onPress: make,
        disabled: name.trim() === "" || create.running || placeRead !== true,
      }}
    >
      <ListSection title={WORDS.WORKSPACE} footer={create.refusal} footerTone={FOOTER_TONE.FAILURE}>
        <WordsField
          look={WORDS_LOOK.LINE}
          placeholder={WORDS.TEAM_NAME}
          onWords={(words) => {
            setName(words);
            create.clear();
          }}
          testId={TEAM_NAME_FIELD_ID}
        />
      </ListSection>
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
        subtitle={WORDS.AGENT_PURPOSE}
        press={{
          label: at === read.steps.length - 1 ? WORDS.FINISH : WORDS.CONTINUE,
          onPress: forward,
          disabled: !connected,
        }}
      >
        <AgentKeySections onRemove={removal.remove} />
      </StepFrame>
      {removal.ask}
    </>
  );
}

function GitHubStep({ read, at, forward }: StepProps) {
  const { workspaceId } = useSetupWorkspace(read);
  const reached = useWorkspaceRepositories(workspaceId).listed.length > 0;

  return (
    <StepFrame
      read={read}
      at={at}
      title={WORDS.GITHUB}
      press={{ label: reached ? WORDS.CONTINUE : WORDS.SKIP, onPress: forward, skip: !reached }}
    >
      {workspaceId === undefined ? null : (
        <GitHubSection key={workspaceId} workspaceId={workspaceId} />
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

function useFinishSetup(): () => void {
  const acts = useHostActs();
  const write = useWrite();

  return () =>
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
  const finish = useFinishSetup();
  const at = read.steps.indexOf(step);
  useLivePlace(step);

  const keep = useEffectEvent(() => {
    if (at >= 0) read.keepAt(at);
  });

  useFocusEffect(useCallback(() => keep(), []));

  if (at < 0) return <Redirect href="/setup" />;

  const next = read.steps[at + 1];

  const forward = () => {
    if (next === undefined) return finish();
    read.move({ at: at + 1 });
    router.push({ pathname: SETUP_STEP_ROUTE, params: { step: next } });
  };

  const props = { read, at, forward };

  switch (step) {
    case SETUP_STEP.WELCOME:
      return <WelcomeStep {...props} />;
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
