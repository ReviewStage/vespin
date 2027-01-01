import { signedInAccountId } from "@repo/credentials/snapshot";
import {
  addRefusal,
  CUSTOM_MCP_AUTH_OPTIONS,
  CUSTOM_MCP_FIELD,
  CUSTOM_MCP_WORDS,
  type CustomMcpField,
  type CustomMcpForm,
  type CustomMcpServer,
  clientSecretSaved,
  customMcpAddRequest,
  customMcpUpdateRequest,
  draftedForm,
  editedForm,
  editTitle,
  formHeld,
  headerNameProblem,
  headerValueProblem,
  headerValueSaved,
  nameProblem,
  removeQuestion,
  removeRefused,
  serverState,
  signInRefusal,
  urlProblem,
} from "@repo/features/custom-mcp-form";
import {
  CUSTOM_MCP_CALL_FAILURE,
  type CustomMcpFailedView,
  type CustomMcpServersView,
} from "@repo/features/custom-mcp-view";
import {
  CUSTOM_MCP_AUTH,
  CUSTOM_MCP_STATUS,
  type CustomMcpAddFailure,
  type CustomMcpAuth,
  type CustomMcpServersAnswer,
  type CustomMcpSetupProposal,
} from "@repo/features/custom-mcp-wire";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { loadingWords } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import { SHORTCUT_KEY, type ShortcutChord, shortcutKeys } from "@repo/settings/shortcuts";
import {
  ANNOUNCE,
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  CHIP_WIDTH,
  CONFIRM_LOSS,
  ConfirmDialog,
  DIALOG_TONE,
  DISCLOSURE_BODY,
  Dialog,
  DialogActions,
  Disclosure,
  DisclosureBody,
  DisclosureSummary,
  FormField,
  GAP,
  SETTINGS_ROW_CONTROLS,
  SETTINGS_ROW_MARK_WIDTH,
  SETTINGS_ROW_STATE,
  SETTINGS_SKELETON_CONTROL,
  SecretField,
  Select,
  SettingsRowMark,
  SettingsRowStateLine,
  SettingsSection,
  type SettingsSectionSkeletonLayout,
  SettingsSectionsSkeleton,
  STATUS_TONE,
  Stack,
  TEXT_FIELD_FONT,
  TextField,
  useConfirmDialog,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { inputProblem, type ShownError } from "@repo/ui/reported-failure";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { type UseQueryResult, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { actMutation } from "../act-mutations.js";
import { ANSWER_ACCEPTED, useConfirmAct } from "../confirm-act.js";
import { copyThroughShell } from "../copy-feedback.js";
import { customMcpServersQuery } from "../custom-mcp-reads.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { confirmFailure, failureShown, refusedShown } from "../failure-report.js";
import { useToast } from "../toast.js";
import { useAnnounceShown } from "../use-announce-shown.js";
import { selectAccount, useAppStateSlice } from "../use-app-state.js";
import { ReadFailed, replayMaskedError } from "./marks.js";
import { MenuRow } from "./menu-row.js";
import { FIELD_WIDTH } from "./picker-row.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";

const SAVE_CHORD: ShortcutChord = { key: SHORTCUT_KEY.ENTER };

const SECTION_SKELETON: readonly SettingsSectionSkeletonLayout[] = [
  {
    headed: true,
    rows: [
      {
        described: true,
        mark: SETTINGS_ROW_MARK_WIDTH,
        controls: [],
        end: [SETTINGS_SKELETON_CONTROL.MORE],
      },
    ],
  },
];

interface Refusal {
  readonly field: CustomMcpField;
  readonly words: string;
  readonly error: ShownError;
}

function FormRefusal({ words }: { words: string }): React.JSX.Element {
  useAnnounceShown(ANNOUNCE.ALERT, words);

  return (
    <SettingsRowStateLine block state={SETTINGS_ROW_STATE.ATTENTION}>
      <ReplayPrivate>{words}</ReplayPrivate>
    </SettingsRowStateLine>
  );
}

function fieldError(
  field: CustomMcpField,
  refusal: Refusal | undefined,
  problem: string | undefined,
): ShownError | undefined {
  if (refusal !== undefined && refusal.field === field) return replayMaskedError(refusal.error);

  return inputProblem(problem);
}

interface Saved {
  readonly servers: CustomMcpServersAnswer["servers"];
}

type SaveAnswer = Saved | { readonly reason: CustomMcpAddFailure } | CustomMcpFailedView;

interface Save {
  readonly auth: CustomMcpAuth;
  readonly send: () => Promise<SaveAnswer>;
}

interface Saving {
  readonly busy: boolean;
  readonly save: Save | undefined;
}

function inWorkspace(workspaceId: string | undefined) {
  return workspaceId === undefined ? {} : { workspaceId };
}

function useSave(
  form: CustomMcpForm,
  edited: CustomMcpServer | undefined,
  workspaceId: string | undefined,
): Saving {
  const adding = useMutation(actMutation(ACT_KIND.CUSTOM_MCP_SERVERS_ADD));
  const updating = useMutation(actMutation(ACT_KIND.CUSTOM_MCP_SERVERS_UPDATE));
  const busy = adding.isPending || updating.isPending;

  if (edited === undefined) {
    const request = customMcpAddRequest(form);

    return {
      busy,
      save: request && {
        auth: request.auth,
        send: () => adding.mutateAsync({ ...request, ...inWorkspace(workspaceId) }),
      },
    };
  }

  const request = customMcpUpdateRequest(form, edited);

  return {
    busy,
    save: request && {
      auth: form.auth,
      send: () => updating.mutateAsync({ ...request, ...inWorkspace(workspaceId) }),
    },
  };
}

function McpServerDialog({
  workspaceId,
  open,
  drafted,
  edited,
  onSaved,
  onUnopened,
  onClose,
  onExited,
}: {
  workspaceId: string | undefined;
  open: boolean;
  drafted: CustomMcpSetupProposal | undefined;
  edited: CustomMcpServer | undefined;
  onSaved: (servers: CustomMcpServersAnswer) => void;
  onUnopened: () => void;
  onClose: () => void;
  onExited: () => void;
}): React.JSX.Element {
  const [opened] = useState(() =>
    edited === undefined ? draftedForm(drafted) : editedForm(edited),
  );

  const [form, setForm] = useState<CustomMcpForm>(opened);

  const [refusal, setRefusal] = useState<Refusal | undefined>(undefined);
  const [advanced, setAdvanced] = useState(opened.clientId !== "");

  const nameField = useRef<HTMLInputElement | null>(null);
  const sending = useRef(false);
  const { busy, save: ready } = useSave(form, edited, workspaceId);

  const failure =
    edited === undefined
      ? { words: CUSTOM_MCP_WORDS.UNANSWERED, surface: FAILURE_SURFACE.CUSTOM_MCP_SERVER_ADD }
      : {
          words: CUSTOM_MCP_WORDS.EDIT_UNANSWERED,
          surface: FAILURE_SURFACE.CUSTOM_MCP_SERVER_EDIT,
        };

  const change = (next: Partial<CustomMcpForm>) => {
    setForm({ ...form, ...next });
    setRefusal(undefined);
  };

  const unanswered = (cause: unknown) => {
    setRefusal({
      field: CUSTOM_MCP_FIELD.FORM,
      words: failure.words,
      error: {
        words: failure.words,
        failure: failureShown({ surface: failure.surface, cause }),
      },
    });
  };

  const save = () => {
    if (ready === undefined || busy || sending.current) return;
    sending.current = true;
    setRefusal(undefined);

    const sent = ready.send().finally(() => {
      sending.current = false;
    });

    sent.then((answer) => {
      if ("failure" in answer && answer.failure === CUSTOM_MCP_CALL_FAILURE.NOT_OPENED) {
        onUnopened();
        onClose();

        return;
      }

      if ("failure" in answer) return unanswered(answer);

      if ("reason" in answer) {
        const refused = addRefusal(answer.reason, ready.auth);
        const error = inputProblem(refused.words);

        if (error !== undefined) setRefusal({ field: refused.field, words: refused.words, error });

        return;
      }

      onSaved({ servers: answer.servers });
      onClose();
    }, unanswered);
  };

  const formRefusal = refusal?.field === CUSTOM_MCP_FIELD.FORM ? refusal.words : undefined;
  const header = form.auth === CUSTOM_MCP_AUTH.HEADER;
  const oauth = form.auth === CUSTOM_MCP_AUTH.OAUTH;
  const clientRefused = refusal?.field === CUSTOM_MCP_FIELD.CLIENT_ID;

  return (
    <Dialog
      open={open}
      title={edited === undefined ? CUSTOM_MCP_WORDS.ADD : editTitle(edited.name)}
      titleReplayMasked={edited !== undefined}
      busy={busy}
      holding={formHeld(form, opened)}
      initialFocus={nameField}
      onDismiss={onClose}
      onExited={onExited}
      actions={
        <DialogActions
          onCancel={onClose}
          act={{
            verb: CUSTOM_MCP_WORDS.SAVE,
            tone: DIALOG_TONE.PRIMARY,
            running: CUSTOM_MCP_WORDS.CONNECTING,
            busy,
            disabled: ready === undefined,
            keys: shortcutKeys(SAVE_CHORD),
            onPress: save,
          }}
        />
      }
    >
      <Stack gap={GAP.FIELD}>
        <FormField
          label={CUSTOM_MCP_WORDS.NAME}
          error={fieldError(CUSTOM_MCP_FIELD.NAME, refusal, nameProblem(form.name))}
        >
          {(field) => (
            <TextField
              field={field}
              ref={nameField}
              value={form.name}
              font={TEXT_FIELD_FONT.MONO}
              autoCorrect={false}
              spellCheck={false}
              disabled={busy}
              placeholder={CUSTOM_MCP_WORDS.NAME_PLACEHOLDER}
              onEnter={save}
              onChange={(name) => change({ name })}
            />
          )}
        </FormField>
        <FormField
          label={CUSTOM_MCP_WORDS.URL}
          error={fieldError(CUSTOM_MCP_FIELD.URL, refusal, urlProblem(form.url))}
        >
          {(field) => (
            <TextField
              field={field}
              value={form.url}
              font={TEXT_FIELD_FONT.MONO}
              autoCorrect={false}
              spellCheck={false}
              disabled={busy}
              placeholder={CUSTOM_MCP_WORDS.URL_PLACEHOLDER}
              clearable
              copy={copyThroughShell}
              onEnter={save}
              onChange={(url) => change({ url })}
            />
          )}
        </FormField>
        <FormField
          label={CUSTOM_MCP_WORDS.AUTH}
          error={fieldError(CUSTOM_MCP_FIELD.AUTH, refusal, undefined)}
        >
          {(field) => (
            <Select
              aria-label={CUSTOM_MCP_WORDS.AUTH}
              aria-describedby={field["aria-describedby"]}
              aria-invalid={field["aria-invalid"]}
              className={FIELD_WIDTH[CHIP_WIDTH.FILL]}
              disabled={busy}
              value={form.auth}
              options={CUSTOM_MCP_AUTH_OPTIONS}
              onChange={(id) => {
                const picked = CUSTOM_MCP_AUTH_OPTIONS.find((option) => option.value === id);

                if (picked !== undefined) change({ auth: picked.value satisfies CustomMcpAuth });
              }}
            />
          )}
        </FormField>
        {header ? (
          <>
            <FormField
              label={CUSTOM_MCP_WORDS.HEADER_NAME}
              error={fieldError(CUSTOM_MCP_FIELD.HEADER_NAME, refusal, headerNameProblem(form))}
            >
              {(field) => (
                <TextField
                  field={field}
                  value={form.headerName}
                  font={TEXT_FIELD_FONT.MONO}
                  autoCorrect={false}
                  spellCheck={false}
                  disabled={busy}
                  onEnter={save}
                  onChange={(headerName) => change({ headerName })}
                />
              )}
            </FormField>
            <SecretField
              label={CUSTOM_MCP_WORDS.HEADER_VALUE}
              saved={headerValueSaved(form, edited)}
              error={fieldError(
                CUSTOM_MCP_FIELD.HEADER_VALUE,
                refusal,
                headerValueProblem(form, edited),
              )}
              value={form.headerValue}
              disabled={busy}
              onEnter={save}
              onChange={(headerValue) => change({ headerValue })}
            />
          </>
        ) : null}
        {oauth ? (
          <Disclosure open={advanced || clientRefused} onOpenChange={setAdvanced}>
            <DisclosureSummary>{CUSTOM_MCP_WORDS.ADVANCED}</DisclosureSummary>
            <DisclosureBody inset={DISCLOSURE_BODY.FLUSH}>
              <Stack gap={GAP.FIELD}>
                <FormField
                  label={CUSTOM_MCP_WORDS.CLIENT_ID}
                  description={CUSTOM_MCP_WORDS.CLIENT_HINT}
                  optional
                  error={fieldError(CUSTOM_MCP_FIELD.CLIENT_ID, refusal, undefined)}
                >
                  {(field) => (
                    <TextField
                      field={field}
                      value={form.clientId}
                      font={TEXT_FIELD_FONT.MONO}
                      autoCorrect={false}
                      spellCheck={false}
                      disabled={busy}
                      onEnter={save}
                      onChange={(clientId) => change({ clientId })}
                    />
                  )}
                </FormField>
                <SecretField
                  label={CUSTOM_MCP_WORDS.CLIENT_SECRET}
                  saved={clientSecretSaved(form, edited)}
                  optional
                  value={form.clientSecret}
                  disabled={busy || form.clientId.trim() === ""}
                  onEnter={save}
                  onChange={(clientSecret) => change({ clientSecret })}
                />
              </Stack>
            </DisclosureBody>
          </Disclosure>
        ) : null}
        {formRefusal === undefined ? null : <FormRefusal words={formRefusal} />}
      </Stack>
    </Dialog>
  );
}

interface CustomMcpSignIn {
  readonly signIn: () => void;
  readonly busy: boolean;
  readonly error: ShownError | undefined;
}

export function useCustomMcpSignIn(name: string, workspaceId: string | undefined): CustomMcpSignIn {
  const signing = useMutation(actMutation(ACT_KIND.CUSTOM_MCP_SERVERS_SIGN_IN));
  const [error, setError] = useState<ShownError | undefined>(undefined);

  const failed = (words: string, cause: unknown) =>
    setError({
      words,
      failure: failureShown({ surface: FAILURE_SURFACE.CUSTOM_MCP_SERVER_SIGN_IN, cause }),
    });

  const signIn = () => {
    setError(undefined);
    signing.mutateAsync({ name, ...inWorkspace(workspaceId) }).then(
      (answer) => {
        if (!("failure" in answer) && answer.started) return;

        if ("failure" in answer) {
          failed(
            answer.failure === CUSTOM_MCP_CALL_FAILURE.NOT_OPENED
              ? CUSTOM_MCP_WORDS.NOT_OPENED
              : CUSTOM_MCP_WORDS.SIGN_IN_UNANSWERED,
            answer,
          );

          return;
        }

        setError(
          refusedShown(signInRefusal(answer.reason), FAILURE_SURFACE.CUSTOM_MCP_SERVER_SIGN_IN),
        );
      },
      (cause: unknown) => failed(CUSTOM_MCP_WORDS.SIGN_IN_UNANSWERED, cause),
    );
  };

  return { signIn, busy: signing.isPending, error };
}

interface RowControl {
  readonly control: React.ReactNode;
  readonly error: ShownError | undefined;
}

function rowControl(
  server: CustomMcpServer,
  signIn: CustomMcpSignIn,
  onSetUp: () => void,
): RowControl {
  switch (server.status) {
    case CUSTOM_MCP_STATUS.CONNECTED:
      return { control: undefined, error: undefined };
    case CUSTOM_MCP_STATUS.DRAFT:
      return {
        control: (
          <Button variant={BUTTON_VARIANT.OUTLINE} size={BUTTON_SIZE.COMPACT} onClick={onSetUp}>
            {CUSTOM_MCP_WORDS.SET_UP}
          </Button>
        ),
        error: undefined,
      };
    case CUSTOM_MCP_STATUS.SIGN_IN:
    case CUSTOM_MCP_STATUS.EXPIRED:
      return {
        control: (
          <Button
            variant={BUTTON_VARIANT.OUTLINE}
            size={BUTTON_SIZE.COMPACT}
            busy={signIn.busy}
            busyLabel={CUSTOM_MCP_WORDS.SIGN_IN}
            onClick={signIn.signIn}
          >
            {CUSTOM_MCP_WORDS.SIGN_IN}
          </Button>
        ),
        error: replayMaskedError(signIn.error),
      };
  }
}

function ServerRow({
  workspaceId,
  server,
  onSetUp,
  onEdit,
  onRemoved,
}: {
  workspaceId: string | undefined;
  server: CustomMcpServer;
  onSetUp: (server: CustomMcpServer) => void;
  onEdit: (server: CustomMcpServer) => void;
  onRemoved: (servers: CustomMcpServersAnswer) => void;
}): React.JSX.Element {
  const removal = useMutation(actMutation(ACT_KIND.CUSTOM_MCP_SERVERS_REMOVE));
  const signIn = useCustomMcpSignIn(server.name, workspaceId);
  const control = rowControl(server, signIn, () => onSetUp(server));

  const refused: ActionResult = {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: removeRefused(server.name),
  };

  const confirmAct = useConfirmAct(removal, {
    send: () =>
      removal.mutateAsync({ name: server.name, ...inWorkspace(workspaceId) }).then((answer) => {
        if (!("failure" in answer)) onRemoved(answer);
      }),
    answered: (answer: CustomMcpServersView): ActionResult =>
      "failure" in answer ? refused : ANSWER_ACCEPTED,
    failed: () => refused,
  });

  const confirm = useConfirmDialog(
    confirmAct,
    confirmFailure(FAILURE_SURFACE.CUSTOM_MCP_SERVER_REMOVE),
  );

  return (
    <>
      <MenuRow
        thing={server.name}
        actions={[
          ...(server.status === CUSTOM_MCP_STATUS.DRAFT
            ? []
            : [
                {
                  label: CUSTOM_MCP_WORDS.EDIT,
                  icon: <GLYPH.RENAME />,
                  onSelect: () => onEdit(server),
                },
              ]),
          {
            label: CUSTOM_MCP_WORDS.REMOVE,
            icon: <GLYPH.DELETE />,
            danger: true,
            onSelect: confirm.ask,
          },
        ]}
        row={{
          leading: (
            <SettingsRowMark>
              <EntityGlyph kind={ENTITY_KIND.SERVER} />
            </SettingsRowMark>
          ),
          label: <ReplayPrivate>{server.name}</ReplayPrivate>,
          description: (
            <>
              <ReplayPrivate>{server.url}</ReplayPrivate>
              {` · ${serverState(server)}`}
            </>
          ),
          control: control.control,
          controls: SETTINGS_ROW_CONTROLS.BESIDE,
          error: control.error,
        }}
      />
      <ConfirmDialog
        open
        confirm={confirm}
        question={{
          ...removeQuestion(server.name),
          loss: CONFIRM_LOSS.IRREVERSIBLE,
          titleReplayMasked: true,
        }}
      />
    </>
  );
}

interface Opening {
  readonly drafted?: CustomMcpSetupProposal;
  readonly edited?: CustomMcpServer;
}

interface CustomMcpSetup {
  readonly read: UseQueryResult<CustomMcpServersView>;
  readonly servers: CustomMcpServersAnswer["servers"] | undefined;
  readonly stand: (servers: CustomMcpServersAnswer) => void;
  readonly open: (next: Opening) => void;
  readonly dialog: React.ReactNode;
}

export function useCustomMcpSetup(workspaceId: string | undefined, reads = true): CustomMcpSetup {
  const accountId = signedInAccountId(useAppStateSlice(selectAccount));
  const query = customMcpServersQuery(accountId, workspaceId);
  const read = useQuery({ ...query, enabled: accountId !== undefined && reads });
  const client = useQueryClient();
  const [shown, setShown] = useState(false);
  const [drawn, setDrawn] = useState(false);
  const [opening, setOpening] = useState<Opening>({});
  const toast = useToast();
  const answer = reads ? read.data : undefined;

  const open = (next: Opening) => {
    setOpening(next);
    setShown(true);
    setDrawn(true);
  };

  const stand = (servers: CustomMcpServersAnswer) => {
    void client
      .cancelQueries({ queryKey: query.queryKey })
      .then(() => client.setQueryData(query.queryKey, servers));
  };

  return {
    read,
    servers: answer === undefined || "failure" in answer ? undefined : answer.servers,
    stand,
    open,
    dialog: drawn ? (
      <McpServerDialog
        workspaceId={workspaceId}
        key={(opening.edited ?? opening.drafted)?.name ?? ""}
        open={shown}
        drafted={opening.drafted}
        edited={opening.edited}
        onSaved={stand}
        onUnopened={() => {
          void read.refetch();
          toast({
            words: CUSTOM_MCP_WORDS.NOT_OPENED,
            tone: STATUS_TONE.DANGER,
            failure: {
              surface:
                opening.edited === undefined
                  ? FAILURE_SURFACE.CUSTOM_MCP_SERVER_ADD
                  : FAILURE_SURFACE.CUSTOM_MCP_SERVER_EDIT,
              cause: { failure: CUSTOM_MCP_CALL_FAILURE.NOT_OPENED },
            },
          });
        }}
        onClose={() => setShown(false)}
        onExited={() => setDrawn(false)}
      />
    ) : null,
  };
}

export function CustomMcpServersSection({
  workspaceId,
}: {
  workspaceId: string | undefined;
}): React.JSX.Element {
  const { read, servers, stand, open, dialog } = useCustomMcpSetup(workspaceId);

  if (read.isPending && read.fetchStatus !== "idle") {
    return (
      <SettingsSectionsSkeleton
        label={loadingWords(CUSTOM_MCP_WORDS.READING)}
        sections={SECTION_SKELETON}
      />
    );
  }

  return (
    <SettingsSection
      {...settingsSectionHead(SECTION.CUSTOM_MCP_SERVERS)}
      empty={servers?.length === 0 ? CUSTOM_MCP_WORDS.NONE : undefined}
      action={
        <Button variant={BUTTON_VARIANT.OUTLINE} icon={<GLYPH.ADD />} onClick={() => open({})}>
          {CUSTOM_MCP_WORDS.ADD}
        </Button>
      }
    >
      {servers === undefined ? (
        <ReadFailed
          line={CUSTOM_MCP_WORDS.READ_FAILED}
          surface={FAILURE_SURFACE.CUSTOM_MCP_SERVERS_READ}
          error={read.error ?? read.data ?? { failure: CUSTOM_MCP_CALL_FAILURE.UNANSWERED }}
          onRetry={() => void read.refetch()}
        />
      ) : (
        servers.map((server) => (
          <ServerRow
            key={server.name}
            workspaceId={workspaceId}
            server={server}
            onSetUp={(drafted) => open({ drafted })}
            onEdit={(edited) => open({ edited })}
            onRemoved={stand}
          />
        ))
      )}
      {dialog}
    </SettingsSection>
  );
}
