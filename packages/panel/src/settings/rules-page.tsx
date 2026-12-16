import { encodeMention, MENTION_KIND, type Mention } from "@repo/features/mention-link";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { loadingWords, readFailedWords, SIGNED_OUT_WORDS } from "@repo/features/words";
import {
  WORKSPACE_RULE_BOUNDS,
  WORKSPACE_RULE_WRITTEN,
  type WorkspaceRule,
  type WorkspaceRulesAnswer,
  type WorkspaceRuleWriteAnswer,
} from "@repo/features/workspace-rule-wire";
import {
  DELETE_RULE_QUESTION,
  DISMISS_RULE_QUESTION,
  RULE_ACT,
  RULE_COPIED,
  RULE_EDITOR_WORDS,
  RULE_LINE_WORDS,
  RULE_SAME_WORDS,
  RULES_PAGE_WORDS,
  rulesMeterWords,
} from "@repo/features/workspace-rules-words";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { SETTINGS_SEARCH_ROW } from "@repo/settings/settings-anchors";
import {
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  CONFIRM_LOSS,
  ConfirmDialog,
  GAP,
  Inline,
  JUSTIFY,
  PlusIcon,
  PROGRESS_SIZE,
  PROGRESS_TONE,
  Progress,
  SETTINGS_ROW_ALIGN,
  SETTINGS_ROW_CONTROLS,
  SETTINGS_ROW_STATE,
  SETTINGS_SECTION_FRAME,
  SETTINGS_SKELETON_CONTROL,
  SettingsEmpty,
  SettingsLine,
  type SettingsRowSkeletonLayout,
  SettingsRowStateLine,
  SettingsRowsSkeleton,
  SettingsSection,
  Stack,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  TIME_LOOK,
  Time,
  Tooltip,
  TrashIcon,
  useConfirmDialog,
} from "@repo/ui";
import { type Actor, DELETED_ACCOUNT_ACTOR, personActor } from "@repo/ui/actor-model";
import { GLYPH } from "@repo/ui/icons";
import { ReplayMask, ReplayPrivate } from "@repo/ui/session-replay-marks";
import type { ActionResult } from "@repo/wire";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { actFailureWords } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { ActorLine, ActorRef } from "../actor-ref.js";
import { ANSWER_ACCEPTED, useConfirmAct } from "../confirm-act.js";
import { useCopyToast } from "../copy-feedback.js";
import type { MenuAction } from "../desktop/action-menu.js";
import { confirmFailure } from "../failure-report.js";
import { workspaceRulesQuery, workspaceRulesRetryMutation } from "../live-reads.js";
import { MarkdownMessage } from "../markdown-message.js";
import { MemberDirectory, useMemberDirectory } from "../member-directory.js";
import { linkChip } from "../tasks/mention-chip.js";
import { useMentionDoors } from "../tasks/task-mentions.js";
import { useHeldThroughExit } from "../use-held-through-exit.js";
import { rejectedWith, useRefusalToast } from "./instant-writes.js";
import { ReadFailed } from "./marks.js";
import { MenuRow } from "./menu-row.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";
import { WordsCard, type WordsCardWords } from "./words-card.js";

const PAGE_LINE = {
  WORKSPACES_FAILED: readFailedWords("your workspaces"),
  WORKSPACES_READING: loadingWords("your workspaces"),
} as const;

const RULE_ROW_SKELETON: SettingsRowSkeletonLayout = {
  described: true,
  controls: [],
  end: [SETTINGS_SKELETON_CONTROL.MORE],
  mark: "16px",
};

const SKELETON_ROWS = [RULE_ROW_SKELETON, RULE_ROW_SKELETON, RULE_ROW_SKELETON] as const;

const THING = "Rule";

const EDITING = {
  ADD: "add",
  EDIT: "edit",
  PIN: "pin",
} as const;

type EditingKind = (typeof EDITING)[keyof typeof EDITING];

