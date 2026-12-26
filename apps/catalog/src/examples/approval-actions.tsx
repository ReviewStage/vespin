import {
  APPROVAL_ACTION,
  ApprovalActions,
  Button,
  DENY_NOTE_WORDS,
  type DenyNoteDoors,
  GAP,
  Inline,
  Stack,
} from "@repo/ui";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const GIVEN = {
  [APPROVAL_ACTION.ALLOW]: "Allowed",
  [APPROVAL_ACTION.ALLOW_FOR_AGENT]: "Always allowed",
  [APPROVAL_ACTION.DENY]: "Denied",
} as const;

function denyNote({ onDeny, onCancel }: DenyNoteDoors): React.JSX.Element {
  return (
    <Inline>
      <Button onClick={() => onDeny(undefined)}>{DENY_NOTE_WORDS.DENY}</Button>
      <Button onClick={onCancel}>{DENY_NOTE_WORDS.CANCEL}</Button>
    </Inline>
  );
}

function Answerable(): React.JSX.Element {
  const [given, setGiven] = useState<string | undefined>(undefined);

  if (given !== undefined) return <span>{given}</span>;

  return (
    <ApprovalActions
      note={denyNote}
      onAnswer={(action, message) =>
        setGiven(message === undefined ? GIVEN[action] : `${GIVEN[action]}: ${message}`)
      }
    />
  );
}

function ApprovalActionsExample(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="approval-actions-waiting" title="Waiting on an answer">
        <Answerable />
      </CatalogSection>
      <CatalogSection id="approval-actions-command" title="Always allow naming its command">
        <ApprovalActions note={denyNote} command="pnpm test *" onAnswer={() => undefined} />
      </CatalogSection>
      <CatalogSection id="approval-actions-answering" title="An answer out">
        <Stack gap={GAP.BLOCK}>
          <ApprovalActions
            note={denyNote}
            answering={APPROVAL_ACTION.ALLOW}
            onAnswer={() => undefined}
          />
        </Stack>
      </CatalogSection>
    </>
  );
}

export const APPROVAL_ACTIONS_EXAMPLE: Example = {
  id: "approval-actions",
  title: "Approval actions",
  Render: ApprovalActionsExample,
};
