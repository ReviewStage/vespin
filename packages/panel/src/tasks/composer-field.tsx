import { fileMarker } from "@repo/features/file-marker";
import { TEXT_ELEMENT, TEXT_VARIANT, Text, useKeptShown } from "@repo/ui";
import { afterPaint } from "@repo/ui/after-paint";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import {
  createContext,
  type ReactNode,
  type Ref,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import type {
  ComposerChip,
  ComposerEditorHandle,
  ComposerEditorProps,
  ComposerFileCopies,
  ComposerInput,
  ComposerTrigger,
  DescriptionEditorModule,
  MentionNode,
  MentionNodeDoors,
} from "../description-editor/contract.js";
import { useEditedLinksHost } from "../link-menu.js";
import { type KeystrokeSpanName, PANEL_SPAN, useKeystrokeSpans } from "../panel-spans.js";
import { type BoxWords, useWordsOf } from "./box-words.js";
import { useSelectionToolbar } from "./selection-toolbar.js";

const FIELD_CLASS = "agent-composer-input";

const NO_COMMANDS: ReadonlySet<string> = new Set();

export function ComposerFieldRoom({
  ref,
  suggesting = false,
  children,
}: {
  ref?: Ref<HTMLDivElement> | undefined;
  suggesting?: boolean;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <div ref={ref} className="agent-composer-field" data-suggesting={suggesting ? "" : undefined}>
      {children}
    </div>
  );
}

export function ComposerPlaceholder({ children }: { children: string }): React.JSX.Element {
  return (
    <Text
      as={TEXT_ELEMENT.SPAN}
      variant={TEXT_VARIANT.INHERIT}
      truncate
      className="agent-composer-placeholder"
      aria-hidden="true"
    >
      {children}
    </Text>
  );
}

function ComposerSuggestion({ id, children }: { id: string; children: string }): React.JSX.Element {
  return (
    <Text
      id={id}
      as={TEXT_ELEMENT.SPAN}
      variant={TEXT_VARIANT.INHERIT}
      className="agent-composer-suggestion"
      aria-hidden="true"
    >
      <ReplayPrivate>{children}</ReplayPrivate>
    </Text>
  );
}

export function UnloadedComposerField(): React.JSX.Element {
  return <div className={FIELD_CLASS} aria-busy="true" />;
}

function typingElsewhere(): boolean {
  const active = document.activeElement;

  if (!(active instanceof HTMLElement) || active === document.body) return false;

  return (
    active instanceof HTMLInputElement ||
    active instanceof HTMLTextAreaElement ||
    active.isContentEditable
  );
}

const OPEN_DIALOG = '[aria-modal="true"]:not([data-leaving="true"])';

function behindDialog(room: HTMLElement): boolean {
  const top = [...document.querySelectorAll(OPEN_DIALOG)].at(-1);

  return top !== undefined && !top.contains(room);
}

function mayTakeFocus(room: HTMLElement): boolean {
  return !typingElsewhere() && !behindDialog(room);
}

function nothingFocused(): boolean {
  const active = document.activeElement;

  return active === null || active === document.body;
}

interface DrawnChip {
  readonly element: HTMLElement;
  readonly chip:
    | ComposerChip
    | { readonly mention: MentionNode; readonly node: MentionNodeDoors }
    | { readonly file: string };
  readonly key: number;
}

export interface ComposerFieldMentions {
  readonly onTrigger: (trigger: ComposerTrigger | undefined) => void;
  readonly chip: (mention: MentionNode, node: MentionNodeDoors) => ReactNode;
  readonly pasted: (words: string) => MentionNode | undefined;
}

export interface ComposerFieldFiles {
  readonly names: ReadonlySet<string>;
  readonly chip: (name: string) => ReactNode;
  readonly copies: ComposerFileCopies;
}

interface FieldLatest {
  readonly draft: string;
  readonly setDraft: (text: string) => void;
  readonly skills: ReadonlySet<string>;
  readonly onKey: (event: KeyboardEvent) => boolean;
  readonly onEnter: () => void;
  readonly onPasteFiles: (files: readonly File[]) => boolean;
  readonly onPasteText: ((words: string) => boolean) | undefined;
  readonly onPasteCut: (() => void) | undefined;
  readonly onTrigger: (trigger: ComposerTrigger | undefined) => void;
  readonly mentions: ComposerFieldMentions | undefined;
  readonly files: ComposerFieldFiles | undefined;
  readonly takesFocus: boolean;
  readonly focus: boolean | undefined;
  readonly format: ReturnType<typeof useSelectionToolbar>["doors"];
  readonly input: ComposerInput;
}

interface FieldDoors {
  readonly latest: RefObject<FieldLatest>;
  readonly emitted: RefObject<string>;
  readonly draw: (element: HTMLElement, chip: DrawnChip["chip"]) => () => void;
}

interface FieldFit {
  readonly module: DescriptionEditorModule;
  readonly maxLength: number;
  readonly label: string;
  readonly enterWrites: boolean;
  readonly files: boolean;
  readonly mentions: boolean;
}

interface FieldEditor {
  readonly handle: ComposerEditorHandle;
  readonly fit: FieldFit;
  readonly doors: { current: FieldDoors };
}

interface LentField {
  readonly field: FieldEditor;
  readonly owner: string;
  readonly host: HTMLElement;
}

interface ComposerPool {
  readonly take: (fit: FieldFit, owner: string) => FieldEditor | undefined;
  readonly lend: (loan: LentField) => void;
  readonly reclaim: (loan: Omit<LentField, "field">, fit: FieldFit) => FieldEditor | undefined;
  readonly open: () => void;
  readonly close: () => void;
}

const COMPOSITION_SETTLE_MS = 100;

const IDLE_MOST = 3;

const LENT_MOST = 12;

const ComposerPoolContext = createContext<ComposerPool | undefined>(undefined);

interface FocusCarry {
  carried: boolean;
}

const FocusCarryContext = createContext<FocusCarry | undefined>(undefined);

function sameFit(one: FieldFit, other: FieldFit): boolean {
  return (
    one.module === other.module &&
    one.maxLength === other.maxLength &&
    one.label === other.label &&
    one.enterWrites === other.enterWrites &&
    one.files === other.files &&
    one.mentions === other.mentions
  );
}

function composerPool(): ComposerPool {
  const idle: FieldEditor[] = [];
  const lent: LentField[] = [];
  let open = true;

  const given = (field: FieldEditor) => {
    if (!open) {
      field.handle.destroy();

      return;
    }

    idle.push(field);

    while (idle.length > IDLE_MOST) idle.shift()?.handle.destroy();
  };

  const recalled = (loan: LentField) => {
    lent.splice(lent.indexOf(loan), 1);
    loan.field.handle.park(loan.owner);

    return loan.field;
  };

  const swept = () => {
    for (const loan of lent.filter((each) => !each.host.isConnected)) given(recalled(loan));
  };

  const idleTaken = (field: FieldEditor | undefined) => {
    if (field !== undefined) idle.splice(idle.indexOf(field), 1);

    return field;
  };

  const lentTaken = (loan: LentField | undefined) =>
    loan === undefined ? undefined : recalled(loan);

  return {
    take: (fit, owner) => {
      swept();
      const fitting = idle.filter((each) => sameFit(each.fit, fit));
      const lending = lent.filter((each) => sameFit(each.field.fit, fit));

      return (
        idleTaken(fitting.find((each) => each.handle.holds(owner))) ??
        lentTaken(lending.find((each) => each.owner === owner)) ??
        idleTaken(fitting.at(-1)) ??
        lentTaken(lending.at(0))
      );
    },
    lend: (loan) => {
      if (!open) {
        loan.field.handle.destroy();

        return;
      }

      lent.push(loan);

      for (const oldest of lent.slice(0, -LENT_MOST)) given(recalled(oldest));
      queueMicrotask(swept);
    },
    reclaim: (wanted, fit) => {
      const loan = lent.find((each) => each.host === wanted.host);

      if (loan === undefined) return undefined;

      if (loan.owner === wanted.owner && sameFit(loan.field.fit, fit)) {
        lent.splice(lent.indexOf(loan), 1);

        return loan.field;
      }

      given(recalled(loan));

      return undefined;
    },
    open: () => {
      open = true;
    },
    close: () => {
      open = false;

      for (const field of idle.splice(0)) field.handle.destroy();

      for (const loan of lent.splice(0)) loan.field.handle.destroy();
    },
  };
}

function OwnComposerPool({ children }: { children: ReactNode }): React.JSX.Element {
  const [pool] = useState(composerPool);

  useEffect(() => {
    pool.open();

    return pool.close;
  }, [pool]);

  return <ComposerPoolContext value={pool}>{children}</ComposerPoolContext>;
}

export function ComposerPoolProvider({ children }: { children: ReactNode }): ReactNode {
  const outer = useContext(ComposerPoolContext);

  if (outer !== undefined) return children;

  return <OwnComposerPool>{children}</OwnComposerPool>;
}

export function ComposerFocusCarry({ children }: { children: ReactNode }): React.JSX.Element {
  const [carry] = useState<FocusCarry>(() => ({ carried: false }));

  return <FocusCarryContext value={carry}>{children}</FocusCarryContext>;
}

export function ComposerFocusApart({ children }: { children: ReactNode }): React.JSX.Element {
  return <FocusCarryContext value={undefined}>{children}</FocusCarryContext>;
}

function retired(handle: ComposerEditorHandle): void {
  if (!handle.composing()) {
    handle.destroy();

    return;
  }

  handle.blur();
  setTimeout(() => handle.destroy(), COMPOSITION_SETTLE_MS);
}

function editorProps(
  doors: { current: FieldDoors },
  now: FieldLatest,
  fit: FieldFit,
  focus: boolean,
): ComposerEditorProps {
  const latest = () => doors.current.latest.current;

  return {
    text: now.draft,
    skills: now.skills,
    maxLength: fit.maxLength,
    label: fit.label,
    className: FIELD_CLASS,
    focus,
    onDraft: (text) => {
      doors.current.emitted.current = text;
      latest().setDraft(text);
    },
    onKey: (event) => latest().onKey(event),
    onEnter: () => latest().onEnter(),
    enterWrites: fit.enterWrites,
    onPasteFiles: (files) => latest().onPasteFiles(files),
    onPasteText: (words) => latest().onPasteText?.(words) === true,
    onPasteCut: () => latest().onPasteCut?.(),
    onTrigger: (trigger) => latest().onTrigger(trigger),
    drawChip: (element, drawnChip) => doors.current.draw(element, drawnChip),
    files: now.files?.names,
    drawFile: fit.files
      ? (element, name) => doors.current.draw(element, { file: name })
      : undefined,
    fileCopies: fit.files
      ? {
          copied: (name) => latest().files?.copies.copied(name),
          pasted: (files) => latest().files?.copies.pasted(files),
          linked: (pictures) => latest().files?.copies.linked(pictures),
          copiedAlone: (name, words) => latest().files?.copies.copiedAlone(name, words),
        }
      : undefined,
    mentions: fit.mentions
      ? {
          onTrigger: (trigger) => latest().mentions?.onTrigger(trigger),
          drawMention: (element, mention, node) => doors.current.draw(element, { mention, node }),
          pasted: (words) => latest().mentions?.pasted(words),
        }
      : undefined,
    format: {
      onFormat: (format) => latest().format.onFormat(format),
      onLink: () => latest().format.onLink(),
    },
  };
}

function mountedField(
  host: HTMLElement,
  doors: FieldDoors,
  fit: FieldFit,
  focus: boolean,
): FieldEditor {
  const held = { current: doors };

  const handle = fit.module.mountComposer(
    host,
    editorProps(held, doors.latest.current, fit, focus),
  );

  return { handle, fit, doors: held };
}

export function ComposerField({
  module,
  editor,
  room,
  words,
  setDraft,
  placeholder,
  suggestion,
  label,
  input,
  maxLength,
  skills,
  commands = NO_COMMANDS,
  aria,
  onKey,
  onEnter,
  enterWrites = false,
  onPasteFiles,
  onPasteText,
  onPasteCut,
  onTrigger,
  chip,
  mentions,
  files,
  takesFocus = true,
  focus,
  keystrokeSpan = PANEL_SPAN.KEYSTROKE_COMPOSER,
  owner,
  children,
}: {
  module: DescriptionEditorModule | undefined;
  editor: RefObject<ComposerEditorHandle | undefined>;
  room: RefObject<HTMLDivElement | null>;
  words: BoxWords;
  setDraft: (text: string) => void;
  placeholder: string;
  suggestion?: string | undefined;
  label: string;
  input: ComposerInput;
  maxLength: number;
  skills: ReadonlySet<string>;
  commands?: ReadonlySet<string>;
  aria: Readonly<Record<string, string | undefined>>;
  onKey: (event: KeyboardEvent) => boolean;
  onEnter: () => void;
  enterWrites?: boolean;
  onPasteFiles: (files: readonly File[]) => boolean;
  onPasteText?: ((words: string) => boolean) | undefined;
  onPasteCut?: (() => void) | undefined;
  onTrigger: (trigger: ComposerTrigger | undefined) => void;
  chip: (chip: ComposerChip) => ReactNode;
  mentions?: ComposerFieldMentions | undefined;
  files?: ComposerFieldFiles | undefined;
  takesFocus?: boolean;
  focus?: boolean | undefined;
  keystrokeSpan?: KeystrokeSpanName | undefined;
  owner?: string | undefined;
  children?: ReactNode;
}): React.JSX.Element {
  const host = useRef<HTMLDivElement>(null);
  const draft = useWordsOf(words, (text) => text);
  const editedLinks = useEditedLinksHost();
  const keystrokes = useKeystrokeSpans(keystrokeSpan);
  const shared = useContext(ComposerPoolContext);
  const pool = owner === undefined ? undefined : shared;
  const carry = useContext(FocusCarryContext);

  const roomHost = useCallback(
    (element: HTMLDivElement | null) => {
      room.current = element;
      editedLinks(element);
      keystrokes(element);
    },
    [room, editedLinks, keystrokes],
  );

  const [chips, setChips] = useState<readonly DrawnChip[]>([]);

  const toolbar = useSelectionToolbar({
    editor,
    room,
    blocks: false,
    held: aria["aria-expanded"] === "true",
  });

  const emitted = useRef(draft);
  const drawn = useRef(0);

  const latest = useRef<FieldLatest>({
    draft,
    setDraft,
    skills,
    onKey,
    onEnter,
    onPasteFiles,
    onPasteText,
    onPasteCut,
    onTrigger,
    mentions,
    files,
    takesFocus,
    focus,
    format: toolbar.doors,
    input,
  });

  latest.current = {
    draft,
    setDraft,
    skills,
    onKey,
    onEnter,
    onPasteFiles,
    onPasteText,
    onPasteCut,
    onTrigger,
    mentions,
    files,
    takesFocus,
    focus,
    format: toolbar.doors,
    input,
  };

  const draw = useCallback((element: HTMLElement, drawnChip: DrawnChip["chip"]) => {
    drawn.current += 1;
    const key = drawn.current;
    setChips((was) => [...was, { element, chip: drawnChip, key }]);

    return () => setChips((was) => was.filter((each) => each.key !== key));
  }, []);

  useLayoutEffect(() => {
    if (module === undefined || host.current === null) return;
    const now = latest.current;
    const shown = emitted.current;
    emitted.current = now.draft;
    const doors = { latest, emitted, draw };
    const claimed = carry?.carried === true;

    if (carry !== undefined) carry.carried = false;
    const room = host.current;
    const focus = now.focus ?? ((now.takesFocus || claimed) && mayTakeFocus(room));

    const fit = {
      module,
      maxLength,
      label,
      enterWrites,
      files: now.files !== undefined,
      mentions: now.mentions !== undefined,
    };

    const kept = owner === undefined ? undefined : pool?.reclaim({ owner, host: room }, fit);
    const taken = kept ?? (owner === undefined ? undefined : pool?.take(fit, owner));
    const placed = room.isConnected;
    const field = taken ?? mountedField(room, doors, fit, focus && placed);
    field.doors.current = doors;

    if (taken !== undefined && owner !== undefined) {
      if (kept === undefined || shown !== now.draft) {
        kept?.handle.park(owner);

        taken.handle.resume({
          host: room,
          owner,
          text: now.draft,
          skills: now.skills,
          files: now.files?.names,
          input: now.input,
        });
      }
    }

    const deferred = focus && (taken !== undefined || !placed);
    let pending = deferred && claimed;

    const focused = deferred
      ? afterPaint(() => {
          if (!pending || nothingFocused()) field.handle.focus();
          pending = false;
        })
      : undefined;

    editor.current = field.handle;

    return () => {
      const handsOn = room.contains(document.activeElement) || (pending && nothingFocused());

      if (carry !== undefined && handsOn) carry.carried = true;
      focused?.();
      editor.current = undefined;

      if (pool === undefined || owner === undefined || field.handle.composing()) {
        retired(field.handle);

        return;
      }

      pool.lend({ field, owner, host: room });
    };
  }, [module, editor, maxLength, label, enterWrites, owner, pool, draw, carry]);

  const shown = useKeptShown();
  useLayoutEffect(
    () =>
      shown.listen(() => {
        const now = latest.current;

        if (!shown.now() || host.current === null) return;

        if (now.focus ?? (now.takesFocus && mayTakeFocus(host.current))) {
          afterPaint(() => {
            if (shown.now()) editor.current?.focus();
          });
        }
      }),
    [shown, editor],
  );

  const fileNames = files?.names;
  useLayoutEffect(() => {
    if (fileNames !== undefined) editor.current?.setFiles(fileNames);
  }, [fileNames, editor, module]);

  useLayoutEffect(() => {
    const mounted = editor.current;

    if (mounted === undefined || draft === emitted.current) return;
    emitted.current = draft;

    if (draft === "") mounted.clear();
    else mounted.replace(draft);
  }, [draft, editor]);
  useLayoutEffect(() => editor.current?.setInput(input), [input, editor, module]);
  useLayoutEffect(() => editor.current?.setSkills(skills), [skills, editor, module]);
  useLayoutEffect(() => editor.current?.setCommands(commands), [commands, editor, module]);
  const suggesting = draft === "" && suggestion !== undefined;
  const suggestionId = useId();

  useLayoutEffect(() =>
    editor.current?.setAria(
      suggesting ? { ...aria, "aria-describedby": suggestionId, "aria-keyshortcuts": "Tab" } : aria,
    ),
  );

  return (
    <ComposerFieldRoom ref={roomHost} suggesting={suggesting}>
      {suggesting ? (
        <ComposerSuggestion id={suggestionId}>{suggestion}</ComposerSuggestion>
      ) : draft === "" ? (
        <ComposerPlaceholder>{placeholder}</ComposerPlaceholder>
      ) : null}
      {module === undefined ? <UnloadedComposerField /> : <div ref={host} />}
      {chips.map((each) =>
        createPortal(
          "mention" in each.chip
            ? (mentions?.chip(each.chip.mention, each.chip.node) ?? `@${each.chip.mention.name}`)
            : "file" in each.chip
              ? (files?.chip(each.chip.file) ?? fileMarker(each.chip.file))
              : chip(each.chip),
          each.element,
          each.key,
        ),
      )}
      {toolbar.drawn}
      {children}
    </ComposerFieldRoom>
  );
}
