import { CLOUD_SCRIPT_WORDS, scriptLastRunWords } from "@repo/features/cloud-environment-words";
import {
  CLOUD_SETUP_ASK,
  CLOUD_SETUP_ASK_WORDS,
  cloudSetupAskOf,
} from "@repo/features/cloud-setup-brief";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { knownTaskSectionIcon, type TaskSectionIcon } from "@repo/features/task-section-wire";
import { momentText } from "@repo/features/time-format";
import { readingWords } from "@repo/features/words";
import { managesWorkspace } from "@repo/features/workspace-role";
import {
  type CloudSetupScriptRun,
  type RepositoryRunActions,
  RUN_ACTION_AVAILABILITY,
  type RunAction,
  type RunActionAvailability,
  runActionAvailability,
  WORKSPACE_SANDBOX_SETUP_BOUNDS,
  type WorkspaceSandboxSetupAnswer,
} from "@repo/features/workspace-sandbox-setup-wire";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { EXPERIMENT } from "@repo/settings";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  AVATAR_SIZE,
  Badge,
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  CONFIRM_LOSS,
  CodeEditor,
  CodePreview,
  ConfirmDialog,
  EditActions,
  GAP,
  GlyphSlot,
  INLINE_REF_LOOK,
  Inline,
  InlineRef,
  OneLine,
  PlayIcon,
  PlusIcon,
  POPOVER_ALIGN,
  RenamableName,
  RepositoryPicture,
  SETTINGS_ORDER_HANDLE,
  SETTINGS_ROW_CONTROLS,
  SETTINGS_SECTION_FRAME,
  SETTINGS_SKELETON_CONTROL,
  SettingsLine,
  SettingsOrderedRows,
  SettingsRowControlHold,
  SettingsRowMark,
  type SettingsRowSkeletonLayout,
  SettingsRowsSkeleton,
  SettingsSection,
  Stack,
  TEXT_ELEMENT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  TIME_LOOK,
  Time,
  TrashIcon,
  useConfirmDialog,
} from "@repo/ui";
import { GLYPH, StarIcon, StarOffIcon } from "@repo/ui/icons";
import type { ShownError } from "@repo/ui/reported-failure";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { useInlineRename } from "@repo/ui/use-inline-rename";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import {
  type QueryClient,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useRef, useState } from "react";
import { actFailureWords, askAct, sendAct } from "../act.js";
import { useTypedCodeColoring } from "../code-coloring.js";
import { useConfirmAct } from "../confirm-act.js";
import { SectionIconWell, sectionGlyph } from "../desktop/section-icon-picker.js";
import { useRowDrag } from "../desktop/use-row-drag.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { confirmFailure, refusalShown } from "../failure-report.js";
import { sandboxSetupHeldQuery, sandboxSetupRetryMutation, useHeld } from "../live-reads.js";
import { QUERY_ROOT } from "../query-keys.js";
import { renameWrite } from "../rename-write.js";
import { useRepositoryPictures } from "../repository-pictures.js";
import type { SettingsSearchInput } from "../settings-search.js";
import { useRepositoryMenu } from "../tasks/repository-chip.js";
import { useRepositoriesIn } from "../tasks/task-repository-menus.js";
import { useOpenPlace } from "../tasks/use-open-link.js";
import { useWorkspaceExperiment } from "../workspace-experiments.js";
import { ReadFailed, replayMaskedError } from "./marks.js";
import { MenuRow } from "./menu-row.js";
import { SECTION, settingsSectionDrawn, settingsSectionHead } from "./settings-sections.js";
import { type SetupAgentStart, useSetupAgentStart } from "./setup-agent-start.js";

/**
 * cloud-setup-sections.tsx -- Settings › Cloud environment's scripts: how the workspace's cloud agent sandboxes are set up, its install script and each repository's setup script, saved by its owners and admins.
 *
 * Kept together in Settings. The install script
 * runs once per build of each of the workspace's repositories' base
 * snapshots, with `sudo`, so what it installs is in every new sandbox; a
 * repository's setup script runs once in each new agent sandbox of it, after
 * its checkout, with the workspace's environment variables. Every member reads them all, each script drawn under its row in
 * Bash's colors with its lines numbered, at least a few lines tall; an owner
 * or admin edits each in place, as a file is edited, its border taking the
 * accent and Discard and Save standing at its row's end once it differs from
 * what is saved, ⌘S or ⌘↩ and Escape in it pressing them, in a line
 * that already stands as tall as they are, so neither their arrival nor the
 * first character typed moves the page; types the install script into its
 * empty row where none is saved
 * yet, adds a setup script from a repository picked in the menu a
 * task's repository is picked in, and removes one from its ⋯, a removal
 * asking first; a saved script emptied removes it too, its Save standing as
 * a red Delete script that asks the same question. Each save answers the setup as it then stands, which the
 * sections draw at once. Under a saved script's name stands how it last ran in
 * a cloud sandbox, so an owner sees whether it works without starting an
 * agent: when, in which agent's sandbox, whose name opens the agent so its
 * Terminal shows the log, and how it exited, a failure in the danger ink;
 * a script saved since that run says it has not run since. A repository's
 * run actions are edited in place the same way, each with its label and
 * icon leading its row, dragged by its grip or moved from its ⋯ to another
 * place, and one made the Run button's default from its ⋯.
 */

/** A script's row while the setup is read. */
const SCRIPT_ROW_SKELETON: SettingsRowSkeletonLayout = {
  described: false,
  controls: [],
  end: [SETTINGS_SKELETON_CONTROL.MORE],
};

/** What a script's editor offers while it is empty, by which script it is. */
const PLACEHOLDER = {
  INSTALL: "sudo apt-get install -y postgresql-client",
  SETUP: "pnpm install\ndocker compose pull",
} as const;

/** How many lines a script's editor stands while it holds fewer, so its placeholder and the first lines typed have room, and an empty one does not shrink as it is typed in. */
const MIN_SCRIPT_LINES = 3;

/** The language main colors a script in. */
const SCRIPT_LANGUAGE = "bash";

const ACCEPTED: ActionResult = { status: ACTION_RESULT_STATUS.ACCEPTED };

function rejected(cause: unknown): ActionResult {
  return { status: ACTION_RESULT_STATUS.REJECTED, reason: actFailureWords(cause) };
}

/** Whether two names are one repository, as GitHub's names ignore case. */
function sameRepository(one: string, other: string): boolean {
  return one.toLowerCase() === other.toLowerCase();
}

/** Whether a script holds nothing to run: empty, or only whitespace, which the service takes as removing it. */
function blank(script: string): boolean {
  return script.trim() === "";
}

/** Whether a script may be saved as typed: words, within the bound. */
function savable(script: string): boolean {
  return !blank(script) && script.length <= WORKSPACE_SANDBOX_SETUP_BOUNDS.MAX_SCRIPT_CHARS;
}

/** Why a row's last save was refused, as the line under it says it; nothing while none was. */
function saveRefusal(error: Error | null): ShownError | undefined {
  if (error === null) return undefined;

  return replayMaskedError(
    refusalShown(
      { words: actFailureWords(error), cause: error },
      FAILURE_SURFACE.WORKSPACE_SANDBOX_SETUP_SAVE,
    ),
  );
}

/** Which script a save names: the workspace's install script, or a repository's setup script. */
interface ScriptTarget {
  readonly repository?: string;
}

