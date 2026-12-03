import type { AccountSounds } from "@repo/features/account-preferences-live";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  SOUND_CLIP_BOUNDS,
  SOUND_CLIP_SLOT,
  type Sound,
  type SoundClipSlot,
  soundSaved,
} from "@repo/features/sound-clip-wire";
import { readingWords } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import { selectExperimentInAnyWorkspace } from "@repo/host/app-state-reads";
import {
  APP_SETTING_DEFAULTS,
  APP_SETTING_SCHEMA,
  type AppSettingField,
  EXPERIMENT,
  optionFromSetting,
  type SettingsRowsInput,
  settingFromOption,
} from "@repo/settings";
import {
  CONFIRM_LOSS,
  ConfirmDialog,
  DIALOG_TONE,
  Dialog,
  DialogActions,
  IconButton,
  PlusIcon,
  RenamableName,
  SettingsSection,
  STATUS_TONE,
  TEXT_FIELD_AUTO_COMPLETE,
  TextField,
  Tooltip,
  useConfirmDialog,
  useFilePicker,
} from "@repo/ui";
import { playSoundClip } from "@repo/ui/completion-sound";
import { neverBusyAct } from "@repo/ui/confirm-state";
import { GLYPH, PlayIcon, TrashIcon } from "@repo/ui/icons";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { type RenameWrite, useInlineRename } from "@repo/ui/use-inline-rename";
import { ACTION_RESULT_STATUS } from "@repo/wire";
import {
  COMPLETION_SOUND_GROUP_LABEL,
  COMPLETION_SOUND_GROUP_OF,
  type CompletionSoundGroup,
} from "@repo/wire/app-settings";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useAccountPreferences } from "../account-choices.js";
import { actMutation, pressMutation } from "../act-mutations.js";
import { ANSWER_ACCEPTED, refusedWith, useConfirmAct } from "../confirm-act.js";
import { useFormDialog } from "../desktop/use-form-dialog.js";
import { confirmFailure, refusedShown } from "../failure-report.js";
import { renameWrite } from "../rename-write.js";
import {
  CLIP_ACCEPT,
  CLIP_SOUND_OF_SLOT,
  type ClipRead,
  chosenSound,
  clipLoaded,
  clipOfFile,
  soundBytes,
  soundNameOfFile,
} from "../sound-clip.js";
import { showToast } from "../toast.js";
import { appStateQuery } from "../use-app-state.js";
import { MenuRow } from "./menu-row.js";
import { useSettingRowWrite } from "./row-write.js";
import type { ChoiceMenu } from "./schema-rows.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";

/**
 * your-sounds.tsx -- the sounds the account keeps of its own, in Settings' Notifications: listed first in each sound's pop-up, added from it or from the + beside Play under a name the member gives, and listed apart to play, rename, or remove.
 *
 * Each of the account's two sounds lists its own sounds by name under
 * Yours, each with a ⋯ that renames or removes it, then Simple and Playful,
 * and pins Add a sound… at its menu's foot; the + beside Play adds one too, so adding never hides in the menu. A
 * picked file is read on this machine first (`sound-clip.ts`'s
 * `clipOfFile`) and refused under its row in a sentence naming the file;
 * a file it reads asks for the sound's name, its own name offered to
 * start from, and the sound added is chosen for that row at once. Every
 * sound stands in Your sounds under the rows, where it plays, and its ⋯
 * renames it or removes it, which asks first and puts any row that played
 * it back to its default. Under Unified surfaces a rename is made in place,
 * on the sound's row in Your sounds, as every other name is, rather than in
 * a dialog. A sound's name is the member's own words, so it
 * is masked in session replay wherever it is drawn; only the clip and the
 * name travel, never the file's name itself.
 */

