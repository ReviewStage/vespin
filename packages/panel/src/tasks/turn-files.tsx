import type { AgentTranscriptMessage } from "@repo/features/agent-wire";
import { WORKED_SEPARATOR } from "@repo/features/time-format";
import { countWords, TERM } from "@repo/features/words";
import { CountParts, linesCount, TextButton, Tooltip } from "@repo/ui";
import { createContext, useContext } from "react";
import { useMentionDoors } from "./task-mentions.js";
import { TranscriptAgent } from "./transcript-agent.js";

const OPEN_TURN_CHANGES = "Open turn changes";

const TurnFilesOnContext = createContext<ReadonlyMap<string, string> | undefined>(undefined);

export const TurnFilesOn = TurnFilesOnContext.Provider;

function changedCount(added: number, removed: number) {
  return linesCount(added, removed).filter((_, index) => (index === 0 ? added > 0 : removed > 0));
}

export function TurnFilesRow({
  message,
}: {
  message: AgentTranscriptMessage;
}): React.JSX.Element | null {
  const doors = useMentionDoors();
  const lines = useContext(TurnFilesOnContext);
  const agentId = useContext(TranscriptAgent);
  const changed = message.changedFiles;

  if (lines === undefined || changed === undefined || changed.total === 0) return null;
  const line = lines.get(message.id);
  const openTurn = doors.onOpenTurnChanges;

  const totals = (
    <span className="inline-flex items-center gap-icon-gap tabular-nums">
      {countWords(changed.total, TERM.FILE)}
      <CountParts parts={changedCount(changed.additions, changed.deletions)} />
    </span>
  );

  return (
    <span className="flex min-w-0 items-center" data-turn-files="">
      <span aria-hidden="true" className="whitespace-pre">
        {WORKED_SEPARATOR}
      </span>
      {openTurn === undefined || agentId === undefined || line === undefined ? (
        totals
      ) : (
        <Tooltip label={OPEN_TURN_CHANGES}>
          <TextButton onClick={() => openTurn(agentId, line)}>{totals}</TextButton>
        </Tooltip>
      )}
    </span>
  );
}