/** The workspace's sandbox setup, read as the page opens and on Try again. */
function setupQuery(workspaceId: string) {
  return queryOptions({
    queryKey: [QUERY_ROOT.WORKSPACE_SANDBOX_SETUP, workspaceId],
    queryFn: () => askAct(ACT_KIND.WORKSPACE_SANDBOX_SETUP_READ, { workspaceId }),
    retry: false,
  });
}

/** What a save wrote: a script, or one repository's run actions. */
type SetupWrite = { readonly runActionsOf?: undefined } | { readonly runActionsOf: string };

/**
 * Every repository's run actions as the page holds them with an answer laid
 * over them: each repository's list taken from whichever of the two was saved
 * later, by its `updatedAt`, so a late answer never draws back an older list,
 * and the repository a save of run actions wrote gone where its answer holds
 * none.
 */
function newerRunActions(
  held: RunActionLists,
  answered: RunActionLists,
  saved: string | undefined,
): RepositoryRunActions[] {
  const byName = new Map(held.map((list) => [list.repository.toLowerCase(), list]));

  for (const list of answered) {
    const name = list.repository.toLowerCase();
    const standing = byName.get(name);

    if (standing === undefined || list.updatedAt >= standing.updatedAt) {
      byName.set(name, list);
    }
  }

  if (saved !== undefined && !answered.some((list) => sameRepository(list.repository, saved))) {
    byName.delete(saved.toLowerCase());
  }

  // Note that the lists stand in the order of their names, as the service answers them.
  return [...byName.entries()]
    .sort(([one], [other]) => (one < other ? -1 : one > other ? 1 : 0))
    .map(([, list]) => list);
}

/**
 * A save's answer drawn over the page, a read still under way canceled first
 * so its older setup cannot land over it. Note that its run actions are laid
 * over the page's rather than replacing them (`newerRunActions`), because an
 * answer from a save sent earlier can land after one sent later, and the next
 * save of run actions writes a repository's whole list as the page holds it,
 * so an older list drawn back would be saved back.
 */
async function drawAnswer(
  queries: QueryClient,
  workspaceId: string,
  answer: WorkspaceSandboxSetupAnswer,
  write: SetupWrite,
): Promise<void> {
  const { queryKey } = setupQuery(workspaceId);
  await queries.cancelQueries({ queryKey, exact: true });
  queries.setQueryData(queryKey, (held) => {
    if (held === undefined) return answer;

    const runActions = newerRunActions(
      held.runActions ?? [],
      answer.runActions ?? [],
      write.runActionsOf,
    );

    // A script's save takes the scripts from its answer; a save of run actions leaves them as the page holds them.
    return write.runActionsOf === undefined ? { ...answer, runActions } : { ...held, runActions };
  });
}

/** A save of the script named, an empty one removing it, its answer drawn over the page at once. */
function useSaveScript(workspaceId: string) {
  const queries = useQueryClient();

  return useMutation({
    mutationFn: ({ target, script }: { target: ScriptTarget; script: string }) =>
      target.repository === undefined
        ? sendAct(ACT_KIND.WORKSPACE_INSTALL_SCRIPT_PUT, { workspaceId, script })
        : sendAct(ACT_KIND.WORKSPACE_REPOSITORY_SETUP_PUT, {
            workspaceId,
            repository: target.repository,
            script,
          }),
    onSuccess: (answer) => drawAnswer(queries, workspaceId, answer, {}),
  });
}

/** A script under its row, colored as Bash while it is typed, masked in a screen recording; read-only to a member. */
function ScriptEditor({
  label,
  value,
  onChange,
  placeholder,
  editable,
  busy,
  autoFocus,
  changed,
  onSave,
  onLeave,
}: {
  label: string;
  value: string;
  onChange: (script: string) => void;
  /** What it offers while empty, by which script it is (`PLACEHOLDER`); none where a script is saved, so an emptied one does not read as still standing. */
  placeholder: string | undefined;
  /** Whether the reader may change it: an owner or admin. */
  editable: boolean;
  /** Whether a save of it is out, which holds it still. */
  busy: boolean;
  /** Whether the caret lands in it as it is drawn, as in a setup script just added. */
  autoFocus?: boolean;
  /** Whether it holds an edit not yet saved, which its border says. */
  changed: boolean;
  /** What ⌘S or ⌘↩ in it does: the row's Save, where it may save now. */
  onSave: (() => void) | undefined;
  /** What Escape in it does: the row's Discard or Cancel, while either stands. */
  onLeave: (() => void) | undefined;
}): React.JSX.Element {
  const lines = useTypedCodeColoring(SCRIPT_LANGUAGE, value);

  return (
    <ReplayMask>
      <CodeEditor
        label={label}
        value={value}
        onChange={onChange}
        lines={lines}
        placeholder={placeholder}
        rows={MIN_SCRIPT_LINES}
        lineNumbers
        changed={changed}
        onSave={onSave}
        onEscape={onLeave}
        readOnly={!editable || busy}
        autoFocus={autoFocus}
      />
    </ReplayMask>
  );
}

/** A script as saved: when it was saved, and how it last ran where it has. */
type SavedScript = NonNullable<WorkspaceSandboxSetupAnswer["install"]>;

/**
 * How a saved script last ran, as the line under its name says it: when, in
 * which agent's sandbox, whose name opens that agent, and how it exited, in
 * the danger ink where it failed. It holds to one line, fading where it is
 * cut and saying itself whole in its hint, as the name above it does, so the
 * narrower words an edit's Discard and Save leave never rewrap it and move
 * the editor. Note that a run from before the script's last save is not said
 * as the script's, because what ran is no longer what is saved.
 */
function LastRun({
  run,
  savedAt,
}: {
  run: CloudSetupScriptRun;
  savedAt: number;
}): React.JSX.Element {
  const openPlace = useOpenPlace();

  if (run.ranAt < savedAt) return <OneLine>{CLOUD_SCRIPT_WORDS.NOT_RUN_SINCE}</OneLine>;
  const { agent } = run;

  return (
    <OneLine words={scriptLastRunWords(run, savedAt, momentText(run.ranAt))}>
      <Text
        as={TEXT_ELEMENT.SPAN}
        variant={TEXT_VARIANT.INHERIT}
        tone={run.exitCode === 0 ? TEXT_TONE.MUTED : TEXT_TONE.DANGER}
      >
        Last ran <Time at={run.ranAt} look={TIME_LOOK.AGO} hint={false} />
        {" in "}
        <ReplayMask>
          <InlineRef
            look={INLINE_REF_LOOK.LINK}
            label={agent.name}
            hint={false}
            onPress={
              openPlace === undefined
                ? undefined
                : () =>
                    openPlace({
                      kind: LINK_DESTINATION.AGENT,
                      taskId: agent.taskId,
                      agentId: agent.id,
                    })
            }
          />
        </ReplayMask>
        {`, exited ${run.exitCode}`}
      </Text>
    </OneLine>
  );
}