interface Editing {
  readonly kind: EditingKind;
  readonly rule: WorkspaceRule | undefined;
  readonly text: string;
  readonly opening: number;
}

const CARD_WORDS = {
  [EDITING.ADD]: { title: RULE_EDITOR_WORDS.ADD, save: RULE_EDITOR_WORDS.SAVE },
  [EDITING.EDIT]: { title: RULE_EDITOR_WORDS.EDIT, save: RULE_EDITOR_WORDS.SAVE },
  [EDITING.PIN]: { title: RULE_EDITOR_WORDS.EDIT_THEN_PIN, save: RULE_EDITOR_WORDS.PIN },
} as const satisfies Record<EditingKind, { title: string; save: string }>;

function cardWords(kind: EditingKind): WordsCardWords {
  return {
    ...CARD_WORDS[kind],
    placeholder: RULE_EDITOR_WORDS.PLACEHOLDER,
    maxLength: WORKSPACE_RULE_BOUNDS.MAX_CHARS,
  };
}

function RulesSkeleton({ label }: { label: string }): React.JSX.Element {
  return (
    <SettingsSection>
      <SettingsRowsSkeleton label={label} rows={SKELETON_ROWS} />
    </SettingsSection>
  );
}

function RuleWords({ text }: { text: string }): React.JSX.Element {
  return (
    <ReplayPrivate>
      <MarkdownMessage words={text} className="memory-text" found={[]} link={null} />
    </ReplayPrivate>
  );
}

function MentionChip({
  mention,
  name,
  workspaceStep,
}: {
  mention: Mention;
  name: string;
  workspaceStep: string;
}): React.JSX.Element | null {
  const doors = useMentionDoors();
  const place = { workspace: workspaceStep, repository: null };

  return linkChip(encodeMention(mention, place), `@${name}`, doors) ?? null;
}

function SourceWords({
  source,
  workspaceStep,
}: {
  source: NonNullable<WorkspaceRule["source"]>;
  workspaceStep: string;
}): React.JSX.Element {
  return (
    <>
      <ActorLine>
        {`${RULE_LINE_WORDS.BY} `}
        <MentionChip
          mention={{ kind: MENTION_KIND.AGENT, agentId: source.agentId }}
          name={source.agentName}
          workspaceStep={workspaceStep}
        />
        {source.taskId === null || source.taskName === null ? null : "\u00a0"}
      </ActorLine>
      {source.taskId === null || source.taskName === null ? null : (
        <ActorLine>
          {`${RULE_LINE_WORDS.FROM} `}
          <MentionChip
            mention={{ kind: MENTION_KIND.TASK, taskId: source.taskId }}
            name={source.taskName}
            workspaceStep={workspaceStep}
          />
        </ActorLine>
      )}
    </>
  );
}

function useActorOf(readerId: string | undefined): (person: WorkspaceRule["addedBy"]) => Actor {
  const { members, former } = useMemberDirectory();

  return (person) =>
    person === null ? DELETED_ACCOUNT_ACTOR : personActor(person, members, readerId, former);
}

