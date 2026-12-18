import { ReplayPrivate } from "../../session-replay-marks.js";
import { BUTTON_SIZE, BUTTON_VARIANT, Button } from "../button/button.js";
import { PAGE_THUMB_FIT, PAGE_THUMB_SIZE, PageThumb } from "../page-thumb/page-thumb.js";
import { TEXT_ELEMENT, TEXT_TONE, TEXT_VARIANT, Text } from "../text/text.js";
import { TEXT_BUTTON_TONE, TextButton } from "../text-button/text-button.js";
import {
  CALL_SHARE_LABEL,
  CALL_SHARE_STATE,
  CALL_SHARE_SURFACE,
  type CallShare,
  type CallShareLive,
  type CallShareSurface,
  callShareLive,
} from "./call-controls.js";

const SHARE_WORDS = {
  CHANGE: "Change",
  POP_OUT: "Pop out",
  STOP: "Stop",
  HIDDEN: "Hidden from the share",
  BLOCKED: "Allow Screen Recording to share a window.",
  OPEN_SETTINGS: "Open Settings",
  CALL_GOES_ON: "The call continues.",
  RECORDING_OFF: "Screen Recording is off",
} as const;

const SEEN_SURFACE = {
  [CALL_SHARE_SURFACE.WINDOW]: "this window",
  [CALL_SHARE_SURFACE.SCREEN]: "this display",
  [CALL_SHARE_SURFACE.TAB]: "this tab",
} as const satisfies Record<CallShareSurface, string>;

const UNNAMED_SURFACE = {
  [CALL_SHARE_SURFACE.WINDOW]: "a window",
  [CALL_SHARE_SURFACE.SCREEN]: "your screen",
  [CALL_SHARE_SURFACE.TAB]: "a tab",
} as const satisfies Record<CallShareSurface, string>;

function callShareWords(live: CallShareLive): string {
  const { surface, name } = live.source;
  const shown = surface === CALL_SHARE_SURFACE.TAB ? undefined : name;

  return `Sharing ${shown ?? UNNAMED_SURFACE[surface]}`;
}

function seenWords(agentName: string, live: CallShareLive): string {
  if (live.state === CALL_SHARE_STATE.STARTING) return CALL_SHARE_LABEL.STARTING;

  return `${agentName} sees ${SEEN_SURFACE[live.source.surface]}`;
}

const STRIP = "ui-call-share-strip flex min-w-0 items-start gap-ui-8 pb-ui-8 animate-arrive";

const STRIP_WORDS = "flex min-w-0 flex-1 flex-col";

const STRIP_ACTS = "flex min-w-0 flex-wrap items-center gap-x-ui-12";

function StripActs({ live }: { live: CallShareLive }): React.JSX.Element {
  const sharing = live.state === CALL_SHARE_STATE.SHARING ? live : undefined;

  return (
    <span className={STRIP_ACTS}>
      {sharing?.onChange === undefined ? null : (
        <TextButton tone={TEXT_BUTTON_TONE.QUIET} onClick={sharing.onChange}>
          {SHARE_WORDS.CHANGE}
        </TextButton>
      )}
      {sharing?.onPopOut === undefined ? null : (
        <TextButton tone={TEXT_BUTTON_TONE.QUIET} onClick={sharing.onPopOut}>
          {SHARE_WORDS.POP_OUT}
        </TextButton>
      )}
      <TextButton tone={TEXT_BUTTON_TONE.QUIET} onClick={live.onStop}>
        {SHARE_WORDS.STOP}
      </TextButton>
    </span>
  );
}

export function CallShareStrip({
  agentName,
  share,
}: {
  agentName: string;
  share: CallShare | undefined;
}): React.JSX.Element | null {
  const live = callShareLive(share);

  if (live === undefined) return null;

  return (
    <ReplayPrivate>
      <div className={STRIP}>
        <PageThumb
          size={PAGE_THUMB_SIZE.ROW}
          fit={PAGE_THUMB_FIT.CONTAIN}
          stream={live.source.preview}
        />
        <span className={STRIP_WORDS}>
          <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.LABEL} truncate>
            {callShareWords(live)}
          </Text>
          <Text
            as={TEXT_ELEMENT.SPAN}
            variant={TEXT_VARIANT.CAPTION}
            tone={TEXT_TONE.MUTED}
            truncate
          >
            {seenWords(agentName, live)}
          </Text>
          <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
            <StripActs live={live} />
          </Text>
        </span>
      </div>
    </ReplayPrivate>
  );
}

const NOTE = "ui-call-share-note flex flex-col items-start gap-ui-6 pb-ui-8 animate-arrive";

const NOTE_ACTS = "flex flex-wrap items-center gap-x-ui-8 gap-y-ui-4";

export function CallShareNote({
  share,
}: {
  share: CallShare | undefined;
}): React.JSX.Element | null {
  if (share?.state !== CALL_SHARE_STATE.BLOCKED) return null;

  return (
    <div className={NOTE}>
      <Text variant={TEXT_VARIANT.CAPTION}>{SHARE_WORDS.BLOCKED}</Text>
      <span className={NOTE_ACTS}>
        <Button
          variant={BUTTON_VARIANT.OUTLINE}
          size={BUTTON_SIZE.COMPACT}
          onClick={share.onOpenSettings}
        >
          {SHARE_WORDS.OPEN_SETTINGS}
        </Button>
        <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
          {SHARE_WORDS.CALL_GOES_ON}
        </Text>
      </span>
    </div>
  );
}

const WINDOW_LINE = "ui-call-share-window-line flex min-w-0 items-baseline gap-ui-4";

type CallShareCaptioned = Exclude<CallShare, { readonly state: typeof CALL_SHARE_STATE.IDLE }>;

export function callShareCaptioned(share: CallShare | undefined): CallShareCaptioned | undefined {
  return share === undefined || share.state === CALL_SHARE_STATE.IDLE ? undefined : share;
}

function WindowLineWords({ share }: { share: CallShareCaptioned }): React.JSX.Element {
  if (share.state === CALL_SHARE_STATE.BLOCKED) {
    return (
      <>
        <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.INHERIT} truncate>
          {SHARE_WORDS.RECORDING_OFF}
        </Text>
        <span className="flex-none" aria-hidden="true">
          ·
        </span>
        <span className="flex-none">
          <TextButton tone={TEXT_BUTTON_TONE.QUIET} onClick={share.onOpenSettings}>
            {SHARE_WORDS.OPEN_SETTINGS}
          </TextButton>
        </span>
      </>
    );
  }

  return (
    <>
      <ReplayPrivate>
        <Text
          as={TEXT_ELEMENT.SPAN}
          variant={TEXT_VARIANT.INHERIT}
          tone={TEXT_TONE.DEFAULT}
          truncate
        >
          {callShareWords(share)}
        </Text>
      </ReplayPrivate>
      <span className="flex-none" aria-hidden="true">
        ·
      </span>
      <span className="flex-none">{SHARE_WORDS.HIDDEN}</span>
    </>
  );
}

export function CallShareWindowLine({ share }: { share: CallShareCaptioned }): React.JSX.Element {
  return (
    <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
      <span className={WINDOW_LINE}>
        <WindowLineWords share={share} />
      </span>
    </Text>
  );
}
