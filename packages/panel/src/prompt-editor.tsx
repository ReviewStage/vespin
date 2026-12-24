import {
  COMPOSER_LOOK,
  ComposerFrame,
  cssCustomProperties,
  type FieldControl,
  MoreRoomButton,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  TextArea,
} from "@repo/ui";
import { markdownClass } from "@repo/ui/markdown-class";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useSideBundles } from "./bundle-loader.js";
import { heldColoring } from "./code-coloring.js";
import type {
  ComposerChip,
  DescriptionEditorModule,
  EditorAria,
  EditorCodeBlock,
  MentionNode,
  MentionNodeDoors,
  PromptEditorProps as MountedPromptEditorProps,
  PromptEditorHandle,
  PromptEditorMentions,
  PromptEditorSkills,
} from "./description-editor/contract.js";
import { useHandedWords } from "./tasks/box-words.js";
import { EditorCodeHeader } from "./tasks/code-fence-heading.js";
import { useEditorDrawings } from "./tasks/markdown-editor.js";
import { MentionNodeChip } from "./tasks/mention-chip.js";
import { MENTION_MENU_SIDE, type MentionMenuSide } from "./tasks/mention-picker.js";
import { MentionedServers } from "./tasks/server-card.js";
import type { SkillSource } from "./tasks/skill-picker.js";
import { useTaskMentions } from "./tasks/task-mentions.js";
import { useWritingPickers, type WritingServers } from "./tasks/use-writing-pickers.js";

const COUNTER_THRESHOLD = 0.8;

const DEFAULT_ROWS = 4;

const COUNTER_FORMAT = new Intl.NumberFormat("en-US");

const NO_KEY_TARGETS: ReadonlyMap<string, string> = new Map();

const NO_LINK_CHIPS = (): boolean => false;

interface DrawnMention {
  readonly mention: MentionNode;
  readonly node: MentionNodeDoors;
}

export interface PromptEditorProps {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly onBlur?: (() => void) | undefined;
  readonly onSave?: (() => void) | undefined;
  readonly onPasteText?: ((words: string) => boolean) | undefined;
  readonly field?: FieldControl | undefined;
  readonly label?: string | undefined;
  readonly describedBy?: string | undefined;
  readonly invalid?: boolean | undefined;
  readonly readOnly?: boolean | undefined;
  readonly disabled?: boolean | undefined;
  readonly placeholder?: string | undefined;
  readonly maxLength?: number | undefined;
  readonly rows?: number | undefined;
  readonly mentions?: boolean | undefined;
  readonly skills?: SkillSource | undefined;
  readonly servers?: WritingServers | undefined;
  readonly pickerSide?: MentionMenuSide | undefined;
  readonly escapeClimbs?: boolean | undefined;
}

interface PromptEditorPickerWiring {
  readonly room: RefObject<HTMLDivElement | null>;
  readonly handle: RefObject<PromptEditorHandle | undefined>;
  readonly aria: EditorAria;
  readonly onKey: (event: KeyboardEvent) => boolean;
  readonly mentions: PromptEditorMentions | undefined;
  readonly skills: PromptEditorSkills | undefined;
  readonly menus: ReactNode;
  readonly portals: ReactNode;
}

function MountedPrompt({
  id,
  module,
  props,
  handle,
}: {
  id: string;
  module: DescriptionEditorModule;
  props: MountedPromptEditorProps;
  handle: RefObject<PromptEditorHandle | undefined>;
}): React.JSX.Element {
  const host = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  latest.current = props;

  useLayoutEffect(() => {
    if (host.current === null) return;
    const { mentions, skills } = latest.current;

    const mounted = module.mountPrompt(host.current, {
      ...latest.current,
      onDraft: (markdown) => latest.current.onDraft(markdown),
      onBlur: () => latest.current.onBlur?.(),
      onSave: latest.current.onSave === undefined ? undefined : () => latest.current.onSave?.(),
      onKey:
        latest.current.onKey === undefined
          ? undefined
          : (event) => latest.current.onKey?.(event) ?? false,
      onPasteText: (words) => latest.current.onPasteText?.(words) ?? false,
      mentions:
        mentions === undefined
          ? undefined
          : {
              onTrigger: (trigger) => latest.current.mentions?.onTrigger(trigger),
              drawMention: (element, mention, node) =>
                latest.current.mentions?.drawMention(element, mention, node) ?? (() => undefined),
              pasted: (words) => latest.current.mentions?.pasted(words),
              namesChip: (target) => latest.current.mentions?.namesChip(target) ?? false,
              get keyTargets() {
                return latest.current.mentions?.keyTargets ?? NO_KEY_TARGETS;
              },
            },
      skills:
        skills === undefined
          ? undefined
          : {
              skills: skills.skills,
              onTrigger: (trigger) => latest.current.skills?.onTrigger(trigger),
              drawChip: (element, chip) =>
                latest.current.skills?.drawChip(element, chip) ?? (() => undefined),
            },
    });

    handle.current = mounted;

    return () => {
      handle.current = undefined;
      mounted.destroy();
    };
  }, [module, handle]);

  return <div ref={host} id={id} className="prompt-editor-host" />;
}

