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
import { readingWords } from "@repo/features/words";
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
  SettingsLine,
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
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { askAct } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { ANSWER_ACCEPTED, useConfirmAct } from "../confirm-act.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { confirmFailure, failureShown, refusedShown } from "../failure-report.js";
import { QUERY_ROOT } from "../query-keys.js";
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

/**
 * custom-mcp-servers.tsx -- Settings › Integrations' Custom servers: the remote MCP servers the member added as integrations of their own, and the Add MCP server dialog.
 *
 * The section stands only while the Custom MCP servers experiment is on in
 * any of the member's workspaces, since the servers are the member's own,
 * whichever workspace Settings shows (`integrations-page.tsx` gates it). It
 * lists each server by its name, its address, and how many tools it last
 * listed, read from the service as the page shows and again whenever the
 * window is focused (`CUSTOM_MCP_SERVERS_READ`), each with Remove under its
 * ⋯, which asks first, since the credential it holds goes with it. An OAuth
 * server waiting on its first sign-in, or one whose sign-in expired, says so
 * in place of its tools and offers Sign in, which the host opens in the
 * browser (`CUSTOM_MCP_SERVERS_SIGN_IN`); coming back to the window reads
 * the list again. A server an agent drafted for the member, by its name
 * and address alone, says so and offers Set up, which opens the dialog on
 * them, and Save adds it in the draft's place. Its head's Add MCP server
 * opens the dialog empty.
 *
 * The dialog asks, top to bottom, for the server's name, its URL, and how it
 * signs in: OAuth, whose Advanced client identity folds open a client ID
 * and secret for a server that registers no client on its own; Header,
 * which asks for the header's name (Authorization unless changed) and its
 * value, masked as a password is; or None. The name and the URL are checked
 * by the wire's own rules as they are typed (`custom-mcp-form.ts`), and
 * Save, or ⌘↵ anywhere in the dialog, waits for every field to pass. Save
 * connects to the server once before anything is kept
 * (`CUSTOM_MCP_SERVERS_ADD`), saying Connecting… while it does; a server the
 * service would not keep says why beside the field it is about, and one it
 * kept closes the dialog and stands in the list, an OAuth one's sign-in
 * opened in the browser by the host, which never hands the window its
 * address. A credential travels once, in the add, and is never read back.
 *
 * Every word of the app's own shows in a screen recording; a server's name
 * and address, and a refusal that may quote them, stay masked.
 */

/** Save's chord, ⌘↵, which presses it from anywhere in the dialog. */
const SAVE_CHORD: ShortcutChord = { key: SHORTCUT_KEY.ENTER };

/** The section as it stands while its servers are read: one server's row, led by its mark and ending in its ⋯. */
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

/** An add the dialog was refused: the field it is said beside, its words, and its report. */
interface Refusal {
  readonly field: CustomMcpField;
  readonly words: string;
  readonly error: ShownError;
}

/** The member's servers as the service lists them, read as the section shows, never tried again on its own. */
function customMcpServersQuery(accountId: string | undefined) {
  return queryOptions({
    queryKey: [QUERY_ROOT.CUSTOM_MCP_SERVERS, accountId],
    queryFn: () => askAct(ACT_KIND.CUSTOM_MCP_SERVERS_READ),
    enabled: accountId !== undefined,
    retry: false,
    // Note that it reads again on regained focus, which is how the member comes back from an OAuth server's sign-in in the browser.
    refetchOnWindowFocus: true,
  });
}

/** A line the form says as a whole, above its foot, announced as it lands. */
function FormRefusal({ words }: { words: string }): React.JSX.Element {
  useAnnounceShown(ANNOUNCE.ALERT, words);

  return (
    <SettingsRowStateLine block state={SETTINGS_ROW_STATE.ATTENTION}>
      <ReplayMask>{words}</ReplayMask>
    </SettingsRowStateLine>
  );
}

/** What the dialog says beside a field: the service's refusal where it is about this field, else the field's own problem as typed. */
function fieldError(
  field: CustomMcpField,
  refusal: Refusal | undefined,
  problem: string | undefined,
): ShownError | undefined {
  if (refusal !== undefined && refusal.field === field) return replayMaskedError(refusal.error);

  return inputProblem(problem);
}