/**
 * One script's row: its name and the script under it, which an owner or
 * admin edits in place, Discard and Save standing at the row's end once it
 * differs from what is saved, and a ⋯ with Delete once one is saved. A
 * saved script emptied is deleted rather than saved: Save stands as a red
 * Delete script, which ⌘S presses too, asking the ⋯'s question, and the
 * editor offers no placeholder, which would read as the script still
 * standing. The
 * install script's row stands with an empty script where none is saved, so
 * the first is typed in place as any edit is; a setup script just added
 * stands the same way, the caret in it and Cancel at its end until it is
 * saved, when it goes on as the repository's saved row. Note that the edit
 * is held apart from what is saved, so a save from elsewhere is drawn while
 * nothing is being typed, and that it is let go once what is saved agrees
 * with it rather than when its save answers, as the Optimistic Updates
 * guide's "via the UI" draws a mutation's variables until the read catches
 * up (`row-write.ts`): the read's observers hear the answer a tick after the
 * save's own callback runs, so letting go then would draw the old script for
 * a frame between.
 */
function ScriptRow({
  workspaceId,
  name,
  target,
  script,
  manages,
  pictures,
  added,
  saved,
  agent,
}: {
  workspaceId: string;
  name: string;
  target: ScriptTarget;
  /** The script as saved; empty for an install script or a setup script not yet saved. */
  script: string;
  /** The script as saved, with how it last ran; none while it is not yet saved. */
  saved: SavedScript | undefined;
  manages: boolean;
  /** Whether a repository is drawn with its owner's picture (`RepositoryPicture`). */
  pictures: boolean;
  /** A setup script just added and not yet saved: what Cancel does to let it go. */
  added?: { readonly onCancel: () => void } | undefined;
  /** A setup agent's start, which a saved setup script's ⋯ offers on its repository; none for the install script. */
  agent?: SetupAgentStart | undefined;
}): React.JSX.Element {
  const [edited, setEdited] = useState<string | undefined>(undefined);
  const saving = useSaveScript(workspaceId);
  // Note that under Instant surfaces the host draws a save the moment it is asked, so the row stands busy on none; a refusal takes it back, and the edit, kept until the save settles, stands again with why under the row.
  const instant = useWorkspaceExperiment(workspaceId, EXPERIMENT.INSTANT_SURFACES);
  const busy = saving.isPending && !instant;
  const { repository } = target;

  // An edit the saved script now agrees with, its own save's or another's, is let go.
  if (edited !== undefined && edited === script && !saving.isPending) setEdited(undefined);
  const shown = edited ?? script;
  const changed = edited !== undefined && edited !== script;

  // Note that under Instant surfaces the question goes as Delete is pressed, the host drawing the script gone; a refusal brings it back and is said under the row, as a save's is.
  const removeAct = useConfirmAct(
    saving,
    {
      send: () => {
        // Note that an edit of only whitespace is emptied, so the empty script the delete leaves agrees with it and lets it go; an edit with words in it is kept, whatever the delete answers.
        setEdited((now) => (now !== undefined && blank(now) ? "" : now));

        return saving.mutateAsync({ target, script: "" });
      },
      answered: () => ACCEPTED,
      failed: rejected,
    },
    { on: instant, answered: () => ACCEPTED, said: saidUnderTheRow },
  );

  const removal = useConfirmDialog(
    { subject: true, surfaceOpen: true },
    removeAct,
    confirmFailure(FAILURE_SURFACE.WORKSPACE_SANDBOX_SETUP_SAVE),
  );

  const discard = () => {
    saving.reset();
    setEdited(undefined);
  };

  // A saved script emptied is deleted, asking first, rather than saved.
  const emptied = script !== "" && changed && blank(shown);
  const save = emptied ? removal.ask : () => saving.mutate({ target, script: shown });
  const editing = changed || added !== undefined;
  const leave = added === undefined ? discard : added.onCancel;
  // Note that ⌘S and ⌘↩ answer only what the row's Save would: an edit that may be saved or deletes, with no save already out.
  const saveKey = editing && (savable(shown) || emptied) && !busy ? save : undefined;

  // Note that a run older than the save ran another script, so it asks for no fix.
  const lastRun =
    saved?.lastRun !== undefined && saved.lastRun.ranAt >= saved.updatedAt
      ? saved.lastRun
      : undefined;

  const ask = cloudSetupAskOf(lastRun);

  const agentAction =
    agent === undefined || repository === undefined
      ? []
      : [
          {
            label: CLOUD_SETUP_ASK_WORDS[ask],
            icon: <EntityGlyph kind={ENTITY_KIND.AGENT} />,
            disabled: agent.starting,
            onSelect: () => agent.start({ repository, ask, exitCode: lastRun?.exitCode }),
          },
        ];

  const actions =
    manages && script !== ""
      ? [
          ...agentAction,
          { label: "Delete", icon: <TrashIcon />, danger: true, onSelect: removal.ask },
        ]
      : [];

  return (
    <>
      <MenuRow
        thing={name}
        actions={actions}
        row={{
          // Note that the owner's picture rides the label rather than leading the row, so every script's editor stands at the same inset.
          label:
            repository === undefined ? (
              name
            ) : (
              <Inline gap={GAP.ICON} wrap={false}>
                <GlyphSlot line>
                  <RepositoryPicture
                    repository={repository}
                    pictures={pictures}
                    size={AVATAR_SIZE.GLYPH}
                  />
                </GlyphSlot>
                {/* Note that the name keeps to one line, fading where it is cut, so the Discard and Save an edit brings never wrap it and move the editor. */}
                <ReplayMask>
                  <OneLine>{name}</OneLine>
                </ReplayMask>
              </Inline>
            ),
          description:
            saved?.lastRun === undefined ? undefined : (
              <LastRun run={saved.lastRun} savedAt={saved.updatedAt} />
            ),
          error: saveRefusal(saving.error),
          // Note that Discard and Save stay beside the name at any width, the name giving way, since dropping under it would move the editor at a phone's width.
          controls: SETTINGS_ROW_CONTROLS.BESIDE,
          control: editing ? (
            <EditActions
              leave={added === undefined ? "Discard" : "Cancel"}
              saving={busy}
              canSave={savable(shown)}
              onLeave={leave}
              onSave={save}
              deletes={emptied ? "Delete script" : undefined}
            />
          ) : manages ? (
            // Note that a row an owner may edit already stands as tall as the Discard and Save its edit brings, so their arrival moves nothing.
            <SettingsRowControlHold />
          ) : undefined,
          below: (
            <ScriptEditor
              label={name}
              value={shown}
              onChange={setEdited}
              placeholder={
                script !== ""
                  ? undefined
                  : target.repository === undefined
                    ? PLACEHOLDER.INSTALL
                    : PLACEHOLDER.SETUP
              }
              editable={manages}
              busy={busy}
              autoFocus={added !== undefined}
              changed={changed}
              onSave={saveKey}
              onLeave={editing && !busy ? leave : undefined}
            />
          ),
        }}
      />
      {manages ? (
        <ConfirmDialog
          open
          confirm={removal}
          question={{
            title:
              target.repository === undefined
                ? `Delete ${name}?`
                : `Delete ${name}'s setup script?`,
            verb: "Delete script",
            running: "Deleting",
            loss: CONFIRM_LOSS.IRREVERSIBLE,
            replayUnmasked: true,
            titleReplayMasked: repository !== undefined,
          }}
        />
      ) : null}
    </>
  );
}

/**
 * A repository section's Add, which drops the repository menu a task's
 * repository is picked in (`useRepositoryMenu`): the repositories the
 * workspace's GitHub reaches, less those `taken`. A pick adds to that
 * repository, and the press stands for the next one.
 */
