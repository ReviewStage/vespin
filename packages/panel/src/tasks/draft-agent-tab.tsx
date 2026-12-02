import { forkChoice, startingWords } from "@repo/features/agent-fork-model";
import { AGENT_STATUS, hasWordsOrFiles } from "@repo/features/agent-wire";
import { rejectedFailure } from "@repo/features/failure-remedy";
import type { MacOffer } from "@repo/features/models-wire";
import { EXPERIMENT } from "@repo/settings";
import { useSecond } from "@repo/ui";
import { ConversationLead } from "@repo/ui/conversation";
import { TAB_WORDS } from "@repo/ui/tab-strip-model";
import { useAsyncAction } from "@repo/ui/use-async-action";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { useAgentDefault } from "../account-choices.js";
import { appStateQuery, selectNewAgentServersOff } from "../use-app-state.js";
import type { CallWhenStarted } from "../voice-call.js";
import { useWorkspaceExperiment } from "../workspace-experiments.js";
import { useNewAgentPermissionMode } from "./agent-approvals.js";
import { AgentComposer, COMPOSER_DOCK_CLASS } from "./agent-composer.js";
import { agentName, modelsRunOn, unrunnableChoice } from "./agent-model.js";
import type { TranscriptCards } from "./agent-tab.js";
import { AgentTabFoot, AgentTabFrame } from "./agent-tab-frame.js";
import { ArchivedComposerNote } from "./archived-note.js";
import { useHandedWords } from "./box-words.js";
import { ConnectAgentBanner } from "./connect-agent-banner.js";
import { ForkChip, SuggestionChip } from "./fork-action.js";
import { NewTaskRunsOnChip, useStartRunsOn } from "./runs-on.js";
import type { AgentComposerControl, ComposerNote } from "./use-agent-composer.js";
import type { AgentDraft, AgentsControl } from "./use-agents.js";
import { WorkingLine } from "./working-time.js";

/**
 * draft-agent-tab.tsx -- the tab of a coding agent not yet started: an empty transcript and the composer, whose first message starts the agent on it.
 *
 * Opened from the task's column's "+", it is drawn as an agent's tab is with
 * nothing yet said: nothing where the transcript would be, since the
 * composer's placeholder is the one prompt, and at the tab's foot the
 * composer, focused as the tab opens, with the model
 * chip on the account's default once that is read. Nothing reaches the
 * service until the first send, which starts the agent with those words, the
 * files attached, or both as its prompt, never the description, on the model
 * the chip names where the developer
 * changed it and else on the account's default, in the task's repository;
 * the tab then gives way to the agent's own. The words and the choice are
 * the draft's, held by its owner, as are the files, so they wait while the
 * tab is away. The model chip's menu offers the Permissions row a running
 * agent's does, on the member's Default permissions until a pick, which
 * goes with the Start so the agent's first launch runs on it
 * (`useNewAgentPermissionMode`), a fork's and a continue's alike. A
 * send that did not start it
 * leaves the words in the box with why under it and what mends it: Retry,
 * which asks again under the draft's own key, or, for a repository out of
 * reach, the press its reason names, a move of the task asking again by
 * itself once it lands. Closing the tab lets the draft go, and since
 * nothing was started, nothing is left behind. Talk, in the round button's
 * place while the box is empty, starts the agent blank, handed nothing, on
 * the chips, and calls it once it lands, so its first words are the
 * caller's (`agent-talk.tsx`); a call that ends with nothing said lets the
 * agent go. A fork's and a suggestion's draft offer no Talk. While the agent its page
 * draws is archived, nothing starts from it, so the box gives way to the
 * note that offers Unarchive, and the words written wait in the draft until
 * it is back.
 *
 * A draft may fork one of the task's agents at one of its messages
 * (`fork-action.tsx`): a chip over the box names the source and the message,
 * the model chip starts on the source's model and effort, and a send forks
 * the source there with the box's words and files as the developer's note,
 * an empty box forking alone. The chip's × lets the fork go, leaving an
 * ordinary draft with its words. A draft may continue one of the agents
 * on its whole transcript the same way, its chip naming the source alone.
 * While a fork's or a continue's Start is out, which copies the source's
 * work before the new agent starts and may take a while, the tab stands on
 * a working line at the log's top saying so, counting from the send, as the
 * agent's own tab says its start, over the held box;
 * once it lands the tab gives way to the new agent's, and a Start that did
 * not land leaves the line for the note and Retry under the box, the words
 * kept.
 *
 * The box wears New task's
 * Runs on chip after its "+" (`runs-on.tsx`), listing Cloud and the
 * member's devices, read as the tab opens where no read has listed them.
 * It starts on where a Start naming no place would run (`useStartRunsOn`):
 * a fork's or a continue's source's place, else the member's newest agent
 * on the task's, else their last pick; a send names a place only once one
 * is picked here, held by the draft as its other chips are, and the service
 * decides otherwise.
 *
 * A draft New task handed over (`use-agents.ts`'s `onHandDraft`)
 * is a task whose agent the service refused as New task started them
 * both: it holds the words and files New task's box held, the model picked
 * on its chip where one was, and why (`refused`), which the tab shows under
 * the box with Retry and what mends it, as a refused send of the
 * developer's own would, until the next send. Where New task's chip was
 * left on the account's default, the draft holds no model, so its chip
 * shows the default this tab read and its Retry names none.
 */

