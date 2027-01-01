import {
  CUSTOM_MCP_AUTH_OPTIONS,
  CUSTOM_MCP_FIELD,
  CUSTOM_MCP_WORDS,
  type CustomMcpField,
  type CustomMcpForm,
  type CustomMcpServer,
  clientSecretSaved,
  draftedForm,
  editedForm,
  formHeld,
  headerNameProblem,
  headerValueProblem,
  headerValueSaved,
  nameProblem,
  removeQuestion,
  serverState,
  urlProblem,
} from "@repo/features/custom-mcp-form";
import {
  CUSTOM_MCP_AUTH,
  CUSTOM_MCP_STATUS,
  type CustomMcpSetupProposal,
} from "@repo/features/custom-mcp-wire";
import { loadingWords } from "@repo/features/words";
import {
  ActionRow,
  ConfirmAsk,
  FOOTER_TONE,
  footerToneOf,
  ListSection,
  LoadingRow,
  MenuPickRow,
  ReadFailedSection,
  releaseFields,
  SCREEN_GROUND,
  Screen,
  SettingsForm,
  WORDS_LOOK,
  WordsField,
} from "@repo/ui-native";
import { useLocalSearchParams } from "expo-router";
import { type ReactNode, useEffect, useState } from "react";
import { useCloseSheet } from "../../../close-sheet.js";
import { useProposedCustomMcp } from "../../../inbox/proposal-edit-route.js";
import { READING_SERVERS } from "../../../integrations/custom-mcp-section.js";
import { useSignedInWorkspace } from "../../../integrations/signed-in-workspace.js";
import {
  useCustomMcpServers,
  useCustomMcpWrites,
} from "../../../integrations/use-custom-mcp-servers.js";
import { heldNote } from "../../../refusal-place.js";
import { PushedBar } from "../../../screens/manager-sheets.js";
import { SheetBar } from "../../../sheet-bar.js";
import { DISCARD_CHANGES_WORDS, useKeptWords } from "../../../use-kept-words.js";
import { useBackWhenGone } from "../../../workspace-people.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

const FIELD_ID = {
  NAME: "custom-mcp-name-field",
  URL: "custom-mcp-url-field",
  HEADER_NAME: "custom-mcp-header-name-field",
  HEADER_VALUE: "custom-mcp-header-value-field",
  CLIENT_ID: "custom-mcp-client-id-field",
  CLIENT_SECRET: "custom-mcp-client-secret-field",
} as const;

const READING_PROPOSAL = loadingWords("the proposal");

const SAVED_MASK = "••••••••••••";

const AUTH_OPTIONS = CUSTOM_MCP_AUTH_OPTIONS.map(({ value, label }) => ({ id: value, label }));

const WORK = { SAVE: "save", SIGN_IN: "sign-in", REMOVE: "remove" } as const;

type Work = (typeof WORK)[keyof typeof WORK];

interface Refusal {
  readonly at: CustomMcpField | typeof WORK.SIGN_IN | typeof WORK.REMOVE;
  readonly words: string;
}

export default function CustomMcpServerScreen() {
  const { server, proposal } = useLocalSearchParams<{ server?: string; proposal?: string }>();
  const { accountId, workspaceId } = useSignedInWorkspace();

  return proposal === undefined ? (
    <WorkspaceServer key={`${accountId}:${workspaceId}`} name={server} workspaceId={workspaceId} />
  ) : (
    <ProposedServer key={`${accountId}:${proposal}`} itemId={proposal} />
  );
}

function ProposedServer({ itemId }: { readonly itemId: string }) {
  const proposed = useProposedCustomMcp(itemId);
  const leave = useBackWhenGone(false);
  const close = useCloseSheet();

  if (proposed === undefined) {
    return (
      <ServerPage title={CUSTOM_MCP_WORDS.ADD} onCancel={close}>
        <ListSection>
          <LoadingRow words={READING_PROPOSAL} />
        </ListSection>
      </ServerPage>
    );
  }

  return (
    <ServerForm
      workspaceId={proposed.workspaceId}
      proposal={proposed.proposal}
      opened={undefined}
      live={undefined}
      leave={leave}
    />
  );
}