function PromptEditorSurface({
  value,
  onChange,
  onBlur,
  onSave,
  onPasteText,
  field,
  label,
  describedBy,
  invalid,
  readOnly = false,
  disabled = false,
  placeholder,
  maxLength,
  rows = DEFAULT_ROWS,
  pickers,
}: PromptEditorProps & {
  readonly pickers?: PromptEditorPickerWiring | undefined;
}): React.JSX.Element {
  const module = useQuery(useSideBundles().descriptionEditor);
  const queryClient = useQueryClient();
  const ownHandle = useRef<PromptEditorHandle | undefined>(undefined);
  const handle = pickers?.handle ?? ownHandle;
  const codeHeaders = useEditorDrawings<EditorCodeBlock>();
  const hostId = useId();
  const [expanded, setExpanded] = useState(false);
  const editable = !readOnly && !disabled;
  const isInvalid = invalid ?? field?.["aria-invalid"] === true;

  const aria: EditorAria = {
    ...pickers?.aria,
    "aria-labelledby": field?.labelId,
    "aria-describedby": describedBy ?? field?.["aria-describedby"],
    "aria-invalid": isInvalid ? "true" : undefined,
    "aria-required": field?.["aria-required"] === true ? "true" : undefined,
    "aria-readonly": readOnly ? "true" : undefined,
    "aria-disabled": disabled ? "true" : undefined,
  };

  useEffect(() => {
    handle.current?.replace(value);
  }, [value, handle]);

  useEffect(() => {
    handle.current?.setEditable(editable);
  }, [editable, handle]);

  useEffect(() => {
    handle.current?.setPlaceholder(placeholder ?? "");
  }, [placeholder, handle]);

  useEffect(() => {
    if (pickers?.skills !== undefined) handle.current?.setSkills(pickers.skills.skills);
  }, [pickers?.skills?.skills, handle]);

  useLayoutEffect(() => {
    handle.current?.setAria(aria);
  });

  if (!module.isSuccess) {
    const naming =
      field !== undefined
        ? { field }
        : { label: label ?? "", describedBy, invalid: isInvalid || undefined };

    return (
      <ReplayPrivate>
        <TextArea
          {...naming}
          value={value}
          onChange={onChange}
          onBlur={onBlur}
          readOnly={readOnly}
          disabled={disabled}
          placeholder={placeholder}
          maxLength={maxLength}
          rows={rows}
          grow
        />
      </ReplayPrivate>
    );
  }

  const showCounter =
    maxLength !== undefined && value.length >= Math.floor(maxLength * COUNTER_THRESHOLD);

  const counterTone =
    maxLength !== undefined && value.length >= maxLength ? TEXT_TONE.DANGER : TEXT_TONE.MUTED;

  return (
    <ReplayPrivate>
      <ComposerFrame
        ref={pickers?.room}
        look={COMPOSER_LOOK.INPUT}
        invalid={isInvalid}
        className="prompt-editor-frame"
        data-disabled={disabled ? "true" : undefined}
        data-readonly={readOnly ? "true" : undefined}
        data-expanded={expanded ? "true" : undefined}
        style={cssCustomProperties({ "--prompt-editor-rows": rows })}
      >
        <MountedPrompt
          id={hostId}
          module={module.data}
          props={{
            markdown: value,
            id: field?.id,
            label: field === undefined ? label : undefined,
            placeholder,
            className: markdownClass("text-body-size leading-reading text-foreground"),
            editable,
            aria,
            maxLength,
            onDraft: onChange,
            onBlur,
            onSave,
            onKey: pickers?.onKey,
            onPasteText,
            mentions: pickers?.mentions,
            skills: pickers?.skills,
            drawCodeHeader: codeHeaders.keep,
            colorCode: (language, code) => heldColoring(queryClient, language, code),
          }}
          handle={handle}
        />
        <span className="prompt-editor-more-room">
          <MoreRoomButton
            expanded={expanded}
            onExpandedChange={setExpanded}
            controls={hostId}
            disabled={disabled}
          />
        </span>
        {showCounter && maxLength !== undefined ? (
          <div className="prompt-editor-foot">
            <Text variant={TEXT_VARIANT.CAPTION} tone={counterTone}>
              {`${COUNTER_FORMAT.format(value.length)} / ${COUNTER_FORMAT.format(maxLength)}`}
            </Text>
          </div>
        ) : null}
        {pickers?.menus}
        {pickers?.portals}
        {codeHeaders.drawn.map((each) =>
          createPortal(<EditorCodeHeader block={each.what} />, each.element, each.key),
        )}
      </ComposerFrame>
    </ReplayPrivate>
  );
}