const SOUND_WORDS = {
  ADD: "Add a sound…",
  ADD_HINT: "Add a sound",
  ADDING: "Adding",
  PLAY: (name: string) => `Play ${name}`,
  READING: readingWords("the sound"),
  RENAME: "Rename…",
  DELETE: "Delete",
  THING: "Sound",
  NAME_LABEL: "Name",
  NAME_TITLE: "Name this sound",
  RENAME_TITLE: "Rename sound",
  SAVE: "Save",
  SAVING: "Saving",
  DELETE_TITLE: "Delete this sound?",
  DELETE_BODY: "A sound set to it goes back to its default.",
  DELETE_VERB: "Delete sound",
  DELETING: "Deleting",
  LIST: "Your sounds",
  NOT_ADDED: "Your sound could not be added.",
  NOT_REMOVED: "Your sound could not be removed.",
  NOT_RENAMED: "Your sound could not be renamed.",
  NOT_CHOSEN: "Your sound could not be chosen.",
} as const;

/** Whether any of the account's workspaces has Unified surfaces on, which the account's own sounds follow, naming no workspace. */
const SELECT_UNIFIED_ANYWHERE = selectExperimentInAnyWorkspace(EXPERIMENT.UNIFIED_SURFACES);

/** A rename that is never asked, for a row drawn while names are renamed in a dialog. */
const NO_RENAMES: RenameWrite = {
  run: () => undefined,
  asked: undefined,
  pending: false,
  refused: false,
  reset: () => undefined,
};

/** What a sound of the account's own offers from its ⋯ in a sound's menu. */
const SOUND_ACT = {
  RENAME: "rename",
  REMOVE: "remove",
} as const;

/** Those acts as the rows its ⋯ opens. */
const SOUND_ACTS = [
  { id: SOUND_ACT.RENAME, label: SOUND_WORDS.RENAME, icon: <GLYPH.RENAME /> },
  { id: SOUND_ACT.REMOVE, label: SOUND_WORDS.DELETE, icon: <TrashIcon /> },
] as const;

/** Says that the service refused an act on one of the account's own sounds, in the app's own words, never the sound's name. */
function toastRefused(words: string, cause: unknown): void {
  showToast({
    words,
    replayUnmasked: true,
    tone: STATUS_TONE.DANGER,
    failure: { surface: FAILURE_SURFACE.SOUND_CLIP_WRITE, cause },
  });
}

/** The setting each of the account's two sounds is stored as. */
const FIELD_OF_SLOT = {
  [SOUND_CLIP_SLOT.FINISH]: APP_SETTING_SCHEMA.completionSound.field,
  [SOUND_CLIP_SLOT.ASK]: APP_SETTING_SCHEMA.askSound.field,
} as const satisfies Record<SoundClipSlot, AppSettingField>;

/** The slot whose setting `field` is; none for any other setting. */
function slotOf(field: AppSettingField): SoundClipSlot | undefined {
  if (field === FIELD_OF_SLOT[SOUND_CLIP_SLOT.FINISH]) return SOUND_CLIP_SLOT.FINISH;

  if (field === FIELD_OF_SLOT[SOUND_CLIP_SLOT.ASK]) return SOUND_CLIP_SLOT.ASK;

  return undefined;
}

/** `COMPLETION_SOUND_GROUP_OF` by any token, which reads no group for one that names no sound. */
const GROUP_OF_TOKEN: ReadonlyMap<string, CompletionSoundGroup> = new Map(
  Object.entries(COMPLETION_SOUND_GROUP_OF),
);

/** The heading a sound is listed under in its menu: Yours, Simple, or Playful. */
function sectionOf(token: string): string | undefined {
  const group = GROUP_OF_TOKEN.get(token);

  return group === undefined ? undefined : COMPLETION_SOUND_GROUP_LABEL[group];
}

/** What the name dialog names: a file just read, to add for a sound, or a sound to rename. */
type Naming =
  | { readonly slot: SoundClipSlot; readonly read: Extract<ClipRead, { clip: string }> }
  | { readonly sound: Sound };

/** What a sound of the account's own is renamed and removed by, from its ⋯ in a sound's menu or in the list. */
interface SoundManage {
  readonly rename: (sound: Sound) => void;
  readonly remove: (sound: Sound) => void;
}

