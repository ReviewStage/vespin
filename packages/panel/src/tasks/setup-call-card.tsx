import { SETUP_SCRIPT_TARGET } from "@repo/features/workspace-sandbox-setup-wire";
import {
  isRepositorySubPage,
  SETTINGS_SECTION,
  SETTINGS_VIEW,
  type SettingsLink,
} from "@repo/settings/settings-views";
import { SetupChangeCard, SetupChangeChip, SetupRepositoryChip } from "@repo/ui";
import { PlayIcon, ScrollTextIcon } from "@repo/ui/icons";
import type { UnparsedWireValue } from "@repo/wire";
import { type ReactNode, useMemo } from "react";
import { copyThroughShell } from "../copy-feedback.js";
import { useOpenSettings } from "../open-settings.js";
import { useRepositoryPictures } from "../repository-pictures.js";
import { PierreDiff, useDiffLook } from "./file-diff.js";
import { runActionGlyph } from "./run-action-shells.js";
import {
  RUN_ACTION_CHANGE,
  type RunActionChange,
  SETUP_CARD_KIND,
  type SetupDiff,
  type SetupRunActionCard,
  type SetupScriptCard,
  setupCallCard,
} from "./setup-call-card-model.js";

const SETUP_CALL_CARD_WORDS = {
  [SETUP_SCRIPT_TARGET.INSTALL]: "Install script",
  [SETUP_SCRIPT_TARGET.SETUP]: "Setup script",
  UNNAMED_ACTION: "Run action",
} as const;

const RUN_ACTION_TITLE = {
  [RUN_ACTION_CHANGE.ADDED]: "Added a run action",
  [RUN_ACTION_CHANGE.CHANGED]: "Changed a run action",
  [RUN_ACTION_CHANGE.REMOVED]: "Removed a run action",
} as const satisfies Record<RunActionChange, string>;

const RUN_ACTION_ASKED = {
  [RUN_ACTION_CHANGE.ADDED]: "Asked to add a run action",
  [RUN_ACTION_CHANGE.CHANGED]: "Asked to change a run action",
  [RUN_ACTION_CHANGE.REMOVED]: "Asked to remove a run action",
} as const satisfies Record<RunActionChange, string>;

const RUN_ACTION_PROPOSED = {
  [RUN_ACTION_CHANGE.ADDED]: "Add a run action",
  [RUN_ACTION_CHANGE.CHANGED]: "Change a run action",
  [RUN_ACTION_CHANGE.REMOVED]: "Remove a run action",
} as const satisfies Record<RunActionChange, string>;

const DIFF_CLASS =
  "diff-view setup-call-diff flex-none overflow-y-visible bg-card-code select-text";

function SetupCallDiff({ diff }: { diff: SetupDiff }): ReactNode {
  const look = useDiffLook(false);

  const whole = useMemo(
    () => ({ before: diff.before, after: diff.after }),
    [diff.before, diff.after],
  );

  if (diff.before === "" && diff.after === "") return null;

  return (
    <PierreDiff
      patch={`diff --git a/${diff.name} b/${diff.name}\n--- a/${diff.name}\n+++ b/${diff.name}\n`}
      look={look}
      whole={whole}
      className={DIFF_CLASS}
    />
  );
}

function ScriptCard({
  card,
  lead,
  onSettings,
}: {
  card: SetupScriptCard;
  lead?: ReactNode;
  onSettings: () => void;
}): ReactNode {
  const pictures = useRepositoryPictures();

  return (
    <SetupChangeCard
      glyph={<ScrollTextIcon />}
      title={SETUP_CALL_CARD_WORDS[card.target]}
      chip={
        card.repository === undefined ? undefined : (
          <SetupRepositoryChip repository={card.repository} pictures={pictures} />
        )
      }
      body={<SetupCallDiff diff={card.diff} />}
      copied={card.script === "" ? undefined : card.script}
      refusal={card.refusal}
      lead={lead}
      onSettings={onSettings}
      copy={copyThroughShell}
    />
  );
}

function RunActionCard({
  card,
  asked = false,
  lead,
  onSettings,
}: {
  card: SetupRunActionCard;
  asked?: boolean;
  lead?: ReactNode;
  onSettings: () => void;
}): ReactNode {
  return (
    <SetupChangeCard
      glyph={<PlayIcon />}
      title={
        (asked
          ? RUN_ACTION_PROPOSED
          : card.refusal === undefined
            ? RUN_ACTION_TITLE
            : RUN_ACTION_ASKED)[card.change]
      }
      chip={
        <SetupChangeChip glyph={runActionGlyph(card.icon)}>
          {card.label ?? SETUP_CALL_CARD_WORDS.UNNAMED_ACTION}
        </SetupChangeChip>
      }
      body={<SetupCallDiff diff={card.diff} />}
      copied={card.command}
      refusal={card.refusal}
      lead={lead}
      onSettings={onSettings}
      copy={copyThroughShell}
    />
  );
}

function setupSettingsLink(card: SetupScriptCard | SetupRunActionCard): SettingsLink {
  if (card.kind === SETUP_CARD_KIND.SCRIPT && card.target === SETUP_SCRIPT_TARGET.INSTALL) {
    return { page: SETTINGS_VIEW.ENVIRONMENT, section: SETTINGS_SECTION.ENVIRONMENT_INSTALL };
  }

  if (card.repository !== undefined && isRepositorySubPage(card.repository)) {
    return { page: SETTINGS_VIEW.ENVIRONMENT, sub: card.repository };
  }

  return { page: SETTINGS_VIEW.ENVIRONMENT, section: SETTINGS_SECTION.ENVIRONMENT_REPOSITORIES };
}

export function SetupCallCard({
  tool,
  input,
  output,
}: {
  tool: string;
  input: UnparsedWireValue | undefined;
  output: UnparsedWireValue | undefined;
}): ReactNode {
  const openSettings = useOpenSettings();
  const card = setupCallCard({ tool, input, output });

  if (card === undefined) return null;

  const onSettings = () => openSettings(setupSettingsLink(card));

  return (
    <div className="mt-list-gap mr-0 mb-item-gap ml-transcript-gutter">
      {card.kind === SETUP_CARD_KIND.SCRIPT ? (
        <ScriptCard card={card} onSettings={onSettings} />
      ) : (
        <RunActionCard card={card} onSettings={onSettings} />
      )}
    </div>
  );
}

export function SetupProposalCard({
  tool,
  input,
  output,
  asked,
  lead,
}: {
  tool: string;
  input: UnparsedWireValue | undefined;
  output: UnparsedWireValue | undefined;
  asked: boolean;
  lead: ReactNode;
}): ReactNode {
  const openSettings = useOpenSettings();
  const card = setupCallCard({ tool, input, output });

  if (card === undefined) return null;

  const onSettings = () => openSettings(setupSettingsLink(card));

  return (
    <div className="min-w-0 pt-tight-gap">
      {card.kind === SETUP_CARD_KIND.SCRIPT ? (
        <ScriptCard card={card} lead={lead} onSettings={onSettings} />
      ) : (
        <RunActionCard card={card} asked={asked} lead={lead} onSettings={onSettings} />
      )}
    </div>
  );
}