/** The Add MCP server dialog, empty as it opens; a server it keeps is handed to `onAdded` as the list then stands. */
function AddMcpServerDialog({
  open,
  drafted,
  onAdded,
  onUnopened,
  onClose,
  onExited,
}: {
  open: boolean;
  /** The server an agent drafted, whose name and address the form opens on, where Set up opened it; none opens it empty. */
  drafted: CustomMcpServer | undefined;
  onAdded: (servers: CustomMcpServersAnswer) => void;
  /** Hears that an OAuth server was kept but its sign-in could not be opened in the browser, as the dialog closes. */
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

  // Note that a change lets the last refusal go, since it may no longer hold.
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
    // Note that a press is let through only while no add is out, held in a ref since two presses in one frame both read the state the last draw left.
    if (request === undefined || busy || sending.current) return;
    sending.current = true;
    setRefusal(undefined);

    const sent = adding.mutateAsync(request).finally(() => {
      sending.current = false;
    });

    sent.then((answer) => {
      // Note that an OAuth server not opened in the browser was kept all the same, waiting on its sign-in, so the dialog goes and its row offers Sign in.
      if ("failure" in answer && answer.failure === CUSTOM_MCP_CALL_FAILURE.NOT_OPENED) {
        onUnopened();
        onClose();

        return;
      }

      if ("failure" in answer) return unanswered(answer);

      if (!answer.added) {
        const refused = addRefusal(answer.reason, request.auth);
        const error = refusedShown(refused.words, FAILURE_SURFACE.CUSTOM_MCP_SERVER_ADD);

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
      // Note that its own words show in a screen recording, but a server's name, its address, and a refusal stay masked.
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

/** What a server's line says after its address: its tool count, or the sign-in it waits on. */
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

/** A server's Sign in as its row stands it: the button, and why the last one could not begin. */
interface SignIn {
  readonly control: React.ReactNode;
  readonly error: ShownError | undefined;
}

/**
 * A server's Sign in, where it waits on one: the host opens its sign-in in
 * the browser, and why one could not begin is said under the row.
 */
function useSignIn(server: CustomMcpServer): SignIn {
  const signing = useMutation(actMutation(ACT_KIND.CUSTOM_MCP_SERVERS_SIGN_IN));
  const [error, setError] = useState<ShownError | undefined>(undefined);

  const failed = (words: string, cause: unknown) =>
    setError({
      words,
      failure: failureShown({ surface: FAILURE_SURFACE.CUSTOM_MCP_SERVER_SIGN_IN, cause }),
    });

  const signIn = () => {
    setError(undefined);
    signing.mutateAsync({ name: server.name }).then(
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

/** What a row offers before its ⋯: Set up for a server an agent drafted, Sign in for one waiting on its sign-in, and nothing for one connected. */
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

/** One server on the list: its mark, its name, its address and tool count or what it waits on with the press that answers it, and Remove under its ⋯, which asks first. */
function ServerRow({
  server,
  onSetUp,
  onRemoved,
}: {
  server: CustomMcpServer;
  /** Opens the Add MCP server dialog on the server an agent drafted. */
  onSetUp: (server: CustomMcpServer) => void;
  onRemoved: (servers: CustomMcpServersAnswer) => void;
}): React.JSX.Element {
  const removal = useMutation(actMutation(ACT_KIND.CUSTOM_MCP_SERVERS_REMOVE));
  const signIn = useSignIn(server);
  const control = rowControl(server, signIn, () => onSetUp(server));

  const refused: ActionResult = {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: removeRefused(server.name),
  };

  const confirmAct = useConfirmAct(removal, {
    send: () =>
      removal.mutateAsync({ name: server.name }).then((answer) => {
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
        actions={[{ label: CUSTOM_MCP_WORDS.REMOVE, danger: true, onSelect: confirm.ask }]}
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

/** Settings › Integrations' Custom servers, for the member signed in: their servers, and Add MCP server at its head. */
export function CustomMcpServersSection(): React.JSX.Element {
  const accountId = signedInAccountId(useAppStateSlice(selectAccount));
  const query = customMcpServersQuery(accountId);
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

  // Note that a write answers the servers as they then stand, which is laid over the read rather than read again.
  // Note that a read still out is called off first, so one asked before the write never lands over its answer.
  const stand = (servers: CustomMcpServersAnswer) => {
    void client
      .cancelQueries({ queryKey: query.queryKey })
      .then(() => client.setQueryData(query.queryKey, servers));
  };

  if (read.isPending && read.fetchStatus !== "idle") {
    return (
      <SettingsSectionsSkeleton
        label={readingWords(CUSTOM_MCP_WORDS.READING)}
        sections={SECTION_SKELETON}
      />
    );
  }

  const answer = read.data;
  const servers = answer === undefined || "failure" in answer ? undefined : answer.servers;

  return (
    <SettingsSection
      {...settingsSectionHead(SECTION.CUSTOM_MCP_SERVERS)}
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
      ) : servers.length === 0 ? (
        <SettingsLine>{CUSTOM_MCP_WORDS.NONE}</SettingsLine>
      ) : (
        servers.map((server) => (
          <ServerRow key={server.name} server={server} onSetUp={open} onRemoved={stand} />
        ))
      )}
      {drawn ? (
        <AddMcpServerDialog
          // Note that each opening is a dialog of its own, so a draft set up fills the form it opens on.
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
