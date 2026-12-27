import {
  CLOUD_ENVIRONMENT_HEAD,
  setByVespinNote,
  VARIABLE_KIND,
  VARIABLE_KIND_LABEL,
  VARIABLE_WORDS,
  variableChanger,
  variableChangeWord,
  variableDeleteTitle,
  variableKind,
} from "@repo/features/cloud-environment-words";
import { matchesTokens, searchTokens } from "@repo/features/search-tokens";
import { agoText } from "@repo/features/time-format";
import { loadingWords } from "@repo/features/words";
import type { WorkspaceVariable } from "@repo/features/workspace-environment-wire";
import type { AppWorkspaceVariable } from "@repo/host/app-state";
import {
  ActionRow,
  ConfirmAsk,
  GLYPH,
  ListSection,
  LoadingRow,
  NoteRow,
  ReadFailedSection,
  useMinute,
} from "@repo/ui-native";
import { Stack } from "expo-router";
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

export type VariablesRead = SectionRead<{ readonly variables: readonly AppWorkspaceVariable[] }>;

export interface VariableWrites {
  readonly save: (variable: {
    readonly name: string;
    readonly value: string;
    readonly secret: boolean;
  }) => void;
  readonly remove: (name: string) => void;
}

interface VariablesSource {
  readonly standalone?: boolean;
  readonly read: VariablesRead;
  readonly readerId: string | undefined;
  readonly adds: boolean;
  readonly manages: boolean;
  readonly onOpen: (name?: string) => void;
  readonly onDelete: (name: string) => void;
}

interface VariablesSection {
  readonly search: ReactNode;
  readonly searching: boolean;
  readonly section: ReactNode;
  readonly ask: ReactNode;
}

export function useVariablesSection({
  standalone = false,
  read,
  readerId,
  adds,
  manages,
  onOpen,
  onDelete,
}: VariablesSource): VariablesSection {
  const now = useMinute();
  const saved = read.data?.variables;
  const [deleting, setDeleting] = useState<WorkspaceVariable | undefined>(undefined);
  const [query, setQuery] = useState("");
  const found = searchTokens(query);
  const searching = found.length > 0;
  const add = adds && saved !== undefined ? () => onOpen() : undefined;

  const listed = (variables: readonly AppWorkspaceVariable[]) =>
    variables.filter((variable) => matchesTokens([variable.name], found));

  return {
    searching,
    search: (
      <Stack.Screen>
        <Stack.SearchBar
          placeholder={VARIABLE_WORDS.SEARCH}
          autoCapitalize="none"
          onChangeText={(event) => setQuery(event.nativeEvent.text)}
          onCancelButtonPress={() => setQuery("")}
        />
      </Stack.Screen>
    ),
    section: (
      <ReadSection
        title={CLOUD_ENVIRONMENT_HEAD.VARIABLES}
        read={read}
        reading={loadingWords("the variables")}
        failed={VARIABLE_WORDS.READ_FAILED}
        footer={({ variables }) =>
          variables.length === 0
            ? VARIABLE_WORDS.NONE
            : listed(variables).length === 0
              ? VARIABLE_WORDS.NO_MATCH
              : undefined
        }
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
            {listed(variables).map((variable) => {
              const kind = variableKind(variable);

              return (
                <NoteRow
                  key={variable.name}
                  symbol={kind === VARIABLE_KIND.CONFIG ? GLYPH.OPTIONS : GLYPH.PRIVATE}
                  code
                  words={variable.name}
                  detail={setByVespinNote(variable.name)}
                  line={`${VARIABLE_KIND_LABEL[kind]} · ${variableLine(variable, readerId, now)}`}
                  onPress={() => onOpen(variable.name)}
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
