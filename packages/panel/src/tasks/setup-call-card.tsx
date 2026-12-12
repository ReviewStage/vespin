import { SETUP_SCRIPT_TARGET } from "@repo/features/workspace-sandbox-setup-wire";
import { SETTINGS_SECTION, SETTINGS_VIEW } from "@repo/settings/settings-views";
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

const DIFF_CLASS =
  "diff-view setup-call-diff flex-none overflow-y-visible bg-card-code select-text";

const SCRIPT_SECTION = {
  [SETUP_SCRIPT_TARGET.INSTALL]: SETTINGS_SECTION.ENVIRONMENT_INSTALL,
  [SETUP_SCRIPT_TARGET.SETUP]: SETTINGS_SECTION.ENVIRONMENT_SETUP,
} as const;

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
  onSettings,
}: {
  card: SetupScriptCard;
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
      onSettings={onSettings}
      copy={copyThroughShell}
    />
  );
}

function RunActionCard({
  card,
  onSettings,
}: {
  card: SetupRunActionCard;
  onSettings: () => void;
}): ReactNode {
  return (
    <SetupChangeCard
      glyph={<PlayIcon />}
      title={(card.refusal === undefined ? RUN_ACTION_TITLE : RUN_ACTION_ASKED)[card.change]}
      chip={
        <SetupChangeChip glyph={runActionGlyph(card.icon)}>
          {card.label ?? SETUP_CALL_CARD_WORDS.UNNAMED_ACTION}
        </SetupChangeChip>
      }
      body={<SetupCallDiff diff={card.diff} />}
      copied={card.command}
      refusal={card.refusal}
      onSettings={onSettings}
      copy={copyThroughShell}
    />
  );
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

  const section =
    card.kind === SETUP_CARD_KIND.SCRIPT
      ? SCRIPT_SECTION[card.target]
      : SETTINGS_SECTION.ENVIRONMENT_RUN_ACTIONS;

  const onSettings = () => openSettings({ page: SETTINGS_VIEW.ENVIRONMENT, section });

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