function AddRepositoryButton({
  workspaceId,
  label,
  icon = <PlusIcon />,
  taken,
  disabled = false,
  onPick,
}: {
  workspaceId: string;
  /** The press's words: Add script, Add repository, Set up with agent. */
  label: string;
  /** The glyph the press leads with: Add's plus where none is given. */
  icon?: React.JSX.Element;
  /** The repositories the menu leaves out: those already listed, saved or being added. */
  taken: readonly string[];
  /** Whether the press stands disabled, as while what a pick starts is under way. */
  disabled?: boolean;
  onPick: (repository: string) => void;
}): React.JSX.Element {
  const chooser = useRepositoriesIn()(workspaceId);

  const menu = useRepositoryMenu({
    value: null,
    chooser,
    onChoose: onPick,
    omit: taken,
    align: POPOVER_ALIGN.END,
  });

  // Note that the menu's press only opens or shuts it, starting no act, so it is named for that.
  const toggleMenu = menu.press;

  return (
    <div className="relative inline-flex min-w-0" ref={menu.room}>
      <Button
        variant={BUTTON_VARIANT.OUTLINE}
        icon={icon}
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={menu.open}
        aria-controls={menu.open ? menu.menuId : undefined}
        onClick={(event) => toggleMenu(event.currentTarget)}
      >
        {label}
      </Button>
      {menu.menu}
    </div>
  );
}

/**
 * The section of the repositories' setup scripts: a row for each saved,
 * and for each repository an owner or admin added and has not yet saved,
 * under its Add script.
 */
function RepositoryScriptsSection({
  workspaceId,
  saved,
  read,
  manages,
  pictures,
}: {
  workspaceId: string;
  /** The repositories' saved setup scripts, in the order of their names. */
  saved: WorkspaceSandboxSetupAnswer["setups"];
  /** What stands in the rows' place while the setup is read, or why it could not be; nothing once it is. */
  read: React.JSX.Element | undefined;
  manages: boolean;
  pictures: boolean;
}): React.JSX.Element {
  const [added, setAdded] = useState<readonly string[]>([]);
  const agent = useSetupAgentStart(workspaceId);

  // A repository added and since saved is the saved list's now, so it is let go of here.
  const unsaved = added.filter(
    (repository) => !saved.some((each) => sameRepository(each.repository, repository)),
  );

  if (unsaved.length !== added.length) setAdded(unsaved);

  // Note that the saved and the added stand in one list keyed by repository, so a row just saved goes on as the same row, its caret where it was.
  const rows = [
    ...saved,
    ...(manages ? unsaved.map((repository) => ({ repository, script: "", added: true })) : []),
  ];

  const taken = rows.map((each) => each.repository);

  const add = (repository: string) =>
    setAdded((now) =>
      now.some((each) => sameRepository(each, repository)) ? now : [...now, repository],
    );

  const letGo = (repository: string) =>
    setAdded((now) => now.filter((each) => !sameRepository(each, repository)));

  return (
    <SettingsSection
      {...settingsSectionHead(SECTION.ENVIRONMENT_SETUP)}
      caption={CLOUD_SCRIPT_WORDS.SETUP_CAPTION}
      action={
        manages ? (
          <Inline gap={GAP.CONTROL} wrap={false}>
            {/* Note that every repository is offered, a scripted one too, since the agent reads what is saved and asks before it replaces it. */}
            <AddRepositoryButton
              workspaceId={workspaceId}
              label={CLOUD_SETUP_ASK_WORDS[CLOUD_SETUP_ASK.SET_UP]}
              icon={<EntityGlyph kind={ENTITY_KIND.AGENT} />}
              taken={[]}
              disabled={agent.starting}
              onPick={(repository) => agent.start({ repository, ask: CLOUD_SETUP_ASK.SET_UP })}
            />
            <AddRepositoryButton
              workspaceId={workspaceId}
              label="Add script"
              taken={taken}
              onPick={add}
            />
          </Inline>
        ) : undefined
      }
    >
      {read ?? (
        <>
          {rows.length === 0 ? <SettingsLine>{CLOUD_SCRIPT_WORDS.SETUP_NONE}</SettingsLine> : null}
          {rows.map((each) => (
            <ScriptRow
              key={each.repository.toLowerCase()}
              workspaceId={workspaceId}
              name={each.repository}
              target={{ repository: each.repository }}
              script={each.script}
              manages={manages}
              pictures={pictures}
              added={"added" in each ? { onCancel: () => letGo(each.repository) } : undefined}
              saved={"added" in each ? undefined : each}
              agent={agent}
            />
          ))}
        </>
      )}
    </SettingsSection>
  );
}

/** Where a run action may run, as its row's ⋯ offers it and its badge says it; both, the unsaid, wears no badge. */
const AVAILABILITY_WORDS = {
  [RUN_ACTION_AVAILABILITY.BOTH]: { item: "Cloud and local agents", badge: undefined },
  [RUN_ACTION_AVAILABILITY.CLOUD]: { item: "Cloud agents only", badge: "Cloud only" },
  [RUN_ACTION_AVAILABILITY.LOCAL]: { item: "Local agents only", badge: "Local only" },
} as const satisfies Record<
  RunActionAvailability,
  { readonly item: string; readonly badge: string | undefined }
>;

/** The glyph each of the menu's three places wears: the cloud, a member's Mac, or both, as where an agent runs is drawn. */
const AVAILABILITY_GLYPH = {
  [RUN_ACTION_AVAILABILITY.BOTH]: GLYPH.CLOUD_AND_LOCAL,
  [RUN_ACTION_AVAILABILITY.CLOUD]: GLYPH.CLOUD,
  [RUN_ACTION_AVAILABILITY.LOCAL]: GLYPH.DESKTOP,
} as const satisfies Record<RunActionAvailability, React.ComponentType>;

/** A run action as its row edits it: its label, its command, and its icon. */
interface RunActionDraft {
  readonly label: string;
  readonly command: string;
  readonly icon: TaskSectionIcon | undefined;
}

/** What the run actions' list is called to a reader, which names no repository so a screen recording carries none. */
const RUN_ACTIONS_LIST = "Run actions";

/** Every repository's run actions as the setup answers them. */
type RunActionLists = readonly RepositoryRunActions[];

/** A run action as a save writes it: one already in the list with its id, or a new one with none. */
interface RunActionWritten {
  readonly id: string | undefined;
  readonly label: string;
  readonly command: string;
  readonly icon: TaskSectionIcon | undefined;
  readonly isDefault: boolean;
  readonly availableIn: RunActionAvailability;
}

/** Says nothing of a refusal drawn at once, which the row that saved says under itself as every save's (`saveRefusal`). */
function saidUnderTheRow(): void {}

/** An action as saved, written back as it stands. */
function writtenOf(action: RunAction): RunActionWritten {
  return {
    id: action.id,
    label: action.label,
    command: action.command,
    icon: action.icon === undefined ? undefined : knownTaskSectionIcon(action.icon),
    isDefault: action.isDefault === true,
    availableIn: runActionAvailability(action),
  };
}

/** Whether an action may be saved as typed: a label and a command, each within its bound. */
function runActionSavable(draft: RunActionDraft): boolean {
  const name = draft.label.trim();

  return (
    name !== "" &&
    name.length <= WORKSPACE_SANDBOX_SETUP_BOUNDS.MAX_RUN_ACTION_LABEL_CHARS &&
    draft.command.trim() !== "" &&
    draft.command.length <= WORKSPACE_SANDBOX_SETUP_BOUNDS.MAX_RUN_ACTION_COMMAND_CHARS
  );
}