function WorkspaceServer({
  name,
  workspaceId,
}: {
  readonly name: string | undefined;
  readonly workspaceId: string | undefined;
}) {
  const read = useCustomMcpServers(workspaceId);
  const live = read.data?.servers.find((each) => each.name === name);

  const leave = useBackWhenGone(
    name !== undefined && read.data !== undefined && live === undefined,
  );

  const [opened, setOpened] = useState(live);

  if (opened === undefined && live !== undefined) setOpened(live);

  if (name === undefined || opened !== undefined) {
    return (
      <ServerForm workspaceId={workspaceId} opened={opened} live={live ?? opened} leave={leave} />
    );
  }

  return (
    <ServerPage title={name}>
      {read.failed ? (
        <ReadFailedSection words={CUSTOM_MCP_WORDS.READ_FAILED} onRetry={read.retry} />
      ) : (
        <ListSection>
          <LoadingRow words={READING_SERVERS} />
        </ListSection>
      )}
    </ServerPage>
  );
}

function ServerPage({
  title,
  act,
  onCancel,
  children,
}: Pick<Parameters<typeof SheetBar>[0], "title" | "act"> & {
  readonly onCancel?: (() => void) | undefined;
  readonly children: ReactNode;
}) {
  const bar = act === undefined ? { title } : { title, act };

  return (
    <>
      {onCancel === undefined ? <PushedBar {...bar} /> : <SheetBar {...bar} onCancel={onCancel} />}
      <Screen ground={SCREEN_GROUND.GROUPED}>
        <SettingsForm>{children}</SettingsForm>
      </Screen>
    </>
  );
}

function FieldSection({
  title,
  problem,
  children,
}: {
  readonly title: string;
  readonly problem: string | undefined;
  readonly children: ReactNode;
}) {
  return (
    <ListSection
      title={title}
      footer={problem}
      footerTone={footerToneOf(problem)}
      footerComesAndGoes
    >
      {children}
    </ListSection>
  );
}