/** One of the account's two sounds: its choice of a sound of its own, its menu's additions, and its +. */
interface Slot {
  readonly menu: ChoiceMenu;
  readonly upload: React.ReactNode;
  /** Writes the setting back to its default where it played the sound removed. */
  readonly forget: (id: string) => void;
  /** Stores the setting as the account's own and chooses `id` for it. */
  readonly choose: (id: string) => void;
}

function useSlot(
  slot: SoundClipSlot,
  view: SettingsRowsInput,
  sounds: AccountSounds | undefined,
  add: (slot: SoundClipSlot) => void,
  manage: SoundManage,
  refusal: string | undefined,
): Slot {
  const field = FIELD_OF_SLOT[slot];
  const token = CLIP_SOUND_OF_SLOT[slot];

  // Note that a pick of one of the account's own sounds writes here rather than through the row's write, so a refusal toasts, as no tick or line under the row says it.
  const write = useSettingRowWrite(
    field,
    (value: string) => settingFromOption(field, value, view),
    (value) => optionFromSetting(field, value),
    true,
  );

  const choosing = useMutation(pressMutation(ACT_KIND.SOUND_CHOOSE));
  const stored = view.settings[field] === token;
  const chosen = chosenSound(sounds, slot)?.id;
  // Each pick of the row, its own sounds' and its schema options' alike, counted as it is made.
  const picks = useRef(0);

  // Note that the row is stored as the account's own only once the service
  // took this very choice, so a refused one, or one that answers another
  // sound because this one was removed meanwhile, leaves the sound it played,
  // as does one a newer pick of the row replaced while it was out.
  // The host draws the choice at once, and the row draws it from the press
  // while the choice and then that write are out (`standing`); a write out
  // while the token is stored already is the forget's, which changes nothing
  // drawn.
  const choose = (id: string) => {
    picks.current += 1;
    const pick = picks.current;

    choosing.mutate(
      { slot, id },
      {
        onSuccess: (answer) => {
          if ("failure" in answer || answer.id !== id) toastRefused(SOUND_WORDS.NOT_CHOSEN, answer);
          else if (!stored && pick === picks.current) write.run(token);
        },
      },
    );
  };

  // Note that a pick of the schema's options lets go of an own pick still out, so the row draws what was picked last and the own pick stores nothing once answered.
  const letGo = () => {
    picks.current += 1;
    choosing.reset();
    write.settle();
  };

  return {
    menu: {
      section: sectionOf,
      own: {
        token,
        // Note that each sound's ⋯ renames or removes it in place, beside its name, before the check of the one playing; one still being added offers neither, since it has no id of the service's to name yet.
        options: (sounds?.list ?? []).map((sound) => ({
          value: sound.id,
          label: sound.name,
          actions: !soundSaved(sound)
            ? undefined
            : {
                thing: SOUND_WORDS.THING,
                rows: SOUND_ACTS,
                onPick: (act: string) => {
                  if (act === SOUND_ACT.RENAME) return manage.rename(sound);

                  if (act === SOUND_ACT.REMOVE) return manage.remove(sound);
                  throw new Error(`Unknown sound act: ${act}`);
                },
              },
        })),
        chosen,
        standing: choosing.isPending || write.busy,
        pick: choose,
        letGo,
      },
      foot: [{ id: "add", label: SOUND_WORDS.ADD, icon: <PlusIcon />, onPress: () => add(slot) }],
      // Note that a refusal names the picked file; the row masks its error for session replay.
      error: refusedShown(refusal, FAILURE_SURFACE.SOUND_CLIP_WRITE),
    },
    upload: (
      <Tooltip label={SOUND_WORDS.ADD_HINT}>
        <IconButton icon={<PlusIcon />} label={SOUND_WORDS.ADD_HINT} onClick={() => add(slot)} />
      </Tooltip>
    ),
    forget: (id) => {
      if (stored && chosen === id) write.run(APP_SETTING_DEFAULTS[field]);
    },
    choose,
  };
}

