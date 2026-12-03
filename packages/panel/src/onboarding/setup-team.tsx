import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { NEW_WORKSPACE_WORDS } from "@repo/features/workspace-settings-words";
import { WORKSPACE_BOUNDS } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import {
  ANNOUNCE,
  EmailChipsField,
  ErrorLine,
  type FilePicker,
  Fill,
  FormField,
  GAP,
  Inline,
  PhotoPick,
  Stack,
  TextField,
} from "@repo/ui";
import type { ShownError } from "@repo/ui/reported-failure";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { rejectionWords, useAsyncAction } from "@repo/ui/use-async-action";
import { useMutation, useQuery } from "@tanstack/react-query";
import { type Ref, useEffect, useRef, useState } from "react";
import { actMutation } from "../act-mutations.js";
import { refusedShown } from "../failure-report.js";
import { type Invitees, useInvitees, useSignedIn } from "../invitees.js";
import { workspaceInvitationsQuery } from "../live-reads.js";
import { replayMaskedError } from "../settings/marks.js";
import { useWorkspacePhotoPick } from "../workspace-photo.js";

/**
 * setup-team.tsx -- setup's team step: the team's workspace named, its photo picked, and the team invited, made at once on Create in the step's foot, and changed there once it stands.
 *
 * The workspace is made first, then its photo set and each address invited
 * as a member, each chip ticking from on its way to sent as its invitation
 * lands. A photo or an invitation refused does not undo the workspace: a
 * refused address stays marked with why, and the step stays to say so
 * rather than going on. Once the workspace stands, the step coming back
 * holds it as it stands: its name and photo may be changed and more people
 * invited, which Save writes, and with nothing changed the press goes on.
 * Its invitations still pending stand among the chips as sent, read from
 * the service, so the step coming back after a reload still shows them.
 */

/** What the team's fields draw from, in setup's team step and New workspace's card alike. */
export interface TeamFields {
  readonly name: string;
  readonly onName: (name: string) => void;
  readonly invitees: Invitees;
  readonly photo: string | undefined;
  readonly picker: FilePicker;
  /** Lets the photo picked go, offered from its tile while one stands. */
  readonly onRemovePhoto: (() => void) | undefined;
  /** What was refused, said under the fields, while something was. */
  readonly refusal: string | undefined;
  /** Enter in the name: the form's way on. */
  readonly create: () => void;
}

/** The team step's form as it stands, and the press its step's foot draws. */
export interface TeamFormState extends TeamFields {
  /** Whether the press is out: the workspace, its photo, and its invitations going. */
  readonly busy: boolean;
  /** Whether a name is typed and no photo is still being read, which the press needs. */
  readonly ready: boolean;
  /** The press's words: what it will do. */
  readonly label: string;
  /** The words the press says while it is out. */
  readonly busyLabel: string;
}

/** The workspace the step made, by its id and, once the list holds it, its name. */
export interface TeamMade {
  readonly id: string;
  readonly name: string | undefined;
}

/** What a press writes: the workspace made, or the one made changed. */
const PRESS = {
  CREATE: "create",
  SAVE: "save",
} as const;

type Press = (typeof PRESS)[keyof typeof PRESS];

/** Each press's words, at rest and while it is out. */
const PRESS_WORDS = {
  [PRESS.CREATE]: { label: "Create", busy: "Creating" },
  [PRESS.SAVE]: { label: "Save", busy: "Saving" },
} as const satisfies Record<Press, { label: string; busy: string }>;

/** The press's words for what it will write: a workspace made, one changed, or nothing but going on. */
function pressWords(made: boolean, changed: boolean): string {
  if (!made) return PRESS_WORDS[PRESS.CREATE].label;

  return changed ? PRESS_WORDS[PRESS.SAVE].label : "Continue";
}

/**
 * The team step's form. `made` is the workspace the step made, if it has;
 * `onCreated` hears the workspace made, by its id, the moment it is made,
 * so a reload while its photo and invitations go out does not make it
 * again; `onDone` hears, once every write has gone, what was refused, and
 * is heard with nothing refused at once where nothing was changed. Note
 * that the form's state is held here rather than in `TeamForm`, because the
 * press stands in the step's foot, outside the form.
 */