function PinnedLines({
  rule,
  actorOf,
  workspaceStep,
}: {
  rule: WorkspaceRule;
  actorOf: (person: WorkspaceRule["addedBy"]) => Actor;
  workspaceStep: string;
}): React.JSX.Element {
  return (
    <>
      <SettingsRowStateLine state={SETTINGS_ROW_STATE.PLAIN} block wrap>
        <ActorLine>
          {`${RULE_LINE_WORDS.ADDED} `}
          <Time at={rule.pinnedAt ?? rule.createdAt} look={TIME_LOOK.PROVENANCE} />
          {` ${RULE_LINE_WORDS.BY} `}
          <ActorRef actor={actorOf(rule.addedBy)} />
          {rule.source === null ? null : "\u00a0"}
        </ActorLine>
        {rule.source === null ? null : (
          <ActorLine>
            {`${RULE_LINE_WORDS.FROM} `}
            <MentionChip
              mention={{ kind: MENTION_KIND.AGENT, agentId: rule.source.agentId }}
              name={rule.source.agentName}
              workspaceStep={workspaceStep}
            />
          </ActorLine>
        )}
      </SettingsRowStateLine>
      {rule.editedAt === null ? null : (
        <SettingsRowStateLine state={SETTINGS_ROW_STATE.PLAIN} block wrap>
          <ActorLine>
            {`${RULE_LINE_WORDS.EDITED} `}
            <Time at={rule.editedAt} look={TIME_LOOK.PROVENANCE} />
            {` ${RULE_LINE_WORDS.BY} `}
            <ActorRef actor={actorOf(rule.editedBy)} />
          </ActorLine>
        </SettingsRowStateLine>
      )}
    </>
  );
}

function ProposedLine({
  rule,
  workspaceStep,
}: {
  rule: WorkspaceRule;
  workspaceStep: string;
}): React.JSX.Element {
  return (
    <SettingsRowStateLine state={SETTINGS_ROW_STATE.PLAIN} block wrap>
      <ActorLine>
        {`${RULE_LINE_WORDS.PROPOSED} `}
        <Time at={rule.createdAt} look={TIME_LOOK.AGO} />
        {rule.source === null ? null : "\u00a0"}
      </ActorLine>
      {rule.source === null ? null : (
        <SourceWords source={rule.source} workspaceStep={workspaceStep} />
      )}
    </SettingsRowStateLine>
  );
}

function FullTooltip({
  full,
  children,
}: {
  full: boolean;
  children: React.JSX.Element;
}): React.JSX.Element {
  return full ? <Tooltip label={RULES_PAGE_WORDS.FULL}>{children}</Tooltip> : children;
}

function RulesMeter({ pinned, onAdd }: { pinned: number; onAdd: () => void }): React.JSX.Element {
  const full = pinned >= WORKSPACE_RULE_BOUNDS.MAX_PINNED;
  const words = rulesMeterWords(pinned);

  return (
    <Stack gap={GAP.CONTROL}>
      <Inline justify={JUSTIFY.BETWEEN}>
        <Inline gap={GAP.CONTROL}>
          <Progress
            value={(pinned / WORKSPACE_RULE_BOUNDS.MAX_PINNED) * 100}
            label={words}
            size={PROGRESS_SIZE.THIN}
            tone={full ? PROGRESS_TONE.ATTENTION : PROGRESS_TONE.WORKING}
          />
          <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
            {words}
          </Text>
        </Inline>
        <FullTooltip full={full}>
          <Button
            variant={BUTTON_VARIANT.OUTLINE}
            icon={<PlusIcon />}
            disabled={full}
            focusableWhenDisabled
            onClick={onAdd}
          >
            {RULES_PAGE_WORDS.ADD}
          </Button>
        </FullTooltip>
      </Inline>
      <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
        {full ? RULES_PAGE_WORDS.FULL : RULES_PAGE_WORDS.CAPTION}
      </Text>
    </Stack>
  );
}

const SAME_WORDS_OUTCOMES: ReadonlySet<string> = new Set([
  WORKSPACE_RULE_WRITTEN.ALREADY_PINNED,
  WORKSPACE_RULE_WRITTEN.ALREADY_PROPOSED,
]);

function written(sent: Promise<unknown>): Promise<ActionResult> {
  return sent.then(
    () => ANSWER_ACCEPTED,
    (cause: unknown) => rejectedWith(actFailureWords(cause)),
  );
}

function wrote(sent: Promise<WorkspaceRuleWriteAnswer>): Promise<ActionResult> {
  return sent.then(
    (answer) =>
      SAME_WORDS_OUTCOMES.has(answer.outcome) ? rejectedWith(RULE_SAME_WORDS) : ANSWER_ACCEPTED,
    (cause: unknown) => rejectedWith(actFailureWords(cause)),
  );
}