/**
 * A save of a repository's whole list of run actions, an empty one removing
 * it, its answer drawn over the page at once. Note that the section holds
 * one for every row, and each control stands still while it is out, because
 * a save writes the whole list as its control last read it, so a second
 * press under the first would write over the first's change.
 */
function useSaveRunActions(workspaceId: string) {
  const queries = useQueryClient();
  // Note that under Instant surfaces the host draws each save the moment it is asked, so the rows go on taking changes while one is out (`runActionsHeld`).
  const atOnce = useWorkspaceExperiment(workspaceId, EXPERIMENT.INSTANT_SURFACES);
  // Note that the lists out are held here rather than read off the mutation, whose state a rename's or a discard's reset lets go while its saves are still out.
  const [out, setOut] = useState<readonly OutRunActions[]>([]);

  const mutation = useMutation({
    mutationFn: ({
      repository,
      actions,
    }: {
      repository: string;
      actions: readonly RunActionWritten[];
      /** The action a rename's save renamed and the name it asked for, which the row's rename reads back (`renameWrite`); none for any other save. */
      renamed?: { readonly id: string; readonly name: string } | undefined;
    }) =>
      sendAct(ACT_KIND.WORKSPACE_RUN_ACTIONS_PUT, {
        workspaceId,
        repository,
        // An action new to the list names no id, and the service names it; an icon, the default, and an availability short of both are named only where they stand.
        actions: actions.map(({ id, label, command, icon, isDefault, availableIn }) => ({
          ...(id === undefined ? undefined : { id }),
          label,
          command,
          ...(icon === undefined ? undefined : { icon }),
          ...(isDefault ? { isDefault: true } : undefined),
          ...(availableIn === RUN_ACTION_AVAILABILITY.BOTH ? undefined : { availableIn }),
        })),
      }),
    onMutate: ({ repository, actions }) =>
      setOut((before) => [
        ...before.filter((each) => !sameRepository(each.repository, repository)),
        {
          repository,
          actions,
          saves:
            (before.find((each) => sameRepository(each.repository, repository))?.saves ?? 0) + 1,
        },
      ]),
    onSuccess: (answer, { repository }) =>
      drawAnswer(queries, workspaceId, answer, { runActionsOf: repository }),
    onSettled: (_answer, _error, { repository }) =>
      setOut((before) =>
        before.flatMap((each) =>
          !sameRepository(each.repository, repository)
            ? [each]
            : each.saves > 1
              ? [{ ...each, saves: each.saves - 1 }]
              : [],
        ),
      ),
  });

  return { ...mutation, atOnce, out };
}

/** A repository's newest list asked for while any of its saves is out, and how many are. */
interface OutRunActions {
  readonly repository: string;
  readonly actions: readonly RunActionWritten[];
  readonly saves: number;
}

/** The section's one save of a repository's run actions, whether the host draws each at once, and the lists out. */
type RunActionSave = ReturnType<typeof useSaveRunActions>;

/**
 * The list of `repository`'s run actions the section's save still out asks
 * for, while it is out; none while no save of that repository's is.
 */
function pendingRunActions(
  saving: RunActionSave,
  repository: string,
): readonly RunActionWritten[] | undefined {
  const { isPending, variables } = saving;

  if (saving.atOnce) {
    return saving.out.find((each) => sameRepository(each.repository, repository))?.actions;
  }

  return isPending && variables !== undefined && sameRepository(variables.repository, repository)
    ? variables.actions
    : undefined;
}

/**
 * Whether `repository`'s rows wait out the save that is out. Every one does
 * where saves are not drawn at once. Where they are, each save builds on
 * the newest list its repository's saves out ask for, so only one adding an
 * action the service has not named yet holds them, since a later list
 * could only name it again as new.
 */
function runActionsHeld(saving: RunActionSave, repository: string): boolean {
  if (!saving.atOnce) return saving.isPending;
  const pending = pendingRunActions(saving, repository);

  return pending !== undefined && pending.some((each) => each.id === undefined);
}

/** `actions` as the save out leaves them, each as it asks for it, which the next save builds on. */
function standingRunActions(
  saving: RunActionSave,
  repository: string,
  actions: readonly RunAction[],
): RunActionWritten[] {
  return actions.map((action) => drawnRunAction(saving, repository, action));
}

/**
 * A saved action as its row draws it: as the save still out asks for it,
 * where one is out and names it, so a pick stands from the press rather
 * than the stored value until the answer lands; else as it is saved.
 */
function drawnRunAction(
  saving: RunActionSave,
  repository: string,
  action: RunAction,
): RunActionWritten {
  const pending = pendingRunActions(saving, repository)?.find((each) => each.id === action.id);

  return pending ?? writtenOf(action);
}

type UseRunActionOrderResult = {
  ordered: readonly RunAction[];
  move: (from: number, to: number) => void;
};

/**
 * A repository's run actions in the order the service keeps, a drag drawn
 * at once and saved as the whole list: while any save of the list is out,
 * its actions stand in the order it asks for, read off the section's save
 * (`pendingRunActions`), and its refusal is said under the repository's row
 * as any save's is.
 */
function useRunActionOrder(
  saving: RunActionSave,
  repository: string,
  actions: readonly RunAction[],
): UseRunActionOrderResult {
  const sent = pendingRunActions(saving, repository)?.flatMap((each) =>
    each.id === undefined ? [] : [each.id],
  );

  const byId = new Map(actions.map((action) => [action.id, action]));

  // Note that the actions the save names fill their own places in the order it asks for, and one it leaves out, as a removal does or one added meanwhile, keeps its place.
  const named = sent?.flatMap((id) => byId.get(id) ?? []) ?? [];

  const ordered =
    sent === undefined
      ? actions
      : actions.map((action) => (sent.includes(action.id) ? (named.shift() ?? action) : action));

  const move = (from: number, to: number) => {
    const moved = [...ordered];
    const [one] = moved.splice(from, 1);

    if (one === undefined || from === to) return;
    moved.splice(to, 0, one);
    saving.mutate({ repository, actions: standingRunActions(saving, repository, moved) });
  };

  return { ordered, move };
}

/**
 * One run action's row, as compact as a subscription's: its icon in the
 * row's mark column, its name, renamed by pressing it (`RenamableName`), a Default badge on the
 * repository's default, a Cloud only or Local only badge on one kept to
 * cloud or local agents, and its command's first lines under the label in
 * its colors (`CodePreview`). Its
 * chevron folds the whole command open under the row, on the label's edge,
 * in the numbered, Bash-colored editor a setup script stands in, to read; an owner or admin edits it there as a script is
 * edited, Discard and Save standing at the row's end once it differs from
 * what is saved, ⌘S or ⌘↩ in it pressing Save and Escape Discard. An icon
 * picked from the well is saved as soon as it is picked, as a section's is,
 * and drawn from the pick while its save is out, as the default and where it
 * may run are, and a rename as it ends, pressing the name or Rename in the ⋯
 * opening it. The ⋯ also moves it up or down, which a keyboard reaches where the grip's drag
 * does not, makes it the default or lets the default go, picks where it may
 * run (cloud and local agents, cloud agents only, or local agents only),
 * saved as soon as it is picked, and removes it, a removal asking first. An action just added stands open, its label being
 * typed, Cancel letting it go, until it is saved, when the saved list draws
 * it in its place. A member reads each, its command folded open read-only.
 */
