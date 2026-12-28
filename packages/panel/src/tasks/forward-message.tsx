import { FEATURE_FLAG } from "@repo/features/feature-flags";
import type { LinkedMessageKey } from "@repo/features/message-preview-wire";
import { shortcutMatches } from "@repo/settings/shortcuts";
import { BUTTON_SIZE, MoreButton, moreLabel, useMenu } from "@repo/ui";
import { ForwardIcon } from "@repo/ui/icons";
import { isTypingKey } from "@repo/ui/typing-target";
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { MessageAction } from "../ai-elements/message.js";
import { overlayHoldsKeyboard } from "../app-commands.js";
import { useLinkWorkspace } from "../copy-link-item.js";
import { ActionMenu, type MenuAction } from "../desktop/action-menu.js";
import { useFeatureFlag } from "../feature-flags.js";
import { useHeldThroughExit } from "../use-held-through-exit.js";
import { ForwardDialog, type Forwarding } from "./forward-dialog.js";
import { MESSAGE_MENU_CHORD } from "./message-menu-chords.js";

const FORWARD = "Forward";

const FORWARD_ATTRIBUTE = "data-forward-message";

const MESSAGE = ".ui-message";

const THING = "Message";

const marked = new WeakMap<Element, () => void>();

const ForwardContext = createContext<((forwarding: Forwarding) => void) | undefined>(undefined);

function messageAt(target: EventTarget | null): Element | null {
  return target instanceof Element && target.isConnected ? target.closest(MESSAGE) : null;
}

function useForwardKey(): void {
  const pointed = useRef<EventTarget | null>(null);
  useEffect(() => {
    const point = (event: PointerEvent) => {
      pointed.current = event.target;
    };

    const leave = () => {
      pointed.current = null;
    };

    const press = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || isTypingKey(event)) return;

      if (!shortcutMatches(MESSAGE_MENU_CHORD.FORWARD, event) || overlayHoldsKeyboard()) return;
      const message = messageAt(event.target) ?? messageAt(pointed.current);
      const mark = message?.querySelector(`[${FORWARD_ATTRIBUTE}]`);
      const forward = mark == null ? undefined : marked.get(mark);

      if (forward === undefined) return;
      event.preventDefault();
      forward();
    };

    document.addEventListener("pointerover", point);
    document.documentElement.addEventListener("pointerleave", leave);
    window.addEventListener("keydown", press);

    return () => {
      document.removeEventListener("pointerover", point);
      document.documentElement.removeEventListener("pointerleave", leave);
      window.removeEventListener("keydown", press);
    };
  }, []);
}

export function ForwardProvider({
  readerId,
  children,
}: {
  readerId: string | undefined;
  children: ReactNode;
}): ReactNode {
  const [forwarding, setForwarding] = useState<Forwarding | undefined>(undefined);
  const { held, onExited } = useHeldThroughExit(forwarding);
  useForwardKey();

  return (
    <ForwardContext value={setForwarding}>
      {children}
      {held === undefined ? null : (
        <ForwardDialog
          key={`${held.linked.agentId}/${held.linked.messageId}`}
          forwarding={held}
          readerId={readerId}
          open={forwarding !== undefined}
          onClose={() => setForwarding((now) => (now === held ? undefined : now))}
          onExited={onExited}
        />
      )}
    </ForwardContext>
  );
}

export function useForward(linked: LinkedMessageKey | undefined): (() => void) | undefined {
  const open = useContext(ForwardContext);
  const workspace = useLinkWorkspace();
  const forwards = useFeatureFlag(FEATURE_FLAG.MESSAGE_FORWARDING) === true;

  if (!forwards || open === undefined || workspace === undefined || linked === undefined)
    return undefined;
  const { agentId, messageId } = linked;

  return () => open({ linked: { agentId, messageId }, workspace });
}

export function forwardItem(forward: (() => void) | undefined): MenuAction | undefined {
  return forward === undefined
    ? undefined
    : {
        label: FORWARD,
        icon: <ForwardIcon aria-hidden="true" />,
        onSelect: forward,
        chord: MESSAGE_MENU_CHORD.FORWARD,
      };
}

export function ForwardMark({ forward }: { forward: (() => void) | undefined }): ReactNode {
  const mark = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (mark.current !== null && forward !== undefined) marked.set(mark.current, forward);
  }, [forward]);

  return forward === undefined ? null : <span ref={mark} hidden {...{ [FORWARD_ATTRIBUTE]: "" }} />;
}

export function ForwardMenuAction({ forward }: { forward: (() => void) | undefined }): ReactNode {
  const more = useMenu(true);
  const item = forwardItem(forward);

  if (item === undefined) return null;

  return (
    <>
      <ForwardMark forward={forward} />
      <MessageAction
        render={<MoreButton thing={THING} size={BUTTON_SIZE.COMPACT} {...more.trigger()} />}
      />
      {more.drawn === undefined ? null : (
        <ActionMenu
          label={moreLabel(THING)}
          menu={more.drawn}
          groups={[[item]]}
          onClose={more.close}
        />
      )}
    </>
  );
}