function useRuleEditor(workspaceId: string, standing: ReadonlySet<string>) {
  const [editing, setEditing] = useState<Editing | undefined>(undefined);
  const [openings, setOpenings] = useState(0);
  const refusalToast = useRefusalToast(FAILURE_SURFACE.WORKSPACE_RULE_WRITE, { workspaceId });
  const { mutateAsync: add } = useMutation(actMutation(ACT_KIND.WORKSPACE_RULE_ADD));
  const { mutateAsync: edit } = useMutation(actMutation(ACT_KIND.WORKSPACE_RULE_EDIT));
  const { mutateAsync: approve } = useMutation(actMutation(ACT_KIND.WORKSPACE_RULE_APPROVE));

  if (editing?.rule !== undefined && !standing.has(editing.rule.id)) setEditing(undefined);

  const open = (kind: EditingKind, rule: WorkspaceRule | undefined) => {
    const opening = openings + 1;
    setOpenings(opening);
    setEditing({ kind, rule, text: rule?.text ?? "", opening });
  };

  const save = () => {
    if (editing === undefined) return;
    const text = editing.text.trim();

    if (text === "" || text.length > WORKSPACE_RULE_BOUNDS.MAX_CHARS) return;
    const { kind, rule } = editing;
    setEditing(undefined);

    if (kind === EDITING.EDIT && text === rule?.text) return;

    const sent =
      rule === undefined
        ? wrote(add({ workspaceId, text }))
        : kind === EDITING.PIN
          ? written(
              approve(
                text === rule.text
                  ? { workspaceId, id: rule.id }
                  : { workspaceId, id: rule.id, text },
              ),
            )
          : wrote(edit({ workspaceId, id: rule.id, text }));

    void sent.then(refusalToast);
  };

  const { held, onExited } = useHeldThroughExit(editing);

  const card =
    held === undefined ? null : (
      <WordsCard
        key={held.opening}
        open={editing !== undefined}
        words={cardWords(held.kind)}
        text={held.text}
        onChange={(text) => setEditing((was) => (was === undefined ? was : { ...was, text }))}
        onSave={save}
        onDismiss={() => setEditing(undefined)}
        onExited={onExited}
      />
    );

  return {
    card,
    add: () => open(EDITING.ADD, undefined),
    edit: (rule: WorkspaceRule) => open(EDITING.EDIT, rule),
    editThenPin: (rule: WorkspaceRule) => open(EDITING.PIN, rule),
  };
}

function useRuleRemoval(
  workspaceId: string,
  kind: typeof ACT_KIND.WORKSPACE_RULE_DELETE | typeof ACT_KIND.WORKSPACE_RULE_DISMISS,
) {
  const [asked, setAsked] = useState<WorkspaceRule | undefined>(undefined);
  const refusalToast = useRefusalToast(FAILURE_SURFACE.WORKSPACE_RULE_WRITE, { workspaceId });
  const removing = useMutation(actMutation(kind));

  const act = useConfirmAct(
    removing,
    {
      send: () =>
        asked === undefined
          ? Promise.resolve(ANSWER_ACCEPTED)
          : written(removing.mutateAsync({ workspaceId, id: asked.id })),
      answered: () => ANSWER_ACCEPTED,
    },
    { answered: (sent) => sent ?? ANSWER_ACCEPTED, said: refusalToast },
  );

  const confirm = useConfirmDialog(
    { subject: asked !== undefined, surfaceOpen: true },
    act,
    confirmFailure(FAILURE_SURFACE.WORKSPACE_RULE_WRITE),
  );

  return {
    confirm,
    ask: (rule: WorkspaceRule) => {
      setAsked(rule);
      confirm.ask();
    },
  };
}