function RunActionRow({
  saving,
  repository,
  actions,
  action,
  manages,
  added,
  onMove,
}: {
  /** The section's one save, which every row shares (`useSaveRunActions`). */
  saving: RunActionSave;
  repository: string;
  /** The repository's whole list as saved, which every change saves anew. */
  actions: readonly RunAction[];
  /** The action as saved; none for one just added. */
  action: RunAction | undefined;
  manages: boolean;
  /** An action just added and not yet saved: what Cancel does to let it go. */
  added?: { readonly onCancel: () => void } | undefined;
  /** Moves a saved action one place up (-1) or down (1), as the grip's drag would; none for one just added. */
  onMove?: ((by: -1 | 1) => void) | undefined;
}): React.JSX.Element {
  const busy = runActionsHeld(saving, repository);
  const savedLabel = action?.label ?? "";
  const savedCommand = action?.command ?? "";
  // A saved action's icon, availability, and default stand as the save still out asks for them, so a pick never flashes back to the stored one.
  const drawn = action === undefined ? undefined : drawnRunAction(saving, repository, action);
  // A new action's name is held here until its first save; a saved one's rename is the app's shared one (`useInlineRename`) over the section's save, so a refused name reopens the field over what was asked.
  const [renaming, setRenaming] = useState(added !== undefined);

  const renames = renameWrite(saving, {
    ask: (id: string, name: string) => ({
      repository,
      actions: standingRunActions(saving, repository, actions).map((each) =>
        each.id === id ? { ...each, label: name } : each,
      ),
      renamed: { id, name },
    }),
    asked: ({ renamed }) => ({ subjectId: renamed?.id ?? "", name: renamed?.name ?? "" }),
    refused: () => false,
  });

  const rename = useInlineRename(action?.id, renames);
  const [picking, setPicking] = useState(false);
  // A new action's label and icon, held until its first save; a saved one's are saved as they change.
  const [newLabel, setNewLabel] = useState("");
  const [newIcon, setNewIcon] = useState<TaskSectionIcon | undefined>(undefined);

  const [newAvailability, setNewAvailability] = useState<RunActionAvailability>(
    RUN_ACTION_AVAILABILITY.BOTH,
  );

  // The command as typed, held apart from what is saved until a save agrees with it.
  const [edited, setEdited] = useState<string | undefined>(undefined);
  const label = action === undefined ? newLabel : savedLabel;
  const icon = drawn === undefined ? newIcon : drawn.icon;
  const availability = drawn === undefined ? newAvailability : drawn.availableIn;

  // An edit the saved command now agrees with, its own save's or another's, is let go, as a script's is (`ScriptRow`).
  if (
    edited !== undefined &&
    action !== undefined &&
    edited === savedCommand &&
    !saving.isPending
  ) {
    setEdited(undefined);
  }

  const command = edited ?? savedCommand;
  const previewLines = useTypedCodeColoring(SCRIPT_LANGUAGE, savedCommand);
  const changed = action !== undefined && edited !== undefined && edited !== savedCommand;
  const editing = changed || added !== undefined;
  const standing = () => standingRunActions(saving, repository, actions);

  const saveChange = (change: Partial<RunActionWritten>) => {
    if (action === undefined) return;
    saving.mutate({
      repository,
      actions: standing().map((each) => (each.id === action.id ? { ...each, ...change } : each)),
    });
  };

  const canSave = editing && runActionSavable({ label, command, icon });

  const save = () => {
    const typed = { label: label.trim(), command, icon };

    const next =
      action === undefined
        ? [
            ...standing(),
            { id: undefined, isDefault: false, availableIn: newAvailability, ...typed },
          ]
        : // Note that a saved action's Save writes its command alone, since its name, icon, and the rest are saved as they change and may still be out.
          standing().map((each) => (each.id === action.id ? { ...each, command } : each));

    // Note that the draft goes on this save's own answer rather than the mutation's per-call callback, which another repository's save out meanwhile would detach; a refusal is said under the repository's row.
    saving.mutateAsync({ repository, actions: next }).then(
      () => added?.onCancel(),
      () => undefined,
    );
  };

  const discard = () => {
    saving.reset();

    if (added !== undefined) added.onCancel();
    else setEdited(undefined);
  };

  // Note that ⌘S and ⌘↩ answer only what the row's Save would: an edit that may be saved, with no save already out.
  const saveKey = canSave && !busy ? save : undefined;

  // Note that under Instant surfaces the question goes as Delete is pressed, the host drawing the action gone; a refusal brings it back and is said under the repository's row, as every save's is.
  const removeAct = useConfirmAct(
    saving,
    {
      send: () =>
        saving.mutateAsync({
          repository,
          actions: standing().filter((each) => each.id !== action?.id),
        }),
      answered: () => ACCEPTED,
      failed: rejected,
    },
    { on: saving.atOnce, answered: () => ACCEPTED, said: saidUnderTheRow },
  );

  const removal = useConfirmDialog(
    { subject: true, surfaceOpen: true },
    removeAct,
    confirmFailure(FAILURE_SURFACE.WORKSPACE_SANDBOX_SETUP_SAVE),
  );

  const isDefault = drawn?.isDefault === true;

  const setDefault = (on: boolean) =>
    saving.mutate({
      repository,
      actions: standing().map((each) => ({
        ...each,
        isDefault: on && each.id === action?.id,
      })),
    });

  const place = action === undefined ? -1 : actions.findIndex((each) => each.id === action.id);

  const pickAvailability = (next: RunActionAvailability) => {
    if (next === availability) return;

    if (action === undefined) setNewAvailability(next);
    else saveChange({ availableIn: next });
  };

  // Where it may run, one of three, checked as a setting is; a new action holds its pick until its first save.
  const availabilityItems = Object.values(RUN_ACTION_AVAILABILITY).map((each) => {
    const Glyph = AVAILABILITY_GLYPH[each];

    return {
      label: AVAILABILITY_WORDS[each].item,
      icon: <Glyph />,
      key: each,
      checked: each === availability,
      disabled: busy,
      onSelect: () => pickAvailability(each),
    };
  });

  const availabilityBadge = AVAILABILITY_WORDS[availability].badge;

  const menu = !manages
    ? []
    : action === undefined
      ? [
          [
            {
              label: "Rename",
              icon: <GLYPH.RENAME />,
              disabled: busy,
              onSelect: () => setRenaming(true),
            },
          ],
          availabilityItems,
        ]
      : [
          [
            {
              label: "Rename",
              icon: <GLYPH.RENAME />,
              disabled: busy,
              onSelect: rename.begin,
            },
          ],
          [
            {
              label: "Move up",
              icon: <ArrowUpIcon />,
              disabled: busy || place <= 0,
              onSelect: () => onMove?.(-1),
            },
            {
              label: "Move down",
              icon: <ArrowDownIcon />,
              disabled: busy || place === actions.length - 1,
              onSelect: () => onMove?.(1),
            },
            isDefault
              ? {
                  label: "Remove default",
                  icon: <StarOffIcon />,
                  disabled: busy,
                  onSelect: () => setDefault(false),
                }
              : {
                  label: "Make default",
                  icon: <StarIcon />,
                  disabled: busy,
                  onSelect: () => setDefault(true),
                },
          ],
          availabilityItems,
          [
            {
              label: "Delete",
              icon: <TrashIcon />,
              danger: true,
              disabled: busy,
              onSelect: removal.ask,
            },
          ],
        ];

  const endRename = (value: string | undefined) => {
    const named = value?.trim();
    const changed = named === undefined || named === "" || named === label ? undefined : named;

    if (action !== undefined) {
      rename.end(changed);

      return;
    }

    setRenaming(false);

    if (changed !== undefined) setNewLabel(changed);
  };

  const pickIcon = (next: TaskSectionIcon | undefined) => {
    if (action === undefined) setNewIcon(next);
    else saveChange({ icon: next });
  };

  return (
    <>
      <MenuRow
        thing={label === "" ? "New run action" : label}
        actions={menu}
        row={{
          // Note that the icon leads the row in its mark column, as a subscription's mark does, so the label, the command under it, and the editor its chevron folds open stand on one edge.
          leading: (
            <SettingsRowMark>
              {manages ? (
                <SectionIconWell
                  icon={icon}
                  title="Run action icon"
                  open={picking}
                  onOpenChange={(open) => setPicking(open)}
                  onIcon={pickIcon}
                  variant={BUTTON_VARIANT.QUIET}
                  size={BUTTON_SIZE.COMPACT}
                  disabled={busy}
                />
              ) : (
                (sectionGlyph(icon) ?? <PlayIcon />)
              )}
            </SettingsRowMark>
          ),
          label: (
            <ReplayMask>
              <RenamableName
                value={action === undefined ? label : (rename.asked ?? label)}
                label="Run action name"
                editing={action === undefined ? renaming : rename.editing}
                // Note that the name stays a press while a save is out, so a rename Return ended hands focus back to it; it opens nothing meanwhile.
                onBegin={
                  manages
                    ? () => {
                        if (busy) return;

                        if (action === undefined) setRenaming(true);
                        else rename.begin();
                      }
                    : undefined
                }
                onEnd={({ value }) => endRename(value)}
                placeholder="Dev server"
                maxLength={WORKSPACE_SANDBOX_SETUP_BOUNDS.MAX_RUN_ACTION_LABEL_CHARS}
              >
                {label === "" ? (
                  <Text
                    as={TEXT_ELEMENT.SPAN}
                    variant={TEXT_VARIANT.INHERIT}
                    tone={TEXT_TONE.MUTED}
                  >
                    Untitled action
                  </Text>
                ) : (
                  <OneLine>{label}</OneLine>
                )}
              </RenamableName>
            </ReplayMask>
          ),
          adornment:
            isDefault || availabilityBadge !== undefined ? (
              <>
                {isDefault ? <Badge>Default</Badge> : null}
                {availabilityBadge === undefined ? null : <Badge>{availabilityBadge}</Badge>}
              </>
            ) : undefined,
          // Note that the command's first lines stand under the label in its colors, so a script of several lines reads as several at a glance.
          description:
            savedCommand === "" ? undefined : (
              <ReplayMask>
                <CodePreview code={savedCommand} lines={previewLines} />
              </ReplayMask>
            ),
          // Note that Discard and Save stay beside the label at any width, the label giving way, since dropping under it would move the editor at a phone's width.
          controls: SETTINGS_ROW_CONTROLS.BESIDE,
          control: editing ? (
            <EditActions
              leave={added === undefined ? "Discard" : "Cancel"}
              saving={busy}
              canSave={canSave}
              onLeave={discard}
              onSave={save}
            />
          ) : undefined,
          fold: {
            label: label === "" ? "Command" : `${label}'s command`,
            defaultOpen: added !== undefined,
            body: (
              <ScriptEditor
                label="Command"
                value={command}
                onChange={setEdited}
                placeholder="pnpm dev"
                editable={manages}
                busy={busy}
                changed={changed}
                onSave={saveKey}
                onLeave={editing && !busy ? discard : undefined}
              />
            ),
          },
        }}
      />
      {manages && action !== undefined ? (
        <ConfirmDialog
          open
          confirm={removal}
          question={{
            title: `Delete ${action.label}?`,
            verb: "Delete run action",
            running: "Deleting",
            loss: CONFIRM_LOSS.IRREVERSIBLE,
            replayUnmasked: true,
            titleReplayMasked: true,
          }}
        />
      ) : null}
    </>
  );
}