export function useTeamForm({
  made,
  onCreated,
  onDone,
}: {
  made: TeamMade | undefined;
  onCreated: (workspaceId: string) => void;
  onDone: (refused: readonly string[]) => void;
}): TeamFormState {
  const { mutateAsync: createWorkspace } = useMutation(actMutation(ACT_KIND.WORKSPACE_CREATE));
  const { mutateAsync: renameWorkspace } = useMutation(actMutation(ACT_KIND.WORKSPACE_RENAME));
  const { mutateAsync: setWorkspacePhoto } = useMutation(actMutation(ACT_KIND.WORKSPACE_PHOTO_SET));
  const signedIn = useSignedIn();
  const [name, setName] = useState(made?.name ?? "");
  const named = useRef(made?.name !== undefined);
  // Note that a press out keeps the words it was pressed under, because the workspace it makes stands before its invitations have gone.
  const [pressed, setPressed] = useState<Press | undefined>(undefined);
  // Note that each of the step's writes holds its own refusal, and the form says the newest: a removal's, a create's, or a pick's.
  const creating = useAsyncAction(rejectionWords);
  const removing = useAsyncAction(rejectionWords);
  const [pickRefusal, setPickRefusal] = useState<string | undefined>(undefined);
  const busy = creating.running;
  const pressing = busy ? pressed : undefined;
  const refusal = removing.refusal ?? creating.refusal ?? pickRefusal;
  const [setPhoto, setSetPhoto] = useState<string | undefined>(undefined);
  // Note that the workspace made already holds its invitations, so the step coming back after a reload shows them as sent.
  const invitations = useQuery(workspaceInvitationsQuery(made?.id)).data;
  const invited = invitations?.map((one) => one.email);
  const invitees = useInvitees(signedIn?.email, invited);

  const { photo, reading, picker, clear } = useWorkspacePhotoPick((picked) => {
    setPickRefusal(picked);
    creating.clear();
    removing.clear();
  });

  // Note that a workspace made before a reload is named once the list holds it, unless something was typed meanwhile.
  useEffect(() => {
    if (made?.name === undefined || named.current) return;
    named.current = true;
    setName(made.name);
  }, [made?.name]);
  const trimmed = name.trim();
  const renamed = made !== undefined && made.name !== undefined && trimmed !== made.name;
  const newPhoto = photo !== undefined && photo !== setPhoto;
  const changed = renamed || newPhoto || invitees.pending.length > 0;
  const ready = trimmed !== "" && !reading;

  // Note that the photo and the invitations follow the name, and one refused leaves the rest standing.
  const write = async (workspaceId: string, emails: readonly string[]) => {
    const refused: string[] = [];
    // Note that a refused photo is said under the fields, as a refused address is beside its chip.
    let photoRefusal: string | undefined;

    if (newPhoto) {
      await setWorkspacePhoto({ workspaceId, photo }).then(
        () => setSetPhoto(photo),
        (why: Error) => {
          refused.push(why.message);
          photoRefusal = why.message;
        },
      );
    }

    refused.push(...(await invitees.send(workspaceId, emails)));
    onDone(refused);

    return photoRefusal;
  };

  const create = () => {
    if (!ready || busy) return;
    // Note that an address typed and never ended is read as the press lands, and one typed wrong is left unsent, its chip saying why.
    const { pending } = invitees.commit();

    if (made !== undefined && !renamed && !newPhoto && pending.length === 0) {
      onDone([]);

      return;
    }

    setPressed(made === undefined ? PRESS.CREATE : PRESS.SAVE);
    setPickRefusal(undefined);
    removing.clear();
    void creating.run(async () => {
      let workspaceId = made?.id;

      if (workspaceId === undefined) {
        workspaceId = (await createWorkspace({ name: trimmed })).id;
        onCreated(workspaceId);
      } else if (renamed) {
        await renameWorkspace({ workspaceId, name: trimmed });
      }

      return write(workspaceId, pending);
    });
  };

  return {
    name,
    onName: (typed) => {
      named.current = true;
      setName(typed);
    },
    invitees,
    photo,
    picker,
    // Note that a photo already set on the workspace made is taken off it, and one only picked is let go.
    onRemovePhoto:
      photo === undefined
        ? undefined
        : () => {
            clear();

            if (made === undefined || setPhoto === undefined) return;
            void removing.run(() =>
              setWorkspacePhoto({ workspaceId: made.id, photo: null }).then(() =>
                setSetPhoto(undefined),
              ),
            );
          },
    busy,
    refusal,
    ready,
    label:
      pressing === undefined
        ? pressWords(made !== undefined, changed)
        : PRESS_WORDS[pressing].label,
    busyLabel: PRESS_WORDS[pressing ?? (made === undefined ? PRESS.CREATE : PRESS.SAVE)].busy,
    create,
  };
}

/**
 * The team's fields: the workspace's tile and its name in one row, the tile
 * itself the press that picks its photo (`PhotoPick`), as Settings ›
 * Workspace draws it too, then who to invite, as setup's team step and New
 * workspace both draw them. A card that lands focus in the name hands its
 * `nameRef`, one that says a refusal of the name on its field hands
 * `nameError`, and `disabled` stills every field while the workspace is
 * being made.
 */
export function TeamForm({
  form,
  nameRef,
  nameError,
  disabled = false,
}: {
  form: TeamFields;
  nameRef?: Ref<HTMLInputElement> | undefined;
  nameError?: ShownError | undefined;
  disabled?: boolean | undefined;
}): React.JSX.Element {
  return (
    <Stack gap={GAP.FIELD}>
      <FormField label={NEW_WORKSPACE_WORDS.NAME} error={nameError}>
        {(control) => (
          <Inline wrap={false}>
            <PhotoPick
              name={form.name}
              unnamed="Team"
              photo={form.photo}
              picker={form.picker}
              onRemove={form.onRemovePhoto}
              disabled={disabled}
            />
            <Fill>
              <TextField
                ref={nameRef}
                field={control}
                value={form.name}
                placeholder={NEW_WORKSPACE_WORDS.NAME}
                spellCheck={false}
                maxLength={WORKSPACE_BOUNDS.MAX_NAME_CHARS}
                disabled={disabled}
                onChange={form.onName}
                onEnter={form.create}
              />
            </Fill>
          </Inline>
        )}
      </FormField>
      <FormField label={NEW_WORKSPACE_WORDS.INVITE} optional>
        {(control) => (
          <ReplayMask>
            <EmailChipsField
              field={control}
              chips={form.invitees.chips}
              typed={form.invitees.typed}
              onTyped={form.invitees.onTyped}
              placeholder="name@example.com"
              disabled={disabled}
              onAdd={form.invitees.add}
              onRemove={form.invitees.remove}
              onSubmit={form.create}
            />
          </ReplayMask>
        )}
      </FormField>
      <ErrorLine
        level={ANNOUNCE.ALERT}
        error={replayMaskedError(refusedShown(form.refusal, FAILURE_SURFACE.WORKSPACE_CREATE))}
      />
    </Stack>
  );
}
