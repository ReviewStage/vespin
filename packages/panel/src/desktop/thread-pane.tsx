import { APP_COMMAND } from "@repo/settings/shortcuts";
import {
  BACK_BUTTON_LOOK,
  BackButton,
  IconButton,
  NO_BACK_KEY,
  PANE_BAR_SIZE,
  PaneBar,
  Tooltip,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { type InboxThreadStripTab, TAB_WORDS, type ThreadStripTab } from "@repo/ui/tab-strip-model";
import type { ReactNode } from "react";
import { FindScope } from "../find-in-tab.js";

export const THREAD_PANE_WORDS = {
  RESIZE: "Resize thread",
  CLOSE: "Close thread",
  BACK: "Messages",
  BACK_PLACE: "messages",
} as const;

export function ThreadPane({
  tab,
  alone,
  findable,
  standing,
  detail,
  back,
  onClose,
  children,
}: {
  tab: ThreadStripTab | InboxThreadStripTab;
  alone: boolean;
  findable: boolean;
  standing: ReactNode;
  detail?: ReactNode;
  back: { readonly label: string; readonly place: string };
  onClose: () => void;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <FindScope
      className="manager-thread-pane flex min-h-0 min-w-0 flex-1 flex-col"
      data-thread-pane=""
      active={findable}
      subject={{ task: "", tab }}
    >
      <PaneBar
        size={PANE_BAR_SIZE.HEAD}
        start={
          <>
            {alone ? (
              <BackButton
                look={BACK_BUTTON_LOOK.GLYPH}
                label={back.label}
                place={back.place}
                command={NO_BACK_KEY}
                onBack={onClose}
              />
            ) : undefined}
            {standing}
          </>
        }
        title={TAB_WORDS.THREAD}
        titleReplayUnmasked
        detail={detail}
        end={
          <Tooltip label={THREAD_PANE_WORDS.CLOSE} command={APP_COMMAND.CLOSE_THREAD}>
            <IconButton icon={<GLYPH.CLOSE />} label={THREAD_PANE_WORDS.CLOSE} onClick={onClose} />
          </Tooltip>
        }
      />
      {children}
    </FindScope>
  );
}
