import { messageRefusalWords } from "@repo/features/agent-refusal-words";
import { AGENT_BOUNDS, type AgentSummary, closedToSome } from "@repo/features/agent-wire";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import { LINK_DESTINATION, linkOf } from "@repo/features/link-grammar";
import { forwardedMessageLine, type LinkedMessageKey } from "@repo/features/message-preview-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { loadingWords } from "@repo/features/words";
import { isManager, managersFirst } from "@repo/features/workspace-managers-model";
import { ACT_KIND } from "@repo/host/acts";
import {
  CHIP_WIDTH,
  DIALOG_SIZE,
  DIALOG_TONE,
  Dialog,
  DialogActions,
  ErrorLine,
  ErrorState,
  type MenuRow,
  POPOVER_ALIGN,
  POPOVER_WIDTH,
  Spinner,
  STATUS_TONE,
  Stack,
  TextArea,
} from "@repo/ui";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { useAsyncAction } from "@repo/ui/use-async-action";
import { isUuid } from "@repo/wire";
import { type QueryClient, useMutation, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useMemo, useRef, useState } from "react";
import { type ActResult, actFailureWords } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { LinkWorkspaceProvider } from "../copy-link-item.js";
import { useRunChoices } from "../desktop/use-run-choices.js";
import { enterKeyHint, enterSubmitKey } from "../enter-sends.js";
import { failureShown, unreadShown } from "../failure-report.js";
import { QUERY_ROOT } from "../query-keys.js";
import { replayMaskedError } from "../settings/marks.js";
import { Picker } from "../settings/picker-row.js";
import { showToast } from "../toast.js";
import { toastChip } from "../toast-chip.js";
import { agentMenuRow, useAgentRowPlace } from "./agent-menu-row.js";
import { agentName } from "./agent-model.js";
import { LinkDirectory, useLinkWorkspace } from "./link-workspace.js";
import { MentionedAgents } from "./mentioned-place.js";
import { splitByReach } from "./message-preview-read.js";
import { mentionableAgent } from "./task-mentions.js";
import { TranscriptWords } from "./transcript-blocks.js";
import { useKnownNames } from "./use-known-names.js";
import { OnLeavingHere, useOpenLink } from "./use-open-link.js";
import { useListedAgent } from "./use-workspace-agents.js";

export interface Forwarding {
  readonly linked: LinkedMessageKey;
  readonly workspace: string;
}

const WORDS = {
  TITLE: "Forward message",
  TO: "To",
  CHOOSE: "Choose a Manager or agent",
  SEARCH: "Search Managers and agents",
  MANAGERS: "Managers",
  AGENTS: "Agents",
  NO_MATCH: "No Managers or agents match",
  UNREAD: "Couldn't load agents",
  NOTE: "Add a note",
  FORWARD: "Forward",
  FORWARDING: "Forwarding",
  FORWARDED: "Forwarded to",
  OPEN: "Open",
} as const;

const NOTE_BREAK = "\n\n";

const NOTE_ROWS = 2;

interface Refusal {
  readonly words: string;
  readonly cause: unknown;
}

function unanswered(cause: unknown): Refusal {
  return { words: actFailureWords(cause), cause };
}

async function keepsCopy(
  client: QueryClient,
  linked: LinkedMessageKey,
  source: AgentSummary | undefined,
): Promise<boolean> {
  if (source === undefined || closedToSome(source)) return false;

  if (isManager(source)) return !isUuid(linked.messageId);

  return (await splitByReach(client, [{ linked }])).readable.length > 0;
}

function useSendForward(linked: LinkedMessageKey, readerId: string | undefined) {
  const source = useListedAgent(linked.agentId);
  const { mutateAsync: chatSend } = useMutation(actMutation(ACT_KIND.AGENTS_CHAT_SEND));
  const { mutateAsync: agentMessage } = useMutation(actMutation(ACT_KIND.AGENTS_MESSAGE));
  const client = useQueryClient();

  return async (to: AgentSummary, text: string, clientKey: string) => {
    const message = { agentId: to.id, text, clientKey };

    const answer:
      | ActResult<typeof ACT_KIND.AGENTS_CHAT_SEND>
      | ActResult<typeof ACT_KIND.AGENTS_MESSAGE> = isManager(to)
      ? await chatSend({
          ...message,
          ...((await keepsCopy(client, linked, source)) ? { showLinked: true } : undefined),
        })
      : await agentMessage(message);

    if ("failure" in answer) {
      return { words: messageRefusalWords(answer, to, readerId), cause: answer };
    }

    void client.invalidateQueries({ queryKey: [QUERY_ROOT.MESSAGE_PREVIEW] });

    return undefined;
  };
}