/** An action an owner or admin added to a repository and has not yet saved, known by a key of its own until it is. */
interface AddedRunAction {
  readonly repository: string;
  readonly key: number;
}

/**
 * Each repository's run actions, a card for each, as Agents draws a card for
 * each provider's subscriptions: the repository's row, its Add action, over
 * its actions in their order, each edited in place. An owner or admin adds
 * one from a card's Add action, or to a repository not yet listed from the
 * head's Add repository, drags one by its grip to another place or moves it
 * from its ⋯, and makes one the default or removes it there; every change
 * saves the repository's whole list.
 */
function RunActionsSection({
  workspaceId,
  lists,
  read,
  manages,
  pictures,
}: {
  workspaceId: string;
  lists: RunActionLists;
  /** What stands in the rows' place while the setup is read, or why it could not be; nothing once it is. */
  read: React.JSX.Element | undefined;
  manages: boolean;
  pictures: boolean;
}): React.JSX.Element {
  const saving = useSaveRunActions(workspaceId);
  const [added, setAdded] = useState<readonly AddedRunAction[]>([]);
  const nextKey = useRef(0);

  const addedTo = (repository: string) =>
    added.filter((each) => sameRepository(each.repository, repository));

  const countOf = (repository: string) =>
    runActionsOf(lists, repository).length + addedTo(repository).length;

  const add = (repository: string) => {
    if (countOf(repository) >= WORKSPACE_SANDBOX_SETUP_BOUNDS.MAX_RUN_ACTIONS) return;
    nextKey.current += 1;
    const key = nextKey.current;
    setAdded((now) => [...now, { repository, key }]);
  };

  const letGo = (key: number) => setAdded((now) => now.filter((each) => each.key !== key));

  // Note that a repository with only an unsaved action stands after the saved ones, so the row being typed in does not jump as the list is read again.
  const repositories = [
    ...lists.map((list) => list.repository),
    ...added
      .map((each) => each.repository)
      .filter(
        (repository, at, all) =>
          !lists.some((list) => sameRepository(list.repository, repository)) &&
          all.findIndex((other) => sameRepository(other, repository)) === at,
      ),
  ];

  return (
    <SettingsSection
      {...settingsSectionHead(SECTION.ENVIRONMENT_RUN_ACTIONS)}
      caption="Commands in each agent's Run menu, run where the agent runs."
      action={
        manages ? (
          <AddRepositoryButton
            workspaceId={workspaceId}
            label="Add repository"
            taken={repositories}
            onPick={add}
          />
        ) : undefined
      }
      frame={SETTINGS_SECTION_FRAME.NONE}
    >
      {read !== undefined || repositories.length === 0 ? (
        <SettingsSection>
          {read ?? <SettingsLine>No run actions yet.</SettingsLine>}
        </SettingsSection>
      ) : (
        <Stack gap={GAP.SECTION}>
          {repositories.map((repository) => (
            <RunActionsOfRepository
              key={repository.toLowerCase()}
              saving={saving}
              repository={repository}
              actions={runActionsOf(lists, repository)}
              added={manages ? addedTo(repository) : []}
              manages={manages}
              pictures={pictures}
              full={countOf(repository) >= WORKSPACE_SANDBOX_SETUP_BOUNDS.MAX_RUN_ACTIONS}
              onAdd={() => add(repository)}
              onLetGo={letGo}
            />
          ))}
        </Stack>
      )}
    </SettingsSection>
  );
}

