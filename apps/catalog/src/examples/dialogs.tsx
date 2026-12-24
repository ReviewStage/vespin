import {
  MANAGER_TEMPLATE_DRAFT,
  MANAGER_TEMPLATES,
  type ManagerTemplate,
} from "@repo/features/manager-templates";
import {
  BUTTON_VARIANT,
  Button,
  CHOICE_DENSITY,
  CHOICE_LOOK,
  ChoiceList,
  type ChoiceOption,
  CloseIcon,
  DIALOG_SIZE,
  DIALOG_TONE,
  DISCLOSURE_BODY,
  Dialog,
  DialogActions,
  DialogCard,
  DialogColumns,
  Disclosure,
  DisclosureBody,
  DisclosureSummary,
  FormField,
  IconButton,
  ImageIcon,
  Inline,
  ProductMark,
  Stack,
  TEXT_ELEMENT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  TextArea,
  TextField,
} from "@repo/ui";
import { MANAGER_FACE_SIZE, ManagerFace, ManagerFaceNewSeat } from "@repo/ui/manager-face";
import { useId, useRef, useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

interface DialogBody {
  open: boolean;
  onClose: () => void;
}

function NameDialog({ open, onClose }: DialogBody): React.JSX.Element {
  const [name, setName] = useState("Chime");
  const field = useRef<HTMLInputElement | null>(null);

  return (
    <Dialog
      open={open}
      title="Name this sound"
      initialFocus={field}
      onDismiss={onClose}
      actions={
        <DialogActions
          onCancel={onClose}
          act={{
            verb: "Save",
            tone: DIALOG_TONE.PRIMARY,
            running: "Saving",
            disabled: name.trim() === "",
            onPress: onClose,
          }}
        />
      }
    >
      <FormField label="Name">
        {(entry) => (
          <TextField ref={field} field={entry} value={name} onChange={setName} onEnter={onClose} />
        )}
      </FormField>
    </Dialog>
  );
}

function NoteDialog({ open, onClose }: DialogBody): React.JSX.Element {
  const [note, setNote] = useState("");
  const [dropping, setDropping] = useState(false);
  const field = useRef<HTMLTextAreaElement | null>(null);

  return (
    <Dialog
      open={open}
      size={DIALOG_SIZE.WIDE}
      title="Send feedback"
      holding={note.trim() !== ""}
      initialFocus={field}
      onDismiss={onClose}
      dropping={dropping}
      dropTarget={{
        onDragOver: (event) => {
          event.preventDefault();
          setDropping(true);
        },
        onDragLeave: (event) => {
          if (event.relatedTarget === null) setDropping(false);
        },
        onDrop: (event) => {
          event.preventDefault();
          setDropping(false);
        },
      }}
      actionsStart={<IconButton icon={<ImageIcon />} label="Attach screenshot" />}
      actions={
        <>
          <Button variant={BUTTON_VARIANT.OUTLINE} onClick={onClose}>
            Cancel
          </Button>
          <Button variant={BUTTON_VARIANT.PRIMARY} disabled={note.trim() === ""} onClick={onClose}>
            Send
          </Button>
        </>
      }
    >
      <TextArea
        ref={field}
        label="Feedback"
        placeholder="What happened, and what did you expect?"
        value={note}
        onChange={setNote}
        rows={5}
        grow
      />
    </Dialog>
  );
}

function ComposerDialog({ open, onClose }: DialogBody): React.JSX.Element {
  const [words, setWords] = useState("");
  const field = useRef<HTMLTextAreaElement | null>(null);

  return (
    <Dialog
      open={open}
      size={DIALOG_SIZE.COMPOSER}
      title="New task"
      holding={words.trim() !== ""}
      initialFocus={field}
      onDismiss={onClose}
      actionsStart={<IconButton icon={<ImageIcon />} label="Attach files" />}
      actions={
        <Button variant={BUTTON_VARIANT.PRIMARY} disabled={words.trim() === ""} onClick={onClose}>
          Start
        </Button>
      }
    >
      <TextArea
        ref={field}
        label="Task"
        placeholder="Describe the task"
        value={words}
        onChange={setWords}
        rows={5}
        grow
      />
    </Dialog>
  );
}

function PageSheetDialog({ open, onClose }: DialogBody): React.JSX.Element {
  const [words, setWords] = useState("");
  const field = useRef<HTMLTextAreaElement | null>(null);

  return (
    <Dialog
      open={open}
      size={DIALOG_SIZE.PAGE_SHEET}
      title="New task"
      closeLabel="Close"
      initialFocus={field}
      onDismiss={onClose}
    >
      <TextArea
        ref={field}
        label="Task"
        placeholder="Describe the task"
        value={words}
        onChange={setWords}
        rows={3}
        grow
      />
    </Dialog>
  );
}

const SCRATCH = "scratch";

type StartFrom = typeof SCRATCH | ManagerTemplate;

const START_OPTIONS: readonly ChoiceOption<StartFrom>[] = [
  {
    value: SCRATCH,
    label: "Start from scratch",
    mark: <ManagerFaceNewSeat size={MANAGER_FACE_SIZE.MESSAGE} />,
  },
  ...MANAGER_TEMPLATES.map((template) => {
    const draft = MANAGER_TEMPLATE_DRAFT[template];

    return {
      value: template,
      label: draft.name,
      mark: <ManagerFace face={draft.face} size={MANAGER_FACE_SIZE.MESSAGE} />,
      below: (
        <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
          {draft.charter}
        </Text>
      ),
    };
  }),
];

function SplitDialog({ open, onClose }: DialogBody): React.JSX.Element {
  const [from, setFrom] = useState<StartFrom>(SCRATCH);
  const [name, setName] = useState("");
  const [machine, setMachine] = useState("Cloud");
  const [notes, setNotes] = useState("");
  const field = useRef<HTMLInputElement | null>(null);

  const startFrom = (next: StartFrom | undefined) => {
    const picked = next ?? SCRATCH;
    setFrom(picked);
    setName(picked === SCRATCH ? "" : MANAGER_TEMPLATE_DRAFT[picked].name);
  };

  return (
    <Dialog
      open={open}
      size={DIALOG_SIZE.SPLIT}
      title="New Manager"
      subtitle="Start from scratch or a template."
      initialFocus={field}
      onDismiss={onClose}
      actions={
        <DialogActions
          onCancel={onClose}
          act={{
            verb: "Create",
            tone: DIALOG_TONE.PRIMARY,
            running: "Creating",
            disabled: name.trim() === "",
            onPress: onClose,
          }}
        />
      }
    >
      <DialogColumns
        start={
          <ChoiceList<StartFrom>
            legend="Start from"
            look={CHOICE_LOOK.ROWS}
            density={CHOICE_DENSITY.COMPACT}
            value={[from]}
            options={START_OPTIONS}
            onChange={([next]) => startFrom(next)}
          />
        }
        end={
          <>
            <FormField
              label="Name"
              description={name.trim() === "" ? "Give it a name to create it." : undefined}
            >
              {(entry) => (
                <TextField
                  ref={field}
                  field={entry}
                  placeholder="Name your Manager"
                  value={name}
                  onChange={setName}
                />
              )}
            </FormField>
            <Disclosure>
              <DisclosureSummary>Advanced</DisclosureSummary>
              <DisclosureBody inset={DISCLOSURE_BODY.FLUSH}>
                <Stack>
                  <FormField label="Machine">
                    {(entry) => <TextField field={entry} value={machine} onChange={setMachine} />}
                  </FormField>
                  <TextArea label="Notes" value={notes} onChange={setNotes} rows={8} />
                </Stack>
              </DisclosureBody>
            </Disclosure>
          </>
        }
      />
    </Dialog>
  );
}

function PictureDialog({ open, onClose }: DialogBody): React.JSX.Element {
  const titleId = useId();

  return (
    <Dialog open={open} size={DIALOG_SIZE.MEDIA} labelledBy={titleId} onDismiss={onClose}>
      <div className="catalog-media-bar">
        <Text variant={TEXT_VARIANT.LABEL} as={TEXT_ELEMENT.H2} id={titleId}>
          product-mark.svg
        </Text>
        <IconButton icon={<CloseIcon />} label="Close" onClick={onClose} />
      </div>
      <div className="catalog-media-picture">
        <ProductMark />
      </div>
    </Dialog>
  );
}

function WindowPictureDialog({ open, onClose }: DialogBody): React.JSX.Element {
  const titleId = useId();

  return (
    <Dialog open={open} size={DIALOG_SIZE.WINDOW} labelledBy={titleId} onDismiss={onClose}>
      <DialogCard>
        <div className="catalog-media-bar">
          <Text variant={TEXT_VARIANT.LABEL} as={TEXT_ELEMENT.H2} id={titleId}>
            product-mark.svg
          </Text>
          <IconButton icon={<CloseIcon />} label="Close" onClick={onClose} />
        </div>
        <div className="catalog-window-picture">
          <ProductMark />
        </div>
      </DialogCard>
    </Dialog>
  );
}

function Opener({
  label,
  Body,
}: {
  label: string;
  Body: (props: DialogBody) => React.JSX.Element;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [openings, setOpenings] = useState(0);

  const show = () => {
    setOpen(true);
    setOpenings((count) => count + 1);
  };

  return (
    <>
      <Button variant={BUTTON_VARIANT.OUTLINE} aria-haspopup="dialog" onClick={show}>
        {label}
      </Button>
      <Body key={openings} open={open} onClose={() => setOpen(false)} />
    </>
  );
}

function Dialogs(): React.JSX.Element {
  return (
    <CatalogSection id="dialog-states" title="Dialogs">
      <Inline>
        <Opener label="Name a sound…" Body={NameDialog} />
        <Opener label="Send feedback…" Body={NoteDialog} />
        <Opener label="New task…" Body={ComposerDialog} />
        <Opener label="New task as a sheet…" Body={PageSheetDialog} />
        <Opener label="New Manager in two columns…" Body={SplitDialog} />
        <Opener label="Open picture…" Body={PictureDialog} />
        <Opener label="Open picture large…" Body={WindowPictureDialog} />
      </Inline>
    </CatalogSection>
  );
}

export const DIALOGS_EXAMPLE: Example = {
  id: "dialogs",
  title: "Dialog",
  Render: Dialogs,
};
