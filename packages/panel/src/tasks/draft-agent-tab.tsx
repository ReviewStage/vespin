import { forkChoice, startingWords } from "@repo/features/agent-fork-model";
import { AGENT_STATUS, hasWordsOrFiles } from "@repo/features/agent-wire";
import { rejectedFailure } from "@repo/features/failure-remedy";
import { type MacOffer, macsIn, pickableMacs } from "@repo/features/models-wire";
import { useSecond } from "@repo/ui";
import { ConversationLead } from "@repo/ui/conversation";
import { TAB_WORDS } from "@repo/ui/tab-strip-model";
import { useAsyncAction } from "@repo/ui/use-async-action";

import type { Store } from "@tanstack/react-store";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useAgentDefault } from "../account-choices.js";
import { useNewAgentDraftWords } from "../composer-drafts.js";
import { usePhoneRoom } from "../stage-room.js";
import { useSteadyDoor } from "../steady-door.js";
import type { CallWhenStarted } from "../voice-call.js";
import { useNewAgentPermissionMode } from "./agent-approvals.js";
import { AgentComposer, COMPOSER_DOCK_CLASS } from "./agent-composer.js";
import { agentName, modelsRunOn, unrunnableChoice } from "./agent-model.js";
import type { TranscriptCards } from "./agent-tab.js";
import { AgentTabFoot, AgentTabFrame } from "./agent-tab-frame.js";
import { AgentCallButton, type NewAgentTalk } from "./agent-talk.js";
import { useHandedWords } from "./box-words.js";
import { ConnectAgentBanner } from "./connect-agent-banner.js";
import { ForkChip } from "./fork-action.js";
import { NewTaskRunsOnChip, useStartRunsOn } from "./runs-on.js";
import type { AgentComposerControl, ComposerNote } from "./use-agent-composer.js";
import type { AgentDraft, AgentsControl, StandingDraft } from "./use-agents.js";
import { WorkingLine } from "./working-time.js";

const NONE_OFF: readonly string[] = [];

const NOTHING_TO_STOP = () => Promise.resolve(false);

const NO_FILES: AgentDraft["attachments"] = [];

const NO_DEVICES: readonly MacOffer[] = [];

const UNLISTED_SOURCE = "the agent";

function StartingLine({
  source,
  sentAt,
}: {
  source: string | undefined;
  sentAt: number;
}): React.JSX.Element {
  const now = useSecond();

  return (
    <WorkingLine
      startedAt={sentAt}
      words={startingWords(source ?? UNLISTED_SOURCE, now - sentAt)}
    />
  );
}