/** A repository's run actions as the answer holds them; none where it holds no list. */
function runActionsOf(lists: RunActionLists, repository: string): readonly RunAction[] {
  return lists.find((each) => sameRepository(each.repository, repository))?.actions ?? [];
}

/** One repository's card: its row and Add action, its saved run actions under it, dragged by their grips, and those added to it not yet saved after them. */
function RunActionsOfRepository({
  saving,
  repository,
  actions,
  added,
  manages,
  pictures,
  full,
  onAdd,
  onLetGo,
}: {
  saving: RunActionSave;
  repository: string;
  actions: readonly RunAction[];
  added: readonly AddedRunAction[];
  manages: boolean;
  pictures: boolean;
  /** Whether its list holds as many actions as it may, saved and added together. */
  full: boolean;
  onAdd: () => void;
  onLetGo: (key: number) => void;
}): React.JSX.Element {
  const order = useRunActionOrder(saving, repository, actions);

  // Note that the move itself is let go while the save out holds the rows (`runActionsHeld`), so a drag already under way drops nothing over a save it cannot build on.
  const drag = useRowDrag(manages && !runActionsHeld(saving, repository) ? order.move : undefined, {
    handle: SETTINGS_ORDER_HANDLE,
  });

  // Why the last save of this repository's list was refused, said under its row, whichever control sent it.
  const refused = saving.variables?.repository === repository ? saving.error : null;

  return (
    <SettingsSection>
      <MenuRow
        thing={repository}
        actions={[]}
        row={{
          // Note that the owner's picture leads the row in its mark column, as each action's icon does, so the picture centers over their icons and the name starts where their labels do.
          leading: (
            <SettingsRowMark>
              <GlyphSlot>
                <RepositoryPicture
                  repository={repository}
                  pictures={pictures}
                  size={AVATAR_SIZE.GLYPH}
                />
              </GlyphSlot>
            </SettingsRowMark>
          ),
          label: <ReplayMask>{repository}</ReplayMask>,
          error: saveRefusal(refused),
          controls: SETTINGS_ROW_CONTROLS.BESIDE_UNTIL_NARROW,
          control: manages ? (
            <Button
              variant={BUTTON_VARIANT.OUTLINE}
              icon={<PlusIcon />}
              label={`Add action to ${repository}`}
              disabled={full}
              onClick={onAdd}
            >
              Add action
            </Button>
          ) : undefined,
        }}
      />
      {order.ordered.length === 0 ? null : (
        <SettingsOrderedRows
          label={RUN_ACTIONS_LIST}
          onPointerDown={drag}
          gutter={manages}
          rows={order.ordered.map((action, index) => ({
            key: action.id,
            row: (
              <RunActionRow
                saving={saving}
                repository={repository}
                actions={order.ordered}
                action={action}
                manages={manages}
                onMove={(by) => order.move(index, index + by)}
              />
            ),
          }))}
        />
      )}
      {added.length === 0 ? null : (
        <SettingsOrderedRows
          label={RUN_ACTIONS_LIST}
          gutter
          rows={added.map((each) => ({
            key: String(each.key),
            row: (
              <RunActionRow
                saving={saving}
                repository={repository}
                actions={order.ordered}
                action={undefined}
                manages={manages}
                added={{ onCancel: () => onLetGo(each.key) }}
              />
            ),
          }))}
        />
      )}
    </SettingsSection>
  );
}

/** The setup as the page draws it: its answer once read, whether its read failed with what it failed with, and its Try again. */
interface SandboxSetupRead {
  readonly answer: WorkspaceSandboxSetupAnswer | undefined;
  readonly failed: boolean;
  readonly error: unknown;
  readonly retry: () => void;
}

/**
 * The workspace's sandbox setup: under Instant surfaces the host's held
 * read of it (`LIVE_READ.WORKSPACE_SANDBOX_SETUP`), drawn at once from what
 * the device kept and asked again as a teammate saves it, every save drawn
 * over it the moment it is asked; otherwise read as the page opens.
 */
function useSandboxSetup(workspaceId: string): SandboxSetupRead {
  const instant = useWorkspaceExperiment(workspaceId, EXPERIMENT.INSTANT_SURFACES);
  const asked = useQuery({ ...setupQuery(workspaceId), enabled: !instant });
  const held = useHeld(sandboxSetupHeldQuery(instant ? workspaceId : undefined));
  const { mutate: retryHeld } = useMutation(sandboxSetupRetryMutation());

  if (instant) {
    return {
      answer: heldValue(held),
      failed: held.standing === HELD_STANDING.NEVER_FAILED,
      error: held,
      retry: () => retryHeld({ workspaceId }),
    };
  }

  return {
    answer: asked.data,
    failed: asked.isError,
    error: asked.error,
    retry: () => void asked.refetch(),
  };
}

/** The scripts over one workspace: its install script, then each repository's setup script, then each one's run actions where the workspace has Run actions on. */
export function CloudSetupSections({
  workspace,
  view,
}: {
  workspace: Workspace;
  /** What the pages offer, which says whether Run actions is drawn as the search says it is. */
  view: SettingsSearchInput | undefined;
}): React.JSX.Element {
  const manages = managesWorkspace(workspace);

  const runActionsOn =
    view !== undefined && settingsSectionDrawn(SECTION.ENVIRONMENT_RUN_ACTIONS, view);

  const pictures = useRepositoryPictures();
  const setup = useSandboxSetup(workspace.id);
  const { answer } = setup;

  const read = setup.failed ? (
    <ReadFailed
      line={CLOUD_SCRIPT_WORDS.READ_FAILED}
      surface={FAILURE_SURFACE.WORKSPACE_SANDBOX_SETUP_READ}
      error={setup.error}
      onRetry={setup.retry}
    />
  ) : answer === undefined ? (
    <SettingsRowsSkeleton label={readingWords("the scripts")} rows={[SCRIPT_ROW_SKELETON]} />
  ) : undefined;

  return (
    <>
      <SettingsSection
        {...settingsSectionHead(SECTION.ENVIRONMENT_INSTALL)}
        caption={CLOUD_SCRIPT_WORDS.INSTALL_CAPTION}
      >
        {read ??
          (answer?.install == null && !manages ? (
            <SettingsLine>{CLOUD_SCRIPT_WORDS.INSTALL_NONE}</SettingsLine>
          ) : (
            <ScriptRow
              workspaceId={workspace.id}
              name={CLOUD_SCRIPT_WORDS.INSTALL_NAME}
              target={{}}
              script={answer?.install?.script ?? ""}
              manages={manages}
              pictures={pictures}
              saved={answer?.install ?? undefined}
            />
          ))}
      </SettingsSection>
      <RepositoryScriptsSection
        workspaceId={workspace.id}
        saved={answer?.setups ?? []}
        read={read}
        manages={manages}
        pictures={pictures}
      />
      {runActionsOn ? (
        <RunActionsSection
          workspaceId={workspace.id}
          lists={answer?.runActions ?? []}
          read={read}
          manages={manages}
          pictures={pictures}
        />
      ) : null}
    </>
  );
}