/** The dialog that names a sound as it is added, or renames one. */
function useNameDialog(
  onAdded: (slot: SoundClipSlot, sound: Sound, bytes: Uint8Array) => void,
  onRefused: (slot: SoundClipSlot) => void,
) {
  const [naming, setNaming] = useState<Naming>();
  const [name, setName] = useState("");
  const field = useRef<HTMLInputElement | null>(null);
  const { mutate: sendAdd } = useMutation(pressMutation(ACT_KIND.SOUND_ADD));
  const { mutate: sendRename } = useMutation(pressMutation(ACT_KIND.SOUND_RENAME));
  const trimmed = name.trim();
  const valid = trimmed.length > 0 && trimmed.length <= SOUND_CLIP_BOUNDS.MAX_NAME_CHARS;

  const confirm = useConfirmDialog(
    { subject: naming !== undefined, surfaceOpen: true },
    neverBusyAct(() => {
      if (naming === undefined) return;

      if ("sound" in naming) {
        sendRename(
          { id: naming.sound.id, name: trimmed },
          {
            onSuccess: (answer) => {
              if ("failure" in answer) toastRefused(SOUND_WORDS.NOT_RENAMED, answer);
            },
          },
        );

        return;
      }

      const { slot, read } = naming;
      sendAdd(
        { name: trimmed, clip: read.clip, slot },
        {
          onSuccess: (answer) => {
            if ("sound" in answer) onAdded(slot, answer.sound, read.bytes);
            else onRefused(slot);
          },
        },
      );
    }),
    confirmFailure(FAILURE_SURFACE.SOUND_CLIP_WRITE),
  );

  const form = useFormDialog(confirm, valid);

  const dialog =
    naming === undefined ? null : (
      <Dialog
        open={form.open}
        title={"sound" in naming ? SOUND_WORDS.RENAME_TITLE : SOUND_WORDS.NAME_TITLE}
        replayUnmasked
        busy={form.settling}
        initialFocus={field}
        onDismiss={form.dismiss}
        actions={
          <DialogActions
            onCancel={form.dismiss}
            act={{
              verb: SOUND_WORDS.SAVE,
              tone: DIALOG_TONE.PRIMARY,
              running: SOUND_WORDS.SAVING,
              ...form.act,
            }}
          />
        }
      >
        {/* Note that the title already asks for the name, so the field is named for a reader alone and stands under it. */}
        <ReplayMask>
          <TextField
            ref={field}
            label={SOUND_WORDS.NAME_LABEL}
            autoComplete={TEXT_FIELD_AUTO_COMPLETE.OFF}
            maxLength={SOUND_CLIP_BOUNDS.MAX_NAME_CHARS}
            value={name}
            disabled={form.settling}
            onEnter={form.submit}
            onChange={setName}
          />
        </ReplayMask>
      </Dialog>
    );

  return {
    ask: (next: Naming, start: string) => {
      setNaming(next);
      setName(start);
      confirm.ask();
    },
    dialog,
  };
}

/** Play leading one of the account's own sounds' rows: its clip read through the host, then played, the press busy while it is read. */
function PlaySound({ sound }: { sound: Sound }): React.JSX.Element {
  const [reading, setReading] = useState(false);
  const label = SOUND_WORDS.PLAY(sound.name);

  return (
    <Tooltip label={label}>
      <IconButton
        icon={<PlayIcon />}
        label={label}
        busy={reading}
        busyLabel={SOUND_WORDS.READING}
        disabled={!soundSaved(sound)}
        onClick={() => {
          setReading(true);
          soundBytes(sound.id)
            .then((read) => (read === undefined ? undefined : playSoundClip(read.bytes)))
            .catch(() => undefined)
            .finally(() => setReading(false));
        }}
      />
    </Tooltip>
  );
}

/** A sound's name renamed in place, under Unified surfaces: the rename's write, and the sound whose field the ⋯ opened. */
interface InlineSoundRename {
  readonly renames: RenameWrite;
  readonly opened: string | undefined;
  readonly onEnded: () => void;
}

