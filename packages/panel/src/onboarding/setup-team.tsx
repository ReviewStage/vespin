import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { NEW_WORKSPACE_WORDS } from "@repo/features/workspace-settings-words";
import { WORKSPACE_BOUNDS } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { heldValue } from "@repo/host/held-read";
import { useRead, workspaceInvitationsQuery } from "@repo/host/react";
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
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { rejectionWords, useAsyncAction } from "@repo/ui/use-async-action";
import { useMutation } from "@tanstack/react-query";
import { type Ref, useEffect, useRef, useState } from "react";
import { actMutation } from "../act-mutations.js";
import { refusedShown } from "../failure-report.js";
import { type Invitees, useInvitees, useSignedIn } from "../invitees.js";
import { replayMaskedError } from "../settings/marks.js";
import { useWorkspacePhotoPick } from "../workspace-photo.js";

export interface TeamFields {
  readonly name: string;
  readonly onName: (name: string) => void;
  readonly invitees: Invitees;
  readonly photo: string | undefined;
  readonly picker: FilePicker;
  readonly onRemovePhoto: (() => void) | undefined;
  readonly refusal: string | undefined;
  readonly create: () => void;
}

export interface TeamFormState extends TeamFields {
  readonly busy: boolean;
  readonly ready: boolean;
  readonly label: string;
  readonly busyLabel: string;
}

export interface TeamMade {
  readonly id: string;
  readonly name: string | undefined;
}

const PRESS = {
  CREATE: "create",
  SAVE: "save",
} as const;

type Press = (typeof PRESS)[keyof typeof PRESS];

const PRESS_WORDS = {
  [PRESS.CREATE]: { label: "Create", busy: "Creating" },
  [PRESS.SAVE]: { label: "Save", busy: "Saving" },
} as const satisfies Record<Press, { label: string; busy: string }>;

function pressWords(made: boolean, changed: boolean): string {
  if (!made) return PRESS_WORDS[PRESS.CREATE].label;

  return changed ? PRESS_WORDS[PRESS.SAVE].label : "Continue";
}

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
  const [pressed, setPressed] = useState<Press | undefined>(undefined);
  const creating = useAsyncAction(rejectionWords);
  const removing = useAsyncAction(rejectionWords);
  const [pickRefusal, setPickRefusal] = useState<string | undefined>(undefined);
  const busy = creating.running;
  const pressing = busy ? pressed : undefined;
  const refusal = removing.refusal ?? creating.refusal ?? pickRefusal;
  const [setPhoto, setSetPhoto] = useState<string | undefined>(undefined);
  const invitations = heldValue(useRead(workspaceInvitationsQuery(made?.id)));
  const invited = invitations?.map((one) => one.email);
  const invitees = useInvitees(signedIn?.email, invited);

  const { photo, reading, picker, clear } = useWorkspacePhotoPick((picked) => {
    setPickRefusal(picked);
    creating.clear();
    removing.clear();
  });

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

  const write = async (workspaceId: string, emails: readonly string[]) => {
    const refused: string[] = [];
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
    const { pending } = invitees.commit();

    if (made !== undefined && !renamed && !newPhoto && pending.length === 0) {
      onDone([]);

      return;
    }

    setPressed(made === undefined ? PRESS.CREATE : PRESS.SAVE);
    setPickRefusal(undefined);
    removing.clear();

    const save = async () => {
      let workspaceId = made?.id;

      if (workspaceId === undefined) {
        workspaceId = (await createWorkspace({ name: trimmed })).id;
        onCreated(workspaceId);
      } else if (renamed) {
        await renameWorkspace({ workspaceId, name: trimmed });
      }

      return write(workspaceId, pending);
    };

    void creating.run(() =>
      save().catch((why: Error) => {
        onDone([rejectionWords(why)]);
        throw why;
      }),
    );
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
          <ReplayPrivate>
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
          </ReplayPrivate>
        )}
      </FormField>
      <ErrorLine
        level={ANNOUNCE.ALERT}
        error={replayMaskedError(refusedShown(form.refusal, FAILURE_SURFACE.WORKSPACE_CREATE))}
      />
    </Stack>
  );
}
