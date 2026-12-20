import { signedInAccountId } from "@repo/credentials/snapshot";
import { CUSTOM_MCP_CALL_FAILURE, type CustomMcpServersView } from "@repo/features/custom-mcp-view";
import {
  CUSTOM_MCP_AUTH,
  CUSTOM_MCP_STATUS,
  type CustomMcpAuth,
  type CustomMcpServersAnswer,
} from "@repo/features/custom-mcp-wire";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { loadingWords } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import { SHORTCUT_KEY, type ShortcutChord } from "@repo/settings/shortcuts";
import {
  ANNOUNCE,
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
  SETTINGS_ROW_MARK_WIDTH,
  SETTINGS_ROW_STATE,
  SETTINGS_SKELETON_CONTROL,
  SecretField,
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
import { ReplayMask, ReplayUnmask } from "@repo/ui/session-replay-marks";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { actMutation } from "../act-mutations.js";
import { ANSWER_ACCEPTED, useConfirmAct } from "../confirm-act.js";
import { customMcpServersQuery } from "../custom-mcp-reads.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { confirmFailure, failureShown, refusedShown } from "../failure-report.js";
import { useToast } from "../toast.js";
import { useAnnounceShown } from "../use-announce-shown.js";
import { selectAccount, useAppStateSlice } from "../use-app-state.js";
import {
  addRefusal,
  CUSTOM_MCP_AUTH_OPTIONS,
  CUSTOM_MCP_FIELD,
  CUSTOM_MCP_WORDS,
  type CustomMcpField,
  type CustomMcpForm,
  customMcpAddRequest,
  draftedForm,
  formHeld,
  headerNameProblem,
  nameProblem,
  removeQuestion,
  removeRefused,
  signInRefusal,
  toolCount,
  urlProblem,
} from "./custom-mcp-form.js";
import { ReadFailed, replayMaskedError } from "./marks.js";
import { MenuRow } from "./menu-row.js";
import { Picker } from "./picker-row.js";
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

type CustomMcpServer = CustomMcpServersAnswer["servers"][number];

interface Refusal {
  readonly field: CustomMcpField;
  readonly words: string;
  readonly error: ShownError;
}

function FormRefusal({ words }: { words: string }): React.JSX.Element {
  useAnnounceShown(ANNOUNCE.ALERT, words);

  return (
    <SettingsRowStateLine block state={SETTINGS_ROW_STATE.ATTENTION}>
      <ReplayMask>{words}</ReplayMask>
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

function inWorkspace(workspaceId: string | undefined) {
  return workspaceId === undefined ? {} : { workspaceId };
}

function AddMcpServerDialog({
  workspaceId,
  open,
  drafted,
  onAdded,
  onUnopened,
  onClose,
  onExited,
}: {
  workspaceId: string | undefined;
  open: boolean;
  drafted: CustomMcpServer | undefined;
  onAdded: (servers: CustomMcpServersAnswer) => void;
  onUnopened: () => void;
  onClose: () => void;
  onExited: () => void;
}): React.JSX.Element {
  const [opened] = useState(() => draftedForm(drafted));
  const [form, setForm] = useState<CustomMcpForm>(opened);

  const [refusal, setRefusal] = useState<Refusal | undefined>(undefined);
  const [advanced, setAdvanced] = useState(false);

  const adding = useMutation(actMutation(ACT_KIND.CUSTOM_MCP_SERVERS_ADD));
  const nameField = useRef<HTMLInputElement | null>(null);
  const sending = useRef(false);
  const request = customMcpAddRequest(form);
  const busy = adding.isPending;

  const change = (next: Partial<CustomMcpForm>) => {
    setForm({ ...form, ...next });
    setRefusal(undefined);
  };

  const unanswered = (cause: unknown) => {
    setRefusal({
      field: CUSTOM_MCP_FIELD.FORM,
      words: CUSTOM_MCP_WORDS.UNANSWERED,
      error: {
        words: CUSTOM_MCP_WORDS.UNANSWERED,
        failure: failureShown({ surface: FAILURE_SURFACE.CUSTOM_MCP_SERVER_ADD, cause }),
      },
    });
  };

  const save = () => {
    if (request === undefined || busy || sending.current) return;
    sending.current = true;
    setRefusal(undefined);

    const sent = adding.mutateAsync({ ...request, ...inWorkspace(workspaceId) }).finally(() => {
      sending.current = false;
    });

    sent.then((answer) => {
      if ("failure" in answer && answer.failure === CUSTOM_MCP_CALL_FAILURE.NOT_OPENED) {
        onUnopened();
        onClose();

        return;
      }

      if ("failure" in answer) return unanswered(answer);

      if (!answer.added) {
        const refused = addRefusal(answer.reason, request.auth);
        const error = inputProblem(refused.words);

        if (error !== undefined) setRefusal({ field: refused.field, words: refused.words, error });

        return;
      }

      onAdded({ servers: answer.servers });
      onClose();
    }, unanswered);
  };

  const formRefusal = refusal?.field === CUSTOM_MCP_FIELD.FORM ? refusal.words : undefined;
  const header = form.auth === CUSTOM_MCP_AUTH.HEADER;
  const oauth = form.auth === CUSTOM_MCP_AUTH.OAUTH;
  const clientRefused = refusal?.field === CUSTOM_MCP_FIELD.CLIENT_ID;
  const auth = CUSTOM_MCP_AUTH_OPTIONS.find((option) => option.value === form.auth);

  return (
    <Dialog
      open={open}
      title={CUSTOM_MCP_WORDS.ADD}
      replayUnmasked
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
            disabled: request === undefined,
            chord: SAVE_CHORD,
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
            <Picker
              label={CUSTOM_MCP_WORDS.AUTH}
              describedBy={field["aria-describedby"]}
              invalid={field["aria-invalid"]}
              width={CHIP_WIDTH.FILL}
              replayUnmasked
              disabled={busy}
              value={form.auth}
              valueLabel={auth?.label ?? form.auth}
              rows={CUSTOM_MCP_AUTH_OPTIONS.map((option) => ({
                id: option.value,
                label: option.label,
              }))}
              noMatch=""
              onPick={(id) => {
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
              error={fieldError(CUSTOM_MCP_FIELD.HEADER_VALUE, refusal, undefined)}
              value={form.headerValue}
              disabled={busy}
              onEnter={save}
              onChange={(headerValue) => change({ headerValue })}
            />
          </>
        ) : null}
        {oauth ? (
          <Disclosure open={advanced || clientRefused} onOpenChange={setAdvanced}>
            <DisclosureSummary>
              <ReplayUnmask>{CUSTOM_MCP_WORDS.ADVANCED}</ReplayUnmask>
            </DisclosureSummary>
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

function serverState(server: CustomMcpServer): string {
  switch (server.status) {
    case CUSTOM_MCP_STATUS.CONNECTED:
      return toolCount(server.tools);
    case CUSTOM_MCP_STATUS.SIGN_IN:
      return CUSTOM_MCP_WORDS.WAITING_SIGN_IN;
    case CUSTOM_MCP_STATUS.EXPIRED:
      return CUSTOM_MCP_WORDS.EXPIRED;
    case CUSTOM_MCP_STATUS.DRAFT:
      return CUSTOM_MCP_WORDS.DRAFTED;
  }
}

interface SignIn {
  readonly control: React.ReactNode;
  readonly error: ShownError | undefined;
}

function useSignIn(server: CustomMcpServer, workspaceId: string | undefined): SignIn {
  const signing = useMutation(actMutation(ACT_KIND.CUSTOM_MCP_SERVERS_SIGN_IN));
  const [error, setError] = useState<ShownError | undefined>(undefined);

  const failed = (words: string, cause: unknown) =>
    setError({
      words,
      failure: failureShown({ surface: FAILURE_SURFACE.CUSTOM_MCP_SERVER_SIGN_IN, cause }),
    });

  const signIn = () => {
    setError(undefined);
    signing.mutateAsync({ name: server.name, ...inWorkspace(workspaceId) }).then(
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

  return {
    control: (
      <Button
        variant={BUTTON_VARIANT.OUTLINE}
        busy={signing.isPending}
        busyLabel={CUSTOM_MCP_WORDS.SIGN_IN}
        onClick={signIn}
      >
        <ReplayUnmask>{CUSTOM_MCP_WORDS.SIGN_IN}</ReplayUnmask>
      </Button>
    ),
    error: replayMaskedError(error),
  };
}

function rowControl(
  server: CustomMcpServer,
  signIn: SignIn,
  onSetUp: () => void,
): Pick<SignIn, "control" | "error"> {
  switch (server.status) {
    case CUSTOM_MCP_STATUS.CONNECTED:
      return { control: undefined, error: undefined };
    case CUSTOM_MCP_STATUS.DRAFT:
      return {
        control: (
          <Button variant={BUTTON_VARIANT.OUTLINE} onClick={onSetUp}>
            <ReplayUnmask>{CUSTOM_MCP_WORDS.SET_UP}</ReplayUnmask>
          </Button>
        ),
        error: undefined,
      };
    case CUSTOM_MCP_STATUS.SIGN_IN:
    case CUSTOM_MCP_STATUS.EXPIRED:
      return signIn;
  }
}

function ServerRow({
  workspaceId,
  server,
  onSetUp,
  onRemoved,
}: {
  workspaceId: string | undefined;
  server: CustomMcpServer;
  onSetUp: (server: CustomMcpServer) => void;
  onRemoved: (servers: CustomMcpServersAnswer) => void;
}): React.JSX.Element {
  const removal = useMutation(actMutation(ACT_KIND.CUSTOM_MCP_SERVERS_REMOVE));
  const signIn = useSignIn(server, workspaceId);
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
    { subject: true, surfaceOpen: true },
    confirmAct,
    confirmFailure(FAILURE_SURFACE.CUSTOM_MCP_SERVER_REMOVE),
  );

  return (
    <>
      <MenuRow
        thing={server.name}
        actions={[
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
          label: <ReplayMask>{server.name}</ReplayMask>,
          description: (
            <>
              <ReplayMask>{server.url}</ReplayMask>
              <ReplayUnmask>{` · ${serverState(server)}`}</ReplayUnmask>
            </>
          ),
          control: control.control,
          error: control.error,
        }}
      />
      <ConfirmDialog
        open
        confirm={confirm}
        question={{
          ...removeQuestion(server.name),
          loss: CONFIRM_LOSS.IRREVERSIBLE,
          replayUnmasked: true,
          titleReplayMasked: true,
        }}
      />
    </>
  );
}

export function CustomMcpServersSection({
  workspaceId,
}: {
  workspaceId: string | undefined;
}): React.JSX.Element {
  const accountId = signedInAccountId(useAppStateSlice(selectAccount));
  const query = customMcpServersQuery(accountId, workspaceId);
  const read = useQuery(query);
  const client = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [drawn, setDrawn] = useState(false);
  const [drafted, setDrafted] = useState<CustomMcpServer | undefined>(undefined);

  const open = (draft: CustomMcpServer | undefined) => {
    setDrafted(draft);
    setAdding(true);
    setDrawn(true);
  };

  const toast = useToast();

  const stand = (servers: CustomMcpServersAnswer) => {
    void client
      .cancelQueries({ queryKey: query.queryKey })
      .then(() => client.setQueryData(query.queryKey, servers));
  };

  if (read.isPending && read.fetchStatus !== "idle") {
    return (
      <SettingsSectionsSkeleton
        label={loadingWords(CUSTOM_MCP_WORDS.READING)}
        sections={SECTION_SKELETON}
      />
    );
  }

  const answer = read.data;
  const servers = answer === undefined || "failure" in answer ? undefined : answer.servers;

  return (
    <SettingsSection
      {...settingsSectionHead(SECTION.CUSTOM_MCP_SERVERS)}
      empty={servers?.length === 0 ? CUSTOM_MCP_WORDS.NONE : undefined}
      action={
        <Button
          variant={BUTTON_VARIANT.OUTLINE}
          icon={<GLYPH.ADD />}
          onClick={() => open(undefined)}
        >
          <ReplayUnmask>{CUSTOM_MCP_WORDS.ADD}</ReplayUnmask>
        </Button>
      }
    >
      {servers === undefined ? (
        <ReadFailed
          line={CUSTOM_MCP_WORDS.READ_FAILED}
          surface={FAILURE_SURFACE.CUSTOM_MCP_SERVERS_READ}
          error={read.error ?? answer ?? { failure: CUSTOM_MCP_CALL_FAILURE.UNANSWERED }}
          onRetry={() => void read.refetch()}
        />
      ) : (
        servers.map((server) => (
          <ServerRow
            key={server.name}
            workspaceId={workspaceId}
            server={server}
            onSetUp={open}
            onRemoved={stand}
          />
        ))
      )}
      {drawn ? (
        <AddMcpServerDialog
          workspaceId={workspaceId}
          key={drafted?.name ?? ""}
          open={adding}
          drafted={drafted}
          onAdded={stand}
          onUnopened={() => {
            void read.refetch();
            toast({
              words: CUSTOM_MCP_WORDS.NOT_OPENED,
              tone: STATUS_TONE.DANGER,
              replayUnmasked: true,
              failure: {
                surface: FAILURE_SURFACE.CUSTOM_MCP_SERVER_ADD,
                cause: { failure: CUSTOM_MCP_CALL_FAILURE.NOT_OPENED },
              },
            });
          }}
          onClose={() => setAdding(false)}
          onExited={() => setDrawn(false)}
        />
      ) : null}
    </SettingsSection>
  );
}