/** One of Your sounds' rows: its Play, its name, renamed in place under Unified surfaces, and its ⋯. */
function SoundRow({
  sound,
  inline,
  onRename,
  onRemove,
}: {
  sound: Sound;
  inline: InlineSoundRename | undefined;
  onRename: (sound: Sound) => void;
  onRemove: (sound: Sound) => void;
}): React.JSX.Element {
  const rename = useInlineRename(sound.id, inline?.renames ?? NO_RENAMES);
  const saved = soundSaved(sound);

  return (
    <MenuRow
      thing={sound.name}
      // Note that a sound still being added stands under an id the host minted, so nothing that names it by its id is offered until the service has kept it.
      actions={
        saved
          ? [
              {
                label: SOUND_WORDS.RENAME,
                icon: <GLYPH.RENAME />,
                onSelect: () => onRename(sound),
              },
              {
                label: SOUND_WORDS.DELETE,
                icon: <TrashIcon />,
                danger: true,
                onSelect: () => onRemove(sound),
              },
            ]
          : []
      }
      row={{
        leading: <PlaySound sound={sound} />,
        label: (
          <ReplayMask>
            {inline === undefined ? (
              sound.name
            ) : (
              <RenamableName
                value={rename.asked ?? sound.name}
                label={SOUND_WORDS.NAME_LABEL}
                editing={rename.editing || inline.opened === sound.id}
                onBegin={saved ? () => onRename(sound) : undefined}
                maxLength={SOUND_CLIP_BOUNDS.MAX_NAME_CHARS}
                onEnd={({ value }) => {
                  inline.onEnded();
                  rename.end(value);
                }}
              />
            )}
          </ReplayMask>
        ),
      }}
    />
  );
}

/** Your sounds: each of the account's own sounds, led by its Play, whose ⋯ renames or removes it. */
function SoundList({
  sounds,
  inline,
  onRename,
  onRemove,
}: {
  sounds: readonly Sound[];
  inline: InlineSoundRename | undefined;
  onRename: (sound: Sound) => void;
  onRemove: (sound: Sound) => void;
}): React.JSX.Element {
  return (
    <SettingsSection {...settingsSectionHead(SECTION.YOUR_SOUNDS)}>
      {sounds.map((sound) => (
        <SoundRow
          key={sound.id}
          sound={sound}
          inline={inline}
          onRename={onRename}
          onRemove={onRemove}
        />
      ))}
    </SettingsSection>
  );
}

/** The account's own sounds as the Notifications section draws them, by the setting each of its two sounds is stored as. */
export interface YourSounds {
  readonly menus: (field: AppSettingField) => ChoiceMenu | undefined;
  readonly upload: (field: AppSettingField) => React.ReactNode;
  /** Your sounds, under the section, while the account keeps any. */
  readonly list: React.ReactNode;
  /** What stands apart from any row: the file picker and the dialogs. */
  readonly drawn: React.ReactNode;
}