export function DraftAgentTab({
  draft,
  control,
  cards,
  workspaceId,
  talkDoor,
}: {
  draft: AgentDraft;
  control: AgentsControl;
  workspaceId: string | undefined;
  cards?: TranscriptCards | undefined;
  talkDoor: Store<NewAgentTalk | undefined>;
}): React.JSX.Element {
  const starting = useAsyncAction<ComposerNote>(rejectedFailure);
  const sending = starting.running;
  const [sentAt, setSentAt] = useState<number | undefined>(undefined);
  const shownNote = starting.refusal ?? draft.refused;
  const fallback = useAgentDefault().choice;

  const latest = useRef(control);
  latest.current = control;

  const { fork } = draft;
  const listed = [...(control.agents ?? []), ...(control.archived ?? [])];
  const source = fork === undefined ? undefined : listed.find((agent) => agent.id === fork.agentId);

  const unswitchedServers = fork === undefined ? NONE_OFF : (source?.disabledServers ?? NONE_OFF);

  const choice = draft.choice ?? (source === undefined ? fallback : forkChoice(source));

  const mode = useNewAgentPermissionMode({
    model: choice?.model,
    picked: draft.permissionMode,
    choose: (permissionMode) => control.onDraftChange({ permissionMode }),
  });

  useEffect(() => {
    if (latest.current.macs === undefined) latest.current.readModels();
  }, []);
  const { macs, teammateMacs } = control;

  const machines = useMemo(
    () => (macs === undefined ? undefined : macsIn(macs, teammateMacs, workspaceId)),
    [macs, teammateMacs, workspaceId],
  );

  const devices = useMemo(
    () => (machines === undefined ? NO_DEVICES : pickableMacs(machines)),
    [machines],
  );

  const [device, choosePlace, runsOn] = useStartRunsOn(
    machines ?? NO_DEVICES,
    draft.runsOn,
    {
      source,
      agents: [...(control.agents ?? []), ...(control.archived ?? [])],
      me: control.me,
    },
    (runsOn) => control.onDraftChange({ runsOn }),
  );

  const models = useMemo(() => modelsRunOn(control.models, device), [control.models, device]);

  const unpaid =
    models === undefined || choice === undefined ? undefined : unrunnableChoice(models, choice);

  const send = () => {
    const prompt = draft.prompt.trim();

    if (unpaid !== undefined) return;

    if (fork === undefined && !hasWordsOrFiles(prompt, draft.attachments)) return;

    void starting.run(() => {
      if (draft.refused !== undefined) latest.current.onDraftChange({ refused: undefined });
      const { id: draftId, choice, attachments, disabledServers, permissionMode } = draft;
      const start = { draftId, choice, attachments, disabledServers, runsOn, permissionMode };

      const started =
        fork === undefined
          ? latest.current.startPrompt({ ...start, prompt })
          : latest.current.startFork({ ...start, fork, words: prompt });

      if (fork !== undefined) setSentAt(Date.now());

      return started.finally(() => setSentAt(undefined));
    });
  };

  const talk = useSteadyDoor((call: CallWhenStarted) => {
    if (unpaid !== undefined) return call(undefined);

    void starting.run(() => {
      if (draft.refused !== undefined) latest.current.onDraftChange({ refused: undefined });
      const { id: draftId, choice, disabledServers, permissionMode } = draft;

      return latest.current.startBlank({
        draftId,
        choice,
        disabledServers,
        runsOn,
        permissionMode,
        call,
      });
    });
  });

  const phone = usePhoneRoom();
  const talks = fork === undefined;

  const talkHeld =
    sending || unpaid !== undefined || hasWordsOrFiles(draft.prompt.trim(), draft.attachments);

  useLayoutEffect(() => {
    if (!talks) return undefined;
    talkDoor.setState(() => ({ start: talk, held: talkHeld }));

    return () => talkDoor.setState(() => undefined);
  }, [talkDoor, talks, talk, talkHeld]);

  const composer: AgentComposerControl = {
    held: { words: useHandedWords(draft.prompt), attachments: draft.attachments },
    updateHeld: control.onDraftHeld,
    sending: sending || control.start.busy,
    note: shownNote,
    closed: undefined,
    send,
    retry: send,
    sent: [],
  };

  return (
    <AgentTabFrame label={TAB_WORDS.NEW_AGENT}>
      {sentAt === undefined || fork === undefined ? null : (
        <ConversationLead>
          <StartingLine
            source={source === undefined ? undefined : agentName(source, control.models)}
            sentAt={sentAt}
          />
        </ConversationLead>
      )}
      <AgentTabFoot>
        {fork === undefined ? null : (
          <ForkChip fork={fork} source={source} cards={cards} onDrop={control.onDropFork} />
        )}
        {unpaid === undefined || models === undefined ? null : (
          <div className={`carry-dock ${COMPOSER_DOCK_CLASS}`}>
            <ConnectAgentBanner workspaceId={workspaceId} models={models} unpaid={unpaid} />
          </div>
        )}
        <AgentComposer
          status={AGENT_STATUS.STARTING}
          uploadsMedia
          sendsEmpty={fork !== undefined}
          startsGoal={fork === undefined}
          composer={composer}
          sendable={unpaid === undefined}
          model={
            choice === undefined
              ? undefined
              : {
                  choice,
                  note: undefined,
                  choose: (next) => control.onDraftChange({ choice: next }),
                }
          }
          models={models}
          modelsFailed={control.modelsFailed}
          readModels={control.readModels}
          usage={undefined}
          mode={mode}
          servers={{
            workspaceId,
            disabled: draft.disabledServers ?? unswitchedServers,
            onSwitch: (next) => control.onDraftChange({ disabledServers: next }),
            onOpenSettings: control.onOpenIntegrations,
          }}
          onStop={NOTHING_TO_STOP}
          idle={
            phone && talks ? (
              <AgentCallButton into={{ start: talk, held: talkHeld }} inSendPlace />
            ) : undefined
          }
          followsUp={false}
          keywords={control.keywords}
          skills={control.readSkills}
          tools={(narrow) => (
            <NewTaskRunsOnChip
              devices={devices}
              device={device}
              disabled={sending}
              narrow={narrow}
              onChoose={choosePlace}
            />
          )}
        />
      </AgentTabFoot>
    </AgentTabFrame>
  );
}

export function StandingDraftTab({
  draft,
  ...tab
}: Omit<React.ComponentProps<typeof DraftAgentTab>, "draft"> & {
  draft: StandingDraft;
}): React.JSX.Element {
  const words = useNewAgentDraftWords(draft.id);

  return (
    <DraftAgentTab
      {...tab}
      draft={{ ...draft, prompt: words?.text ?? "", attachments: words?.attachments ?? NO_FILES }}
    />
  );
}