function ServerForm({
  workspaceId,
  proposal,
  opened,
  live,
  leave,
}: {
  readonly workspaceId: string | undefined;
  readonly proposal?: CustomMcpSetupProposal | undefined;
  readonly opened: CustomMcpServer | undefined;
  readonly live: CustomMcpServer | undefined;
  readonly leave: () => void;
}) {
  const writes = useCustomMcpWrites(workspaceId);
  const edited = opened?.status === CUSTOM_MCP_STATUS.DRAFT ? undefined : opened;

  const [blank] = useState(() =>
    edited === undefined ? draftedForm(proposal ?? opened) : editedForm(edited),
  );

  const [form, setForm] = useState<CustomMcpForm>(blank);
  const [advanced, setAdvanced] = useState(blank.clientId !== "");
  const [asking, setAsking] = useState(false);
  const [work, setWork] = useState<Work | undefined>(undefined);
  const [refusal, setRefusal] = useState<Refusal | undefined>(undefined);
  const [note] = useState(() => heldNote(() => undefined));
  useEffect(() => {
    note.hold();

    return note.letGo;
  }, [note]);

  const busy = work !== undefined;
  const changed = formHeld(form, blank);
  const kept = useKeptWords(changed);
  const close = useCloseSheet(kept);

  const change = (next: Partial<CustomMcpForm>) => {
    setForm((now) => ({ ...now, ...next }));
    setRefusal(undefined);
  };

  const refusedAt = (at: Refusal["at"]) => (refusal?.at === at ? refusal.words : undefined);

  const sayAt =
    (at: Refusal["at"]): typeof note.inPlace =>
    (words, noticed, failure) => {
      setRefusal({ at, words });

      return note.inPlace(words, noticed, failure);
    };

  const run = (next: Work, start: () => Promise<boolean> | undefined) => {
    if (busy) return;
    setRefusal(undefined);
    const started = start();

    if (started === undefined) return;
    setWork(next);
    void started.finally(() => setWork(undefined));
  };

  const exit = { release: kept.release, leave };

  const save = () =>
    run(WORK.SAVE, () =>
      writes.save(form, edited, {
        exit,
        refused: (field, words, noticed, failure) => sayAt(field)(words, noticed, failure),
      }),
    );

  const unsigned =
    live !== undefined &&
    (live.status === CUSTOM_MCP_STATUS.SIGN_IN || live.status === CUSTOM_MCP_STATUS.EXPIRED)
      ? live
      : undefined;

  const signInProblem =
    refusedAt(WORK.SIGN_IN) ??
    (unsigned?.status === CUSTOM_MCP_STATUS.EXPIRED ? serverState(unsigned) : undefined);

  const formProblem = refusedAt(CUSTOM_MCP_FIELD.FORM);
  const clientProblem = refusedAt(CUSTOM_MCP_FIELD.CLIENT_ID);
  const removeProblem = refusedAt(WORK.REMOVE);
  const question = opened === undefined ? undefined : removeQuestion(opened.name);

  return (
    <>
      <ServerPage
        title={edited?.name ?? CUSTOM_MCP_WORDS.ADD}
        onCancel={proposal === undefined ? undefined : close}
        act={{
          words: work === WORK.SAVE ? CUSTOM_MCP_WORDS.CONNECTING : CUSTOM_MCP_WORDS.SAVE,
          disabled: busy || (edited !== undefined && !changed) || !writes.ready(form, edited),
          onPress: save,
        }}
      >
        {unsigned === undefined ? null : (
          <ListSection
            footer={signInProblem ?? serverState(unsigned)}
            footerTone={footerToneOf(signInProblem)}
          >
            <ActionRow
              label={CUSTOM_MCP_WORDS.SIGN_IN}
              disabled={busy || changed}
              onPress={() =>
                run(WORK.SIGN_IN, () => writes.signIn(unsigned.name, sayAt(WORK.SIGN_IN)))
              }
            />
          </ListSection>
        )}
        <FieldSection
          title={CUSTOM_MCP_WORDS.NAME}
          problem={refusedAt(CUSTOM_MCP_FIELD.NAME) ?? nameProblem(form.name)}
        >
          <WordsField
            look={WORDS_LOOK.LINE}
            placeholder={CUSTOM_MCP_WORDS.NAME_PLACEHOLDER}
            label={CUSTOM_MCP_WORDS.NAME}
            initialWords={blank.name}
            onWords={(name) => change({ name })}
            verbatim
            autoFocus={opened === undefined && proposal === undefined}
            disabled={busy}
            testId={FIELD_ID.NAME}
          />
        </FieldSection>
        <FieldSection
          title={CUSTOM_MCP_WORDS.URL}
          problem={refusedAt(CUSTOM_MCP_FIELD.URL) ?? urlProblem(form.url)}
        >
          <WordsField
            look={WORDS_LOOK.LINE}
            placeholder={CUSTOM_MCP_WORDS.URL_PLACEHOLDER}
            label={CUSTOM_MCP_WORDS.URL}
            initialWords={blank.url}
            onWords={(url) => change({ url })}
            verbatim
            url
            disabled={busy}
            testId={FIELD_ID.URL}
          />
        </FieldSection>
        <ListSection
          footer={refusedAt(CUSTOM_MCP_FIELD.AUTH)}
          footerTone={footerToneOf(refusedAt(CUSTOM_MCP_FIELD.AUTH))}
        >
          <MenuPickRow
            label={CUSTOM_MCP_WORDS.AUTH}
            options={AUTH_OPTIONS}
            picked={form.auth}
            disabled={busy}
            onPick={(id) => {
              const picked = CUSTOM_MCP_AUTH_OPTIONS.find((option) => option.value === id);

              if (picked !== undefined) {
                void releaseFields().then(() => change({ auth: picked.value }));
              }
            }}
          />
        </ListSection>
        {form.auth === CUSTOM_MCP_AUTH.HEADER ? (
          <>
            <FieldSection
              title={CUSTOM_MCP_WORDS.HEADER_NAME}
              problem={refusedAt(CUSTOM_MCP_FIELD.HEADER_NAME) ?? headerNameProblem(form)}
            >
              <WordsField
                look={WORDS_LOOK.LINE}
                placeholder={CUSTOM_MCP_WORDS.HEADER_NAME}
                label={CUSTOM_MCP_WORDS.HEADER_NAME}
                initialWords={form.headerName}
                onWords={(headerName) => change({ headerName })}
                verbatim
                disabled={busy}
                testId={FIELD_ID.HEADER_NAME}
              />
            </FieldSection>
            <FieldSection
              title={CUSTOM_MCP_WORDS.HEADER_VALUE}
              problem={refusedAt(CUSTOM_MCP_FIELD.HEADER_VALUE) ?? headerValueProblem(form, edited)}
            >
              <WordsField
                look={WORDS_LOOK.SECRET}
                placeholder={
                  headerValueSaved(form, edited) ? SAVED_MASK : CUSTOM_MCP_WORDS.HEADER_VALUE
                }
                label={CUSTOM_MCP_WORDS.HEADER_VALUE}
                initialWords={form.headerValue}
                onWords={(headerValue) => change({ headerValue })}
                disabled={busy}
                testId={FIELD_ID.HEADER_VALUE}
              />
            </FieldSection>
          </>
        ) : null}
        {form.auth === CUSTOM_MCP_AUTH.OAUTH ? (
          <ListSection
            title={CUSTOM_MCP_WORDS.ADVANCED}
            foldable
            folded={!advanced && clientProblem === undefined}
            onFold={(folded) => void releaseFields().then(() => setAdvanced(!folded))}
            footer={clientProblem ?? (advanced ? CUSTOM_MCP_WORDS.CLIENT_HINT : undefined)}
            footerTone={footerToneOf(clientProblem)}
          >
            <WordsField
              look={WORDS_LOOK.LINE}
              placeholder={CUSTOM_MCP_WORDS.CLIENT_ID}
              label={CUSTOM_MCP_WORDS.CLIENT_ID}
              initialWords={form.clientId}
              onWords={(clientId) => change({ clientId })}
              verbatim
              disabled={busy}
              testId={FIELD_ID.CLIENT_ID}
            />
            <WordsField
              look={WORDS_LOOK.SECRET}
              placeholder={
                clientSecretSaved(form, edited) ? SAVED_MASK : CUSTOM_MCP_WORDS.CLIENT_SECRET
              }
              label={CUSTOM_MCP_WORDS.CLIENT_SECRET}
              initialWords={form.clientSecret}
              onWords={(clientSecret) => change({ clientSecret })}
              disabled={busy || form.clientId.trim() === ""}
              testId={FIELD_ID.CLIENT_SECRET}
            />
          </ListSection>
        ) : null}
        {formProblem === undefined ? null : (
          <ListSection footer={formProblem} footerTone={FOOTER_TONE.FAILURE}>
            {null}
          </ListSection>
        )}
        {opened === undefined ? null : (
          <ListSection footer={removeProblem} footerTone={footerToneOf(removeProblem)}>
            <ActionRow
              label={CUSTOM_MCP_WORDS.REMOVE}
              destructive
              centered
              disabled={busy}
              onPress={() => setAsking(true)}
            />
          </ListSection>
        )}
      </ServerPage>
      <ConfirmAsk
        title={DISCARD_CHANGES_WORDS.QUESTION}
        act={DISCARD_CHANGES_WORDS.DISCARD}
        destructive
        presented={kept.asking}
        onAct={kept.discard}
        onDismiss={kept.stay}
      />
      <ConfirmAsk
        title={question?.title ?? ""}
        message={question?.body}
        act={question?.verb ?? ""}
        destructive
        presented={asking}
        onDismiss={() => setAsking(false)}
        onAct={() => {
          setAsking(false);

          if (opened === undefined) return;
          run(WORK.REMOVE, () => writes.remove(opened.name, exit, sayAt(WORK.REMOVE)));
        }}
      />
    </>
  );
}
