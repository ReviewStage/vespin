import {
  CLOUD_ENVIRONMENT_HEAD,
  SECRET_VARIABLE_WORDS,
  setByVespinNote,
  VARIABLE_WORDS,
  variableAddProblem,
  variableChanger,
  variableChangeWord,
  variableDeleteTitle,
} from "@repo/features/cloud-environment-words";
import { agoText } from "@repo/features/time-format";
import { loadingWords } from "@repo/features/words";
import type { WorkspaceVariable } from "@repo/features/workspace-environment-wire";
import type { AppWorkspaceVariable } from "@repo/host/app-state";
import { HELD_STANDING, type HeldRead, heldValue } from "@repo/host/held-read";
import {
  ActionRow,
  askForWords,
  ConfirmAsk,
  GLYPH,
  ListSection,
  LoadingRow,
  NoteRow,
  ReadFailedSection,
  useMinute,
  WORDS_KIND,
} from "@repo/ui-native";
import { type ReactNode, useState } from "react";

function changerWords(
  variable: WorkspaceVariable,
  readerId: string | undefined,
): string | undefined {
  const changer = variableChanger(variable);

  if (changer === undefined) return undefined;

  return changer.userId === readerId ? "you" : changer.name;
}

function variableLine(variable: AppWorkspaceVariable, readerId: string | undefined, now: number) {
  if (variable.sending === true) return VARIABLE_WORDS.SAVING;

  const said = `${variableChangeWord(variable)} ${agoText(variable.updatedAt, now)}`;
  const who = changerWords(variable, readerId);

  return who === undefined ? said : `${said} ${VARIABLE_WORDS.BY} ${who}`;
}

export interface SectionRead<Answer> {
  readonly data: Answer | undefined;
  readonly failed: boolean;
  readonly retry: () => void;
}

export function heldSectionRead<Answer>(
  read: HeldRead<Answer>,
  retry: () => void,
): SectionRead<Answer> {
  return { data: heldValue(read), failed: read.standing === HELD_STANDING.NEVER_FAILED, retry };
}

export function ReadSection<Answer>({
  title,
  footer,
  read,
  reading,
  failed,
  add,
  rows,
}: {
  readonly title: string;
  readonly footer: (answer: Answer) => string | undefined;
  readonly read: SectionRead<Answer>;
  readonly reading: string;
  readonly failed: string;
  readonly add?: Parameters<typeof ListSection>[0]["add"];
  readonly rows: (answer: Answer) => ReactNode;
}) {
  if (read.failed) {
    return <ReadFailedSection title={title} words={failed} onRetry={read.retry} />;
  }

  if (read.data === undefined) {
    return (
      <ListSection title={title}>
        <LoadingRow words={reading} />
      </ListSection>
    );
  }

  return (
    <ListSection title={title} footer={footer(read.data)} add={add}>
      {rows(read.data)}
    </ListSection>
  );
}

interface VariablesSource {
  readonly standalone?: boolean;
  readonly read: SectionRead<{ readonly variables: readonly AppWorkspaceVariable[] }>;
  readonly readerId: string | undefined;
  readonly adds: boolean;
  readonly manages: boolean;
  readonly onAdd: (name: string) => void;
  readonly onDelete: (name: string) => void;
}

interface VariablesSection {
  readonly section: ReactNode;
  readonly ask: ReactNode;
}

export function useVariablesSection({
  standalone = false,
  read,
  readerId,
  adds,
  manages,
  onAdd,
  onDelete,
}: VariablesSource): VariablesSection {
  const now = useMinute();
  const saved = read.data?.variables;
  const [deleting, setDeleting] = useState<WorkspaceVariable | undefined>(undefined);
  const [addRefusal, setAddRefusal] = useState<string | undefined>(undefined);

  const addVariable = (saved: readonly WorkspaceVariable[]) =>
    askForWords({
      title: VARIABLE_WORDS.ADD,
      kind: WORDS_KIND.NAME,
      acts: [
        {
          label: VARIABLE_WORDS.NEXT,
          onWords: (name) => {
            const problem = variableAddProblem(name, saved);
            setAddRefusal(problem);

            if (problem !== undefined) return;
            onAdd(name);
          },
        },
      ],
    });

  const add = adds && saved !== undefined ? () => addVariable(saved) : undefined;

  return {
    section: (
      <ReadSection
        title={CLOUD_ENVIRONMENT_HEAD.VARIABLES}
        read={read}
        reading={loadingWords("the variables")}
        failed={VARIABLE_WORDS.READ_FAILED}
        footer={({ variables }) => {
          const lines = [
            addRefusal,
            variables.length === 0 ? VARIABLE_WORDS.NONE : undefined,
          ].filter((words) => words !== undefined);

          return lines.length === 0 ? undefined : lines.join("\n");
        }}
        add={
          !standalone && add !== undefined
            ? {
                label: VARIABLE_WORDS.ADD,
                acts: [{ label: VARIABLE_WORDS.ADD, symbol: GLYPH.ADD, onPress: add }],
              }
            : undefined
        }
        rows={({ variables }) => (
          <>
            {variables.map((variable) => {
              const config = variable.secret === false;
              const kind = config ? "Config" : SECRET_VARIABLE_WORDS.LABEL;
              const line = variableLine(variable, readerId, now);

              return (
                <NoteRow
                  key={variable.name}
                  symbol={standalone ? (config ? GLYPH.OPTIONS : GLYPH.PRIVATE) : undefined}
                  code={standalone}
                  words={variable.name}
                  detail={setByVespinNote(variable.name)}
                  line={standalone ? `${kind} · ${line}` : line}
                  remove={
                    manages
                      ? { label: VARIABLE_WORDS.DELETE, onPress: () => setDeleting(variable) }
                      : undefined
                  }
                />
              );
            })}
            {standalone && add !== undefined ? (
              <ActionRow label={VARIABLE_WORDS.ADD} symbol={GLYPH.ADD} onPress={add} />
            ) : null}
          </>
        )}
      />
    ),
    ask: (
      <ConfirmAsk
        title={deleting === undefined ? "" : variableDeleteTitle(deleting.name)}
        act={VARIABLE_WORDS.DELETE}
        destructive
        presented={deleting !== undefined}
        onDismiss={() => setDeleting(undefined)}
        onAct={() => {
          if (deleting === undefined) return;
          const { name } = deleting;
          setDeleting(undefined);
          onDelete(name);
        }}
      />
    ),
  };
}