function pinnedMenu(doors: {
  onEdit: () => void;
  onCopy: () => void;
  onDelete: () => void;
}): readonly (readonly MenuAction[])[] {
  return [
    [
      { label: RULE_ACT.EDIT, icon: <GLYPH.RENAME />, onSelect: doors.onEdit },
      { label: RULE_ACT.COPY, icon: <GLYPH.COPY />, onSelect: doors.onCopy },
    ],
    [{ label: RULE_ACT.DELETE, icon: <TrashIcon />, danger: true, onSelect: doors.onDelete }],
  ];
}

function proposedMenu(
  full: boolean,
  doors: { onEditThenPin: () => void; onCopy: () => void; onDismiss: () => void },
): readonly (readonly MenuAction[])[] {
  return [
    [
      {
        label: RULE_ACT.EDIT_THEN_PIN,
        icon: <GLYPH.RENAME />,
        disabled: full,
        detail: full ? RULES_PAGE_WORDS.FULL : undefined,
        onSelect: doors.onEditThenPin,
      },
      { label: RULE_ACT.COPY, icon: <GLYPH.COPY />, onSelect: doors.onCopy },
    ],
    [{ label: RULE_ACT.DISMISS, icon: <TrashIcon />, danger: true, onSelect: doors.onDismiss }],
  ];
}

function RuleList({
  readerId,
  workspaceId,
  rules,
  workspaceStep,
}: {
  readerId: string | undefined;
  workspaceId: string;
  rules: WorkspaceRulesAnswer;
  workspaceStep: string;
}): React.JSX.Element {
  const { pinned, proposed } = rules;
  const full = pinned.length >= WORKSPACE_RULE_BOUNDS.MAX_PINNED;
  const standing = new Set([...pinned, ...proposed].map((rule) => rule.id));
  const editor = useRuleEditor(workspaceId, standing);
  const deletion = useRuleRemoval(workspaceId, ACT_KIND.WORKSPACE_RULE_DELETE);
  const dismissal = useRuleRemoval(workspaceId, ACT_KIND.WORKSPACE_RULE_DISMISS);
  const pinRefusalToast = useRefusalToast(FAILURE_SURFACE.WORKSPACE_RULE_WRITE, { workspaceId });
  const pinning = useMutation(actMutation(ACT_KIND.WORKSPACE_RULE_APPROVE));
  const actorOf = useActorOf(readerId);
  const copy = useCopyToast();

  const pin = (rule: WorkspaceRule) =>
    void written(pinning.mutateAsync({ workspaceId, id: rule.id })).then(pinRefusalToast);

  return (
    <SettingsSection anchor={SETTINGS_SEARCH_ROW.RULES} frame={SETTINGS_SECTION_FRAME.NONE}>
      <Stack gap={GAP.SECTION}>
        <RulesMeter pinned={pinned.length} onAdd={editor.add} />
        {proposed.length === 0 ? null : (
          <SettingsSection {...settingsSectionHead(SECTION.RULES_PROPOSED)}>
            {proposed.map((rule) => (
              <MenuRow
                key={rule.id}
                thing={THING}
                actions={proposedMenu(full, {
                  onEditThenPin: () => editor.editThenPin(rule),
                  onCopy: () => copy(rule.text, RULE_COPIED),
                  onDismiss: () => dismissal.ask(rule),
                })}
                row={{
                  label: <RuleWords text={rule.text} />,
                  description: <ProposedLine rule={rule} workspaceStep={workspaceStep} />,
                  control: (
                    <Inline gap={GAP.CONTROL}>
                      <Button
                        variant={BUTTON_VARIANT.OUTLINE}
                        size={BUTTON_SIZE.COMPACT}
                        onClick={() => dismissal.ask(rule)}
                      >
                        {RULE_ACT.DISMISS}
                      </Button>
                      <FullTooltip full={full}>
                        <Button
                          variant={BUTTON_VARIANT.PRIMARY}
                          size={BUTTON_SIZE.COMPACT}
                          disabled={full}
                          focusableWhenDisabled
                          busy={pinning.isPending && pinning.variables.id === rule.id}
                          busyLabel={RULE_ACT.PINNING}
                          onClick={() => pin(rule)}
                        >
                          {RULE_ACT.PIN}
                        </Button>
                      </FullTooltip>
                    </Inline>
                  ),
                  controls: SETTINGS_ROW_CONTROLS.BESIDE_UNTIL_NARROW,
                  align: SETTINGS_ROW_ALIGN.FIRST_LINE,
                }}
              />
            ))}
          </SettingsSection>
        )}
        <SettingsSection {...settingsSectionHead(SECTION.RULES_PINNED)}>
          {pinned.length === 0 ? (
            <SettingsEmpty>{RULES_PAGE_WORDS.EMPTY}</SettingsEmpty>
          ) : (
            pinned.map((rule) => (
              <MenuRow
                key={rule.id}
                thing={THING}
                actions={pinnedMenu({
                  onEdit: () => editor.edit(rule),
                  onCopy: () => copy(rule.text, RULE_COPIED),
                  onDelete: () => deletion.ask(rule),
                })}
                row={{
                  label: <RuleWords text={rule.text} />,
                  description: (
                    <PinnedLines rule={rule} actorOf={actorOf} workspaceStep={workspaceStep} />
                  ),
                  align: SETTINGS_ROW_ALIGN.FIRST_LINE,
                }}
              />
            ))
          )}
        </SettingsSection>
      </Stack>
      <ConfirmDialog
        open
        confirm={deletion.confirm}
        question={{
          ...DELETE_RULE_QUESTION,
          loss: CONFIRM_LOSS.IRREVERSIBLE,
          replayUnmasked: true,
        }}
      />
      <ConfirmDialog
        open
        confirm={dismissal.confirm}
        question={{
          ...DISMISS_RULE_QUESTION,
          loss: CONFIRM_LOSS.IRREVERSIBLE,
          replayUnmasked: true,
        }}
      />
      {editor.card}
    </SettingsSection>
  );
}