function PickedPromptEditor(props: PromptEditorProps): React.JSX.Element {
  const {
    value,
    mentions = false,
    skills,
    servers,
    pickerSide = MENTION_MENU_SIDE.BELOW,
    escapeClimbs = false,
  } = props;

  const room = useRef<HTMLDivElement>(null);
  const handle = useRef<PromptEditorHandle | undefined>(undefined);
  const words = useHandedWords(value);
  const mentionChips = useEditorDrawings<DrawnMention>();
  const skillChips = useEditorDrawings<ComposerChip>();

  const taskMentions = useTaskMentions();

  const { skillPicker, mentionPicker, pasted } = useWritingPickers({
    editor: handle,
    room,
    words,
    side: pickerSide,
    mentions: mentions ? taskMentions : undefined,
    skills,
    servers,
  });

  const onKey = (event: KeyboardEvent): boolean => {
    if (skillPicker.onKey(event) || mentionPicker.onKey(event)) return true;

    if (event.key !== "Escape") return false;

    if (!escapeClimbs) event.stopPropagation();
    handle.current?.blur();

    return true;
  };

  const pickerAria =
    mentionPicker.aria["aria-expanded"] === "true" ? mentionPicker.aria : skillPicker.aria;

  const mentionWiring: PromptEditorMentions | undefined =
    !mentions || taskMentions === undefined
      ? undefined
      : {
          onTrigger: mentionPicker.onTrigger,
          drawMention: (element, mention, node) => mentionChips.draw(element, { mention, node }),
          pasted,
          namesChip: NO_LINK_CHIPS,
          keyTargets: NO_KEY_TARGETS,
        };

  const skillWiring: PromptEditorSkills | undefined =
    skills === undefined
      ? undefined
      : {
          skills: skillPicker.names,
          onTrigger: skillPicker.onTrigger,
          drawChip: skillChips.draw,
        };

  const portals = (
    <>
      {taskMentions === undefined
        ? null
        : mentionChips.drawn.map((each) => {
            const chip = (
              <MentionNodeChip
                mention={each.what.mention}
                doors={taskMentions.doors}
                edit={{ node: each.what.node, pickDate: mentionPicker.pickDate }}
              />
            );

            return createPortal(
              servers === undefined ? (
                chip
              ) : (
                <MentionedServers value={servers.place}>{chip}</MentionedServers>
              ),
              each.element,
              each.key,
            );
          })}
      {skillChips.drawn.map((each) =>
        createPortal(skillPicker.chip(each.what), each.element, each.key),
      )}
    </>
  );

  return (
    <PromptEditorSurface
      {...props}
      pickers={{
        room,
        handle,
        aria: pickerAria,
        onKey,
        mentions: mentionWiring,
        skills: skillWiring,
        menus: (
          <>
            {skillPicker.menu}
            {mentionPicker.menu}
          </>
        ),
        portals,
      }}
    />
  );
}

export function PromptEditor(props: PromptEditorProps): React.JSX.Element {
  if (props.mentions === true || props.skills !== undefined) {
    return <PickedPromptEditor {...props} />;
  }

  return <PromptEditorSurface {...props} />;
}
