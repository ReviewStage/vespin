import { isUploadedAttachment, type UploadedAttachment } from "@repo/features/agent-wire";
import { ATTACHMENT_REFUSAL } from "@repo/features/attachment-bounds";
import { fileMarker, fileMarkers, writtenMarkers } from "@repo/features/file-marker";
import { FAILURE_CONDITION, FAILURE_SURFACE } from "@repo/features/shown-failure";
import { pasteCutWords } from "@repo/features/words";
import {
  COMPOSER_LOOK,
  ComposerBody,
  ComposerFoot,
  ComposerFootNote,
  ComposerFrame,
  type ComposerLook,
  type ComposerNote,
  type ComposerSend,
  type ComposerStop,
  cn,
  MicrophoneIcon,
  MoreButton,
  moreLabel,
  PlusIcon,
  riseAboveEnd,
  UnopenedComposerField,
  useMenu,
} from "@repo/ui";
import { UNREPORTED } from "@repo/ui/reported-failure";
import { useQuery } from "@tanstack/react-query";
import {
  type ComponentProps,
  type HTMLAttributes,
  type ReactNode,
  type RefObject,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { PromptInput, submitPromptInput } from "../ai-elements/prompt-input.js";
import { useSideBundles } from "../bundle-loader.js";
import { copyPictureWithWordsThroughShell } from "../copy-feedback.js";
import {
  COMPOSER_INPUT,
  type ComposerEditorHandle,
  type DescriptionEditorModule,
} from "../description-editor/contract.js";
import { ActionMenu, type MenuEntry } from "../desktop/action-menu.js";
import { failureShown, unreadShown } from "../failure-report.js";
import type { KeystrokeSpanName } from "../panel-spans.js";
import { useSteadyDoor, useSteadyDoors } from "../steady-door.js";
import {
  type AttachedFiles,
  type AttachedFilesOptions,
  type FileUploader,
  useAttachedFiles,
} from "../use-attached-files.js";
import {
  ATTACH_FILES,
  AttachFilesButton,
  type AttachPicker,
  attachmentRow,
} from "./attach-files-button.js";
import { attachmentChips } from "./attached-file-chips.js";
import { type BoxWords, useWordsOf } from "./box-words.js";
import { ComposerField, type ComposerFieldFiles } from "./composer-field.js";
import { type ComposerPickers, useComposerPickers } from "./composer-pickers.js";
import { DictateButton, DictationStrip } from "./dictation-strip.js";
import { useWordFiles } from "./file-chips.js";
import { type HandedDrop, useHandedDrops } from "./handed-drops.js";
import { copiedFiles, linkedFiles } from "./pasted-files.js";
import type { DictationControl } from "./use-dictation.js";

const EDITOR_LOAD_FAILED = "The message box could not be loaded.";

const BOX_WORDS = {
  ADD: "Add files and more",
  DICTATE: "Dictate",
  MORE_THING: "Composer",
} as const;

const SAID = {
  FILE: "file",
  DICTATION: "dictation",
  CUT: "cut",
} as const;

type Said = (typeof SAID)[keyof typeof SAID];

const NO_KEYWORDS: readonly string[] = [];

const NO_ROWS: readonly MenuEntry[] = [];
const NO_OFFERS: readonly OverflowOffer[] = [];

export const FOLD_WIDTH = {
  TOOLS: 520,
  ACTIONS: 400,
  MODEL: 300,
} as const;

type FoldWidth = (typeof FOLD_WIDTH)[keyof typeof FOLD_WIDTH];

const FOLD_LINES = Object.values(FOLD_WIDTH).toSorted((a, b) => a - b);

export const OVERFLOW_PRESS = {
  ATTACH: "message-box-attach",
  CONTEXT: "agent-context-button",
  DICTATE: "dictate-button",
} as const;

type OverflowPress = (typeof OVERFLOW_PRESS)[keyof typeof OVERFLOW_PRESS];

interface OverflowOffer {
  readonly press: OverflowPress;
  readonly entries: readonly MenuEntry[];
}

type PickerOptions = Omit<
  Parameters<typeof useComposerPickers>[0],
  "editor" | "room" | "words" | "placeholder" | "keywords" | "onNote"
>;

interface MessageBoxOptions<Uploaded extends UploadedAttachment = never> extends PickerOptions {
  readonly draft: BoxWords;
  readonly setDraft: (text: string) => void;
  readonly placeholder: string;
  readonly suggestion?: string | undefined;
  readonly label: string;
  readonly maxLength: number;
  readonly onSubmit: () => void;
  readonly held?: boolean | undefined;
  readonly holder?: NoInfer<AttachedFilesOptions<Uploaded>["holder"]>;
  readonly upload?: FileUploader<Uploaded> | undefined;
  readonly takesFiles?: boolean | undefined;
  readonly keywords?: readonly string[] | undefined;
  readonly onKey?: ((event: KeyboardEvent) => boolean) | undefined;
  readonly enterWrites?: boolean | undefined;
  readonly takesFocus?: boolean | undefined;
  readonly focus?: boolean | undefined;
  readonly focusedByOwner?: boolean | undefined;
  readonly aria?: Readonly<Record<string, string | undefined>> | undefined;
  readonly keystrokeSpan?: KeystrokeSpanName | undefined;
  readonly pooledAs?: string | undefined;
  readonly takesDropsFor?: string | undefined;
  readonly frame?: RefObject<HTMLElement | null> | undefined;
}

interface Drawn<Uploaded extends UploadedAttachment> {
  readonly options: MessageBoxOptions<Uploaded>;
  readonly words: BoxWords;
  readonly inWords: BoxFiles;
  readonly module: DescriptionEditorModule | undefined;
  readonly pickers: ComposerPickers;
  readonly takesFocus: boolean;
  readonly say: (kind: Said, words: string | undefined) => void;
}

const DRAWN: unique symbol = Symbol("message-box drawn");

export interface MessageBoxControl<Uploaded extends UploadedAttachment = never> {
  readonly editor: RefObject<ComposerEditorHandle | undefined>;
  readonly room: RefObject<HTMLDivElement | null>;
  readonly frame: RefObject<HTMLElement | null>;
  readonly files: AttachedFiles<Uploaded>;
  readonly dictation: DictationControl;
  readonly dictating: boolean;
  readonly note: { readonly note: ComposerNote; readonly cut: boolean } | undefined;
  readonly quiet: () => void;
  readonly folds: (below: FoldWidth) => boolean;
  readonly handBack: (set: (open: boolean) => void) => (open: boolean) => void;
  readonly take: (drop: HandedDrop) => boolean;
  readonly takes: boolean;
  readonly [DRAWN]: Drawn<Uploaded>;
}

function hiddenPresses(
  card: HTMLElement | null,
  offers: readonly OverflowOffer[],
): readonly OverflowPress[] {
  if (card === null) return [];

  return offers.flatMap(({ press }) => {
    const element = card.querySelector(`.${press}`);

    return element !== null && getComputedStyle(element).display === "none" ? [press] : [];
  });
}

function useFootFold(card: RefObject<HTMLElement | null>): FoldWidth | undefined {
  const [under, setUnder] = useState<FoldWidth | undefined>(undefined);
  useEffect(() => {
    const form = card.current;

    if (form === null) return undefined;

    const measure = () => {
      const style = getComputedStyle(form);

      const inner =
        form.clientWidth -
        Number.parseFloat(style.paddingLeft) -
        Number.parseFloat(style.paddingRight);

      setUnder(inner > 0 ? FOLD_LINES.find((line) => inner < line) : undefined);
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(form);

    return () => observer.disconnect();
  }, [card]);

  return under;
}

function ownNote(
  said: { readonly said: Said; readonly words: string } | undefined,
  unloaded: boolean,
  retry: () => void,
): MessageBoxControl["note"] {
  if (said !== undefined) {
    return {
      cut: said.said === SAID.CUT,
      note: {
        words: said.words,
        failure:
          said.said === SAID.DICTATION
            ? failureShown({
                surface: FAILURE_SURFACE.DICTATION,
                cause: FAILURE_CONDITION.REFUSED,
                refused: true,
              })
            : UNREPORTED.INPUT,
      },
    };
  }

  if (!unloaded) return undefined;

  return {
    cut: false,
    note: {
      words: EDITOR_LOAD_FAILED,
      failure: unreadShown(FAILURE_SURFACE.BUNDLE_LOAD),
      onRetry: retry,
    },
  };
}

function BoxMore({
  card,
  offers,
}: {
  card: RefObject<HTMLElement | null>;
  offers: readonly OverflowOffer[];
}): React.JSX.Element {
  const menu = useMenu(true);
  const [taken, setTaken] = useState<readonly OverflowPress[]>([]);
  const trigger = menu.trigger(riseAboveEnd);
  const standing = menu.open !== undefined;
  const { close } = menu;
  useEffect(() => {
    const box = card.current;

    if (!standing || box === null) return undefined;
    const width = box.getBoundingClientRect().width;

    const observer = new ResizeObserver(() => {
      if (box.getBoundingClientRect().width !== width) close(false);
    });

    observer.observe(box);

    return () => observer.disconnect();
  }, [standing, close, card]);

  const actions = offers
    .filter((offer) => taken.includes(offer.press))
    .flatMap((each) => each.entries);

  return (
    <>
      <span className="message-box-more hidden">
        <MoreButton
          thing={BOX_WORDS.MORE_THING}
          {...trigger}
          onClick={(event) => {
            setTaken(hiddenPresses(card.current, offers));
            trigger.onClick(event);
          }}
        />
      </span>
      {menu.drawn === undefined ? null : (
        <ActionMenu
          replayUnmasked
          label={moreLabel(BOX_WORDS.MORE_THING)}
          menu={menu.drawn}
          groups={[actions]}
          onClose={menu.close}
        />
      )}
    </>
  );
}

export function ComposerAttach({ children }: { children: ReactNode }): React.JSX.Element {
  return <span className={`${OVERFLOW_PRESS.ATTACH} flex`}>{children}</span>;
}

export function ComposerActions({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <div className="message-box-actions relative flex min-w-0 flex-initial items-center gap-tight-gap">
      {children}
    </div>
  );
}

interface BoxFiles {
  readonly field: ComposerFieldFiles | undefined;
  readonly viewer: ReactNode;
}

function markersOf(text: string): string {
  return fileMarkers(text)
    .map((marker) => fileMarker(marker.name))
    .join(" ");
}

function useBoxFiles<Uploaded extends UploadedAttachment>(
  takes: boolean,
  words: BoxWords,
  files: AttachedFiles<Uploaded>,
): BoxFiles {
  const { attachments } = files;
  const chips = attachmentChips(attachments);
  const markers = useWordsOf(words, (text) => (takes ? markersOf(text) : ""));
  const shown = useWordFiles(chips, markers);
  const names = useMemo(() => new Set(attachments.map((file) => file.name)), [attachments]);

  if (!takes) return { field: undefined, viewer: null };

  return {
    field: {
      names,
      chip: shown.chip,
      copies: {
        copied: (name) => {
          const file = files.known(name);

          return file === undefined || isUploadedAttachment(file) ? undefined : file;
        },
        pasted: (pasted) => files.adopt(copiedFiles(pasted)),
        linked: (pictures) => files.adopt(linkedFiles(pictures)),
        copiedAlone: (name, words) => {
          const file = files.known(name);

          if (
            file === undefined ||
            isUploadedAttachment(file) ||
            file.data === "" ||
            !file.mediaType.startsWith("image/")
          )
            return;
          const url = Promise.resolve(`data:${file.mediaType};base64,${file.data}`);
          copyPictureWithWordsThroughShell(words, url).catch(() => undefined);
        },
      },
    },
    viewer: shown.viewer,
  };
}

function useHeldChipped<Uploaded extends UploadedAttachment>(
  takes: boolean,
  editor: RefObject<ComposerEditorHandle | undefined>,
  words: BoxWords,
  files: AttachedFiles<Uploaded>,
  refuse: (words: string) => void,
  stands: readonly unknown[],
): void {
  const latest = useRef({ takes, words, files, refuse });
  latest.current = { takes, words, files, refuse };

  useEffect(() => {
    const { takes, words, files, refuse } = latest.current;
    const handle = editor.current;

    if (!takes || handle === undefined) return;
    const marked = new Set(writtenMarkers(words.get()).map((marker) => marker.name));
    const unmarked = files.now().filter((file) => !marked.has(file.name));

    if (unmarked.length === 0) return;

    if (handle.markEnd().insertFiles(unmarked.map((file) => file.name))) return;
    files.set(files.now().filter((file) => !unmarked.includes(file)));
    refuse(unmarked.map((file) => ATTACHMENT_REFUSAL.NO_ROOM(file.name)).join(" "));
  }, [editor, ...stands]);
}

function BoxFoot({
  words,
  limit,
  ...foot
}: Omit<ComponentProps<typeof ComposerFoot>, "counter"> & {
  words: BoxWords;
  limit: number;
}): React.JSX.Element {
  const length = useWordsOf(words, (text) => text.length);

  return <ComposerFoot {...foot} counter={{ length, limit }} />;
}

function takesSuggestion(event: KeyboardEvent): boolean {
  return (
    event.key === "Tab" &&
    !event.shiftKey &&
    !event.altKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.isComposing
  );
}

function BoxField<Uploaded extends UploadedAttachment>({
  box,
  onEnter,
}: {
  box: MessageBoxControl<Uploaded>;
  onEnter: () => void;
}): React.JSX.Element {
  const { options, words, module, pickers, takesFocus, say, inWords } = box[DRAWN];
  const { files } = box;
  const held = options.held === true;
  const takesFiles = options.takesFiles !== false;

  const suggestion =
    held || box.dictating || files.attachments.length > 0 ? undefined : options.suggestion;

  const accepted = (event: KeyboardEvent): boolean => {
    if (suggestion === undefined || !takesSuggestion(event)) return false;

    if (words.get() !== "" || files.now().length > 0) return false;

    if (pickers.field.aria["aria-expanded"] === "true") return false;
    box.editor.current?.replace(suggestion);

    return true;
  };

  return (
    <ComposerField
      keystrokeSpan={options.keystrokeSpan}
      owner={options.pooledAs}
      module={module}
      editor={box.editor}
      room={box.room}
      words={words}
      setDraft={(text) => {
        if (box.note?.cut === true) box.quiet();
        options.setDraft(text);
        files.follow(text);
      }}
      onPasteCut={() => say(SAID.CUT, pasteCutWords(options.maxLength))}
      placeholder={options.placeholder}
      suggestion={suggestion}
      label={options.label}
      input={
        held
          ? COMPOSER_INPUT.DISABLED
          : box.dictating
            ? COMPOSER_INPUT.READ_ONLY
            : COMPOSER_INPUT.EDITABLE
      }
      maxLength={options.maxLength}
      takesFocus={takesFocus}
      focus={options.focus}
      enterWrites={options.enterWrites === true}
      {...pickers.field}
      aria={{ ...pickers.field.aria, ...options.aria }}
      onKey={(event) =>
        pickers.field.onKey(event) || accepted(event) || options.onKey?.(event) === true
      }
      onEnter={onEnter}
      onPasteFiles={takesFiles ? files.paste : () => false}
      onPasteText={files.pasteText}
      files={inWords.field}
    />
  );
}

export function useMessageBox<Uploaded extends UploadedAttachment = never>(
  options: MessageBoxOptions<Uploaded>,
): MessageBoxControl<Uploaded> {
  const editor = useRef<ComposerEditorHandle | undefined>(undefined);
  const room = useRef<HTMLDivElement>(null);
  const ownFrame = useRef<HTMLElement>(null);
  const frame = options.frame ?? ownFrame;

  const [said, setSaid] = useState<{ readonly said: Said; readonly words: string } | undefined>(
    undefined,
  );

  const say = (kind: Said, words: string | undefined) =>
    setSaid(words === undefined ? undefined : { said: kind, words });

  const bundle = useQuery(useSideBundles().descriptionEditor);
  const [mountedFirst] = useState(bundle.data !== undefined);
  const takesFiles = options.takesFiles !== false;
  const words = options.draft;

  const files = useAttachedFiles<Uploaded>({
    holder: options.holder,
    upload: options.upload,
    held: options.held === true || !takesFiles,
    onRefusal: (words) => say(SAID.FILE, words),
    words: words.get(),
    inWords: takesFiles
      ? {
          place: () => {
            const mark = editor.current?.mark();

            return mark === undefined ? undefined : (names) => mark.insertFiles(names);
          },
          remove: (names) => editor.current?.removeFiles(names),
        }
      : undefined,
  });

  const inWords = useBoxFiles(takesFiles, words, files);
  useHeldChipped(takesFiles, editor, words, files, (refused) => say(SAID.FILE, refused), [
    bundle.data,
    options.pooledAs,
    files.attachments,
  ]);

  const take = (drop: HandedDrop) => {
    const handle = editor.current;

    if (handle === undefined || options.held === true || !takesFiles) return false;
    files.attach(drop.files);

    if (drop.words !== undefined && !files.pasteText(drop.words)) {
      const before = words.get();
      const gap = before === "" || /\s$/u.test(before) ? "" : " ";
      const fits = before.length + gap.length + drop.words.length <= options.maxLength;

      if (!handle.markEnd().insert(drop.words) || !fits) {
        say(SAID.CUT, pasteCutWords(options.maxLength));
      }
    }

    handle.focus();

    return true;
  };

  const takes = bundle.data !== undefined && options.held !== true && takesFiles;
  useHandedDrops(options.takesDropsFor, take, takes);
  const { placeholder, keywords = NO_KEYWORDS, ...picked } = options;

  const pickers = useComposerPickers({
    ...picked,
    editor,
    room,
    words,
    placeholder,
    keywords,
    onNote: (said) => say(SAID.DICTATION, said),
  });

  const fold = useFootFold(frame);

  const handBack = (set: (open: boolean) => void) => (open: boolean) => {
    const more = frame.current?.querySelector<HTMLElement>(".message-box-more") ?? null;
    const press = more?.querySelector<HTMLElement>("button") ?? null;

    const returning =
      !open && (document.activeElement?.closest(".ui-anchored-popover") ?? null) !== null;

    set(open);

    if (returning && more !== null && press !== null && getComputedStyle(more).display !== "none") {
      queueMicrotask(() => press.focus());
    }
  };

  return {
    editor,
    room,
    frame,
    files,
    dictation: pickers.dictation,
    dictating: pickers.dictating,
    note: ownNote(said, bundle.isError, () => void bundle.refetch()),
    quiet: () => setSaid(undefined),
    folds: (below) => fold !== undefined && fold <= below,
    handBack,
    take,
    takes,
    [DRAWN]: {
      options,
      words,
      inWords,
      module: bundle.data,
      pickers,
      takesFocus:
        options.takesFocus !== false && !(options.focusedByOwner === true && mountedFirst),
      say,
    },
  };
}

export function MessageBoxFrame({
  frame,
  className,
  look,
  dropping,
  onSubmit,
  head,
  children,
  ...rest
}: Omit<HTMLAttributes<HTMLFormElement>, "onSubmit" | "className" | "children"> & {
  frame?: RefObject<HTMLElement | null> | undefined;
  className?: string | undefined;
  look?: ComposerLook | undefined;
  dropping?: boolean | undefined;
  onSubmit: () => void;
  head: ReactNode;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <PromptInput
      {...rest}
      ref={frame}
      className={cn("message-box", className)}
      look={look}
      dropping={dropping}
      onSubmit={onSubmit}
    >
      {head}
      {children}
    </PromptInput>
  );
}

export function UnopenedMessageBody({
  placeholder,
  label,
  onOpen,
  send,
  notes,
}: {
  placeholder: string;
  label: string;
  onOpen: () => void;
  send: ComposerSend;
  notes: readonly (ComposerNote | undefined)[];
}): React.JSX.Element {
  return (
    <>
      <ComposerBody>
        <UnopenedComposerField placeholder={placeholder} label={label} onOpen={onOpen} />
      </ComposerBody>
      <ComposerFoot send={send} notes={notes} />
    </>
  );
}

interface MessageBoxParts<Uploaded extends UploadedAttachment> {
  box: MessageBoxControl<Uploaded>;
  tools?: ReactNode;
  actions?: ReactNode;
  beforeSend?: ReactNode;
  plus?: readonly MenuEntry[] | undefined;
  more?: readonly OverflowOffer[] | undefined;
  send: ComposerSend;
  stop?: ComposerStop | undefined;
  notes?: readonly (ComposerNote | undefined)[] | undefined;
}

export function MessageBox<Uploaded extends UploadedAttachment = never>({
  box,
  look,
  className,
  head,
  tools,
  actions,
  beforeSend,
  plus,
  more,
  send,
  stop,
  notes,
  ...frame
}: Omit<HTMLAttributes<HTMLFormElement>, "onSubmit" | "className" | "children"> &
  MessageBoxParts<Uploaded> & {
    look?: ComposerLook | undefined;
    className?: string | undefined;
    head?: ReactNode;
  }): React.JSX.Element {
  const { options } = box[DRAWN];

  return (
    <MessageBoxFrame
      {...frame}
      frame={box.frame}
      className={className}
      look={look}
      dropping={box.files.drop.over}
      onSubmit={options.onSubmit}
      head={head}
    >
      <MessageBoxBody
        box={box}
        tools={tools}
        actions={actions}
        beforeSend={beforeSend}
        plus={plus}
        more={more}
        send={send}
        stop={stop}
        notes={notes}
      />
    </MessageBoxFrame>
  );
}

export function MessageBoxBody<Uploaded extends UploadedAttachment = never>({
  box,
  tools,
  actions,
  beforeSend,
  plus = NO_ROWS,
  more = NO_OFFERS,
  send,
  stop,
  notes,
}: MessageBoxParts<Uploaded>): React.JSX.Element {
  const { options, words, module, inWords } = box[DRAWN];
  const { files, room, dictation } = box;
  const picker = useRef<AttachPicker>(null);
  const held = options.held === true;
  const takesFiles = options.takesFiles !== false;
  const openPicker = () => picker.current?.open();
  const dictateStart = useSteadyDoor(dictation.start);
  const steady = useSteadyDoors({ send, stop });
  const attach = useSteadyDoor(files.attach);

  const offers: readonly OverflowOffer[] = [
    ...(takesFiles
      ? [
          {
            press: OVERFLOW_PRESS.ATTACH,
            entries:
              plus.length === 0
                ? [
                    {
                      label: ATTACH_FILES,
                      icon: <PlusIcon />,
                      disabled: held,
                      onSelect: openPicker,
                    },
                  ]
                : [attachmentRow(openPicker, held), ...plus],
          },
        ]
      : []),
    ...more,
    {
      press: OVERFLOW_PRESS.DICTATE,
      entries: [
        {
          label: BOX_WORDS.DICTATE,
          icon: <MicrophoneIcon />,
          disabled: held || module === undefined,
          onSelect: dictation.start,
        },
      ],
    },
  ];

  return (
    <>
      <ComposerBody>
        <BoxField
          box={box}
          onEnter={() => {
            if (room.current !== null) submitPromptInput(room.current);
          }}
        />
      </ComposerBody>
      {takesFiles ? inWords.viewer : null}
      <BoxFoot
        words={words}
        limit={options.maxLength}
        tools={
          <>
            {takesFiles ? (
              <ComposerAttach>
                <AttachFilesButton
                  label={plus.length === 0 ? ATTACH_FILES : BOX_WORDS.ADD}
                  disabled={held}
                  picker={picker}
                  onFiles={attach}
                  more={plus}
                />
              </ComposerAttach>
            ) : null}
            {tools}
          </>
        }
        actions={
          <ComposerActions>
            {actions}
            <DictateButton onStart={dictateStart} disabled={held || module === undefined} />
            <BoxMore card={box.frame} offers={offers} />
            {beforeSend}
          </ComposerActions>
        }
        strip={box.dictating ? <DictationStrip dictation={dictation} /> : undefined}
        send={steady.send}
        stop={steady.stop}
        notes={notes?.some((note) => note !== undefined) === true ? notes : [box.note?.note]}
      />
    </>
  );
}

export function MessageField<Uploaded extends UploadedAttachment = never>({
  box,
  look = COMPOSER_LOOK.INPUT,
  className,
  invalid,
  ...frame
}: Omit<HTMLAttributes<HTMLElement>, "className" | "children"> & {
  box: MessageBoxControl<Uploaded>;
  look?: ComposerLook | undefined;
  className?: string | undefined;
  invalid?: boolean | undefined;
}): React.JSX.Element {
  const { options } = box[DRAWN];

  return (
    <>
      <ComposerFrame {...frame} look={look} className={className} invalid={invalid}>
        <BoxField box={box} onEnter={options.onSubmit} />
      </ComposerFrame>
      {box.note === undefined ? null : <ComposerFootNote note={box.note.note} />}
    </>
  );
}