export function RulesSection({
  signedIn,
  workspace,
  readerId,
  workspacesFailed,
  onRetryWorkspaces,
}: {
  signedIn: boolean;
  workspace: Workspace | undefined;
  readerId: string | undefined;
  workspacesFailed: boolean;
  onRetryWorkspaces: (() => void) | undefined;
}): React.JSX.Element {
  const rules = useQuery(workspaceRulesQuery(signedIn ? workspace?.id : undefined));
  const retryRules = useMutation(workspaceRulesRetryMutation());

  if (!signedIn) return <SettingsLine>{SIGNED_OUT_WORDS}</SettingsLine>;

  if (workspace === undefined) {
    return workspacesFailed ? (
      <ReadFailed
        line={PAGE_LINE.WORKSPACES_FAILED}
        surface={FAILURE_SURFACE.WORKSPACES_READ}
        error={undefined}
        onRetry={onRetryWorkspaces}
      />
    ) : (
      <RulesSkeleton label={PAGE_LINE.WORKSPACES_READING} />
    );
  }

  return rules.data !== undefined ? (
    <MemberDirectory workspace={workspace} readerId={readerId}>
      <ReplayMask>
        <RuleList
          key={workspace.id}
          readerId={readerId}
          workspaceId={workspace.id}
          rules={rules.data}
          workspaceStep={workspace.slug ?? workspace.id}
        />
      </ReplayMask>
    </MemberDirectory>
  ) : rules.isError ? (
    <ReadFailed
      line={RULES_PAGE_WORDS.FAILED}
      surface={FAILURE_SURFACE.WORKSPACE_RULES_READ}
      error={rules.error}
      about={{ workspaceId: workspace.id }}
      onRetry={() => retryRules.mutate({ workspaceId: workspace.id })}
    />
  ) : (
    <RulesSkeleton label={RULES_PAGE_WORDS.READING} />
  );
}