export function useYourSounds(view: SettingsRowsInput): YourSounds {
  const sounds = useAccountPreferences().data?.sounds;
  const [refusals, setRefusals] = useState<Partial<Record<SoundClipSlot, string>>>({});
  const target = useRef<SoundClipSlot>(SOUND_CLIP_SLOT.FINISH);

  const refuse = (slot: SoundClipSlot, words: string | undefined) =>
    setRefusals((was) => ({ ...was, [slot]: words }));

  const naming = useNameDialog(
    (slot, sound, bytes) => {
      clipLoaded(slot, sound.sha256, bytes).catch(() => undefined);
      slots[slot].choose(sound.id);
    },
    (slot) => refuse(slot, SOUND_WORDS.NOT_ADDED),
  );

  const picker = useFilePicker({
    accept: CLIP_ACCEPT,
    onFiles: ([picked]) => {
      if (picked === undefined) return;
      const slot = target.current;
      clipOfFile(picked).then(
        (read) => {
          if ("refusal" in read) refuse(slot, read.refusal);
          else naming.ask({ slot, read }, soundNameOfFile(picked));
        },
        () => refuse(slot, SOUND_WORDS.NOT_ADDED),
      );
    },
  });

  const add = (slot: SoundClipSlot) => {
    target.current = slot;
    refuse(slot, undefined);
    picker.open();
  };

  // Note that under Unified surfaces a sound is renamed in place on its row in Your sounds, as every other name is, and a refusal reopens the field over the name asked.
  const unified = useQuery({ ...appStateQuery, select: SELECT_UNIFIED_ANYWHERE }).data === true;
  const renaming = useMutation(pressMutation(ACT_KIND.SOUND_RENAME));
  const [opened, setOpened] = useState<string>();

  const renames = renameWrite(renaming, {
    ask: (id, name) => ({ id, name }),
    asked: ({ id, name }) => ({ subjectId: id, name }),
    refused: (answer) => "failure" in answer,
    onRefused: (answer) => {
      // Note that a call that failed outright is said by the press's own toast.
      if (answer !== undefined) toastRefused(SOUND_WORDS.NOT_RENAMED, answer);
    },
  });

  const inline: InlineSoundRename | undefined = unified
    ? { renames, opened, onEnded: () => setOpened(undefined) }
    : undefined;

  // Note that these are hoisted, since the remove's confirm is held below the rows that offer it.
  const manage: SoundManage = { rename: askRename, remove: askRemove };

  function askRename(sound: Sound) {
    if (!unified) return naming.ask({ sound }, sound.name);
    renames.reset();
    setOpened(sound.id);
  }

  function askRemove(sound: Sound) {
    setRemoving(sound);
    remove.ask();
  }

  const finish = useSlot(
    SOUND_CLIP_SLOT.FINISH,
    view,
    sounds,
    add,
    manage,
    refusals[SOUND_CLIP_SLOT.FINISH],
  );

  const ask = useSlot(
    SOUND_CLIP_SLOT.ASK,
    view,
    sounds,
    add,
    manage,
    refusals[SOUND_CLIP_SLOT.ASK],
  );

  const slots = { [SOUND_CLIP_SLOT.FINISH]: finish, [SOUND_CLIP_SLOT.ASK]: ask } as const;

  const [removing, setRemoving] = useState<Sound>();
  const removal = useMutation(actMutation(ACT_KIND.SOUND_REMOVE));

  const removeAct = useConfirmAct(removal, {
    send: () => {
      const sound = removing;

      if (sound === undefined) return Promise.resolve();

      return removal.mutateAsync({ id: sound.id }).then((answer) => {
        if ("failure" in answer) return;
        finish.forget(sound.id);
        ask.forget(sound.id);
      });
    },
    answered: (answer) =>
      "failure" in answer
        ? { status: ACTION_RESULT_STATUS.REJECTED, reason: SOUND_WORDS.NOT_REMOVED }
        : ANSWER_ACCEPTED,
    failed: refusedWith,
  });

  const remove = useConfirmDialog(
    { subject: removing !== undefined, surfaceOpen: true },
    removeAct,
    confirmFailure(FAILURE_SURFACE.SOUND_CLIP_WRITE),
  );

  const list = sounds?.list ?? [];

  return {
    menus: (field) => {
      const slot = slotOf(field);

      return slot === undefined ? undefined : slots[slot].menu;
    },
    upload: (field) => {
      const slot = slotOf(field);

      return slot === undefined ? undefined : slots[slot].upload;
    },
    list:
      list.length === 0 ? null : (
        <SoundList sounds={list} inline={inline} onRename={askRename} onRemove={askRemove} />
      ),
    drawn: (
      <>
        {picker.input}
        {naming.dialog}
        <ConfirmDialog
          open
          confirm={remove}
          question={{
            title: SOUND_WORDS.DELETE_TITLE,
            replayUnmasked: true,
            body: SOUND_WORDS.DELETE_BODY,
            verb: SOUND_WORDS.DELETE_VERB,
            running: SOUND_WORDS.DELETING,
            loss: CONFIRM_LOSS.IRREVERSIBLE,
          }}
        />
      </>
    ),
  };
}