/** No server switched off, as a draft stands before the account's settings are read. */
const NONE_OFF: readonly string[] = [];

/** A draft has nothing to stop, so its box's Stop answers nothing. */
const NOTHING_TO_STOP = () => Promise.resolve(false);

/** The devices Runs on offers before a read lists any: none, so it offers Cloud alone. */
const NO_DEVICES: readonly MacOffer[] = [];

/** What a fork's working line names its source as where the task does not list it. */
const UNLISTED_SOURCE = "the agent";

/** The working line a fork's or a continue's draft stands on while its Start is out, saying the stage it is likely at and counting from the send. */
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
}: {
  draft: AgentDraft;
  control: AgentsControl;
  /** The workspace of the task the draft starts its agent in, which decides whether Gemini's models are offered; none where it is not known, when they are not. */
  workspaceId: string | undefined;
  /** The cards a fork's source chip hangs, as its tab's own chip does; none where the place draws none. */
  cards?: TranscriptCards | undefined;
}): React.JSX.Element {
  const starting = useAsyncAction<ComposerNote>(rejectedFailure);
  const sending = starting.running;
  // When a fork's or a continue's Start went, which its working line counts from; none while none is out.
  const [sentAt, setSentAt] = useState<number | undefined>(undefined);
  // Note that a send lets the refusal New task handed over go, so a tab opened again after says only its own.
  const shownNote = starting.refusal ?? draft.refused;
  // The account's default as the host holds it, which the chip names until the developer makes a choice of their own.
  const fallback = useAgentDefault().choice;

  // The servers a draft its + menu never switched starts with: the account's choice for new agents.
  const { data: newAgentServersOff = NONE_OFF } = useQuery({
    ...appStateQuery,
    select: selectNewAgentServersOff,
  });

  // Note that the control is read through a ref, because the panel hands a
  // new one on every render and an answer lands on whichever is current.
  const latest = useRef(control);
  latest.current = control;

  const { fork, suggestion } = draft;
  const listed = [...(control.agents ?? []), ...(control.archived ?? [])];
  const source = fork === undefined ? undefined : listed.find((agent) => agent.id === fork.agentId);

  // A fork or a continue its + menu never switched runs on its source's servers, as the service starts it; any other draft, on the account's choice for new agents.
  const unswitchedServers =
    fork === undefined ? newAgentServersOff : (source?.disabledServers ?? NONE_OFF);

  const suggester =
    suggestion === undefined ? undefined : listed.find((agent) => agent.id === suggestion.agentId);

  // A fork runs on its source's model and effort until the developer picks another.
  const choice = draft.choice ?? (source === undefined ? fallback : forkChoice(source));

  // The mode the agent starts in: the one picked on the chip's menu, else the member's Default permissions.
  const mode = useNewAgentPermissionMode({
    model: choice?.model,
    picked: draft.permissionMode,
    choose: (permissionMode) => control.onDraftChange({ permissionMode }),
  });

  // Runs on reads the member's devices where no read has listed them.

  useEffect(() => {
    if (latest.current.macs === undefined) latest.current.readModels();
  }, []);
  const devices = control.macs ?? NO_DEVICES;

  const [device, choosePlace] = useStartRunsOn(
    devices,
    draft.runsOn,
    {
      source,
      agents: [...(control.agents ?? []), ...(control.archived ?? [])],
      me: control.me,
    },
    (runsOn) => control.onDraftChange({ runsOn }),
  );

  // Note that a model nothing of the account's pays for holds Send, with the press that connects one, rather than being refused once sent, but on a device that runs its harness, on the device's own sign-in.
  const geminiOn = useWorkspaceExperiment(workspaceId, EXPERIMENT.GEMINI);

  const models = useMemo(
    () => modelsRunOn(control.models, device, geminiOn),
    [control.models, device, geminiOn],
  );

  const unpaid =
    models === undefined || choice === undefined ? undefined : unrunnableChoice(models, choice);

  const send = () => {
    const prompt = draft.prompt.trim();

    if (unpaid !== undefined) return;

    if (fork === undefined && !hasWordsOrFiles(prompt, draft.attachments)) return;

    if (suggestion !== undefined) {
      void starting.run(() =>
        latest.current.startSuggestion(
          draft.id,
          suggestion,
          prompt,
          draft.choice,
          draft.attachments,
          draft.disabledServers,
          draft.runsOn,
          draft.permissionMode,
        ),
      );

      return;
    }

    void starting.run(() => {
      if (draft.refused !== undefined) latest.current.onDraftChange({ refused: undefined });
      const { id, choice, attachments, disabledServers, permissionMode } = draft;
      const runsOn = draft.runsOn;

      const started =
        fork === undefined
          ? latest.current.startPrompt(
              id,
              prompt,
              choice,
              attachments,
              disabledServers,
              runsOn,
              permissionMode,
            )
          : latest.current.startFork(
              id,
              fork,
              prompt,
              choice,
              attachments,
              disabledServers,
              runsOn,
              permissionMode,
            );

      // Note that the working line stands only once the Start is out, and goes however it lands.
      if (fork !== undefined) setSentAt(Date.now());

      return started.finally(() => setSentAt(undefined));
    });
  };

  // Talk starts the draft's agent blank on its chips and calls it once it lands; a fork or a
  // suggestion starts from another agent's work, so it offers none.
  const talk = (call: CallWhenStarted) => {
    if (unpaid !== undefined) return call(undefined);

    void starting.run(() => {
      if (draft.refused !== undefined) latest.current.onDraftChange({ refused: undefined });
      const { id, choice, disabledServers, runsOn, permissionMode } = draft;

      return latest.current.startBlank(id, choice, disabledServers, runsOn, permissionMode, call);
    });
  };

  const startsTalk =
    fork === undefined && suggestion === undefined
      ? { start: talk, starting: sending || unpaid !== undefined }
      : undefined;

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

  if (control.onUnarchive !== undefined) {
    return (
      <AgentTabFrame label={TAB_WORDS.NEW_AGENT}>
        <AgentTabFoot>
          <ArchivedComposerNote onUnarchive={control.onUnarchive} />
        </AgentTabFoot>
      </AgentTabFrame>
    );
  }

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
        {suggestion === undefined ? null : (
          <SuggestionChip
            suggestion={suggestion}
            source={suggester}
            cards={cards}
            onDrop={control.onDropFork}
          />
        )}
        {unpaid === undefined || models === undefined ? null : (
          <div className={COMPOSER_DOCK_CLASS}>
            <ConnectAgentBanner models={models} unpaid={unpaid} />
          </div>
        )}
        <AgentComposer
          status={AGENT_STATUS.STARTING}
          sendsEmpty={fork !== undefined}
          // Note that a fork's or a continue's words follow its source's brief as a note, so they can't open on `/goal`.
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
            disabled: draft.disabledServers ?? unswitchedServers,
            onSwitch: (next) => control.onDraftChange({ disabledServers: next }),
            onOpenSettings: control.onOpenIntegrations,
          }}
          onStop={NOTHING_TO_STOP}
          startsTalk={startsTalk}
          followsUp={false}
          keywords={control.keywords}
          skills={control.readSkills}
          tools={
            suggestion === undefined
              ? (narrow) => (
                  <NewTaskRunsOnChip
                    devices={devices}
                    device={device}
                    disabled={sending}
                    narrow={narrow}
                    onChoose={choosePlace}
                  />
                )
              : undefined
          }
        />
      </AgentTabFoot>
    </AgentTabFrame>
  );
}