function DestinationPicker({
  workspaceId,
  to,
  disabled,
  onPick,
}: {
  workspaceId: string | undefined;
  to: AgentSummary | undefined;
  disabled: boolean;
  onPick: (agent: AgentSummary) => void;
}): React.JSX.Element {
  const choices = useRunChoices({ workspaceId, repository: null, wantsAgents: true });
  const { agents, found, models, searchFailed, searchAgents, retryAgents } = choices;
  const known = useKnownNames();
  const place = useAgentRowPlace();
  const drawn = { ...place, models };
  const failed = searchFailed || (agents !== undefined && "failed" in agents);
  const recent = agents === undefined || "failed" in agents ? [] : agents.agents;

  const listed = managersFirst(
    [...new Map([...recent, ...(found ?? [])].map((agent) => [agent.id, agent])).values()],
    (agent) => agent,
  );

  const rowOf = (agent: AgentSummary): MenuRow => ({
    ...agentMenuRow(mentionableAgent(agent, known.tasks, models), drawn),
    section: isManager(agent) ? WORDS.MANAGERS : WORDS.AGENTS,
    replayMasked: true,
  });

  const chosen = to === undefined ? undefined : rowOf(to);

  return (
    <Picker
      label={WORDS.TO}
      value={to?.id}
      valueLabel={chosen?.label ?? WORDS.CHOOSE}
      valueReplayMasked={chosen !== undefined}
      valueIcon={chosen?.icon}
      rows={listed.map(rowOf)}
      placeholder={WORDS.SEARCH}
      noMatch={WORDS.NO_MATCH}
      note={
        failed ? (
          <ErrorState onRetry={retryAgents} failure={unreadShown(FAILURE_SURFACE.AGENTS_READ)}>
            {WORDS.UNREAD}
          </ErrorState>
        ) : agents === undefined ? (
          <Spinner delay label={loadingWords("agents")} />
        ) : undefined
      }
      align={POPOVER_ALIGN.START}
      width={CHIP_WIDTH.FILL}
      menuWidth={POPOVER_WIDTH.WIDE}
      disabled={disabled}
      onOpen={() => searchAgents("")}
      onSearch={searchAgents}
      onPick={(id) => {
        const agent = listed.find((each) => each.id === id);

        if (agent !== undefined) onPick(agent);
      }}
    />
  );
}

interface ForwardDialogProps {
  readonly forwarding: Forwarding;
  readonly readerId: string | undefined;
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onExited: () => void;
}

function ForwardCard({
  forwarding: { linked, workspace },
  readerId,
  open,
  onClose,
  onExited,
}: ForwardDialogProps): ReactNode {
  const [to, setTo] = useState<AgentSummary | undefined>(undefined);
  const [note, setNote] = useState("");
  const sending = useAsyncAction<Refusal>(unanswered);
  const sendForward = useSendForward(linked, readerId);
  const openLink = useOpenLink();
  const line = forwardedMessageLine(linked, workspace);

  const keyed = useRef<{ readonly to: string; readonly text: string; readonly key: string }>(
    undefined,
  );

  const send = () => {
    if (to === undefined || sending.running) return;
    const words = note.trim();
    const text = words === "" ? line : `${words}${NOTE_BREAK}${line}`;

    if (keyed.current?.to !== to.id || keyed.current.text !== text) {
      keyed.current = { to: to.id, text, key: crypto.randomUUID() };
    }

    const { key } = keyed.current;

    void sending
      .run(() => sendForward(to, text, key))
      .then((sent) => {
        if (!sent) return;
        onClose();
        const link = linkOf({ kind: LINK_DESTINATION.AGENT, agentId: to.id }, workspace);

        showToast({
          words: WORDS.FORWARDED,
          chip: toastChip(ENTITY_KIND.AGENT, agentName(to)),
          tone: STATUS_TONE.COMPLETE,
          action: { label: WORDS.OPEN, href: link, onPress: () => openLink(link) },
        });
      });
  };

  const { refusal } = sending;

  return (
    <Dialog
      open={open}
      title={WORDS.TITLE}
      size={DIALOG_SIZE.COMPOSER}
      busy={sending.running}
      refused={refusal !== undefined}
      holding={note.trim() !== ""}
      onDismiss={onClose}
      onExited={onExited}
      actions={
        <DialogActions
          onCancel={onClose}
          act={{
            verb: WORDS.FORWARD,
            tone: DIALOG_TONE.PRIMARY,
            running: WORDS.FORWARDING,
            busy: sending.running,
            disabled: to === undefined,
            onPress: send,
          }}
        />
      }
    >
      <Stack>
        <DestinationPicker
          workspaceId={useLinkWorkspace(workspace)?.id}
          to={to}
          disabled={sending.running}
          onPick={(agent) => {
            setTo(agent);
            sending.clear();
          }}
        />
        <ReplayPrivate>
          <TextArea
            label={WORDS.NOTE}
            placeholder={WORDS.NOTE}
            value={note}
            rows={NOTE_ROWS}
            grow
            maxLength={AGENT_BOUNDS.MAX_MESSAGE_CHARS - NOTE_BREAK.length - line.length}
            disabled={sending.running}
            submitKey={enterSubmitKey()}
            enterKeyHint={enterKeyHint()}
            onSubmit={send}
            onChange={(words) => {
              setNote(words);
              sending.clear();
            }}
          />
        </ReplayPrivate>
        <ReplayPrivate>
          <OnLeavingHere leaving={onClose}>
            <TranscriptWords text={line} />
          </OnLeavingHere>
        </ReplayPrivate>
        {refusal === undefined ? null : (
          <ErrorLine
            error={replayMaskedError({
              words: refusal.words,
              failure: failureShown({ surface: FAILURE_SURFACE.AGENT_SEND, cause: refusal.cause }),
            })}
          />
        )}
      </Stack>
    </Dialog>
  );
}

export function ForwardDialog(props: ForwardDialogProps): ReactNode {
  const { workspace } = props.forwarding;
  const { readerId } = props;
  const mentioned = useMemo(() => ({ models: undefined, me: readerId }), [readerId]);

  return (
    <LinkWorkspaceProvider value={workspace}>
      <MentionedAgents value={mentioned}>
        <LinkDirectory workspace={workspace}>
          <ForwardCard {...props} />
        </LinkDirectory>
      </MentionedAgents>
    </LinkWorkspaceProvider>
  );
}
