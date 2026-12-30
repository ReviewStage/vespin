import type { InboxWidgetSource } from "@repo/features/inbox-widget-model";

interface InboxWidgetPort {
  readonly keep: (source: InboxWidgetSource) => void;
  readonly whenIdle: (then: () => void) => void;
}

export interface InboxWidgetWaiting {
  readonly hold: (source: InboxWidgetSource) => void;
  readonly keepSoon: (source: InboxWidgetSource) => void;
  readonly keepNow: () => void;
  readonly drop: () => void;
}

export function inboxWidgetWaitingOver({ keep, whenIdle }: InboxWidgetPort): InboxWidgetWaiting {
  let waiting: InboxWidgetSource | undefined;
  let scheduled = false;

  const hold = (source: InboxWidgetSource) => {
    waiting = source;
  };

  const keepNow = () => {
    const source = waiting;
    waiting = undefined;

    if (source !== undefined) keep(source);
  };

  return {
    hold,
    keepSoon: (source) => {
      hold(source);

      if (scheduled) return;
      scheduled = true;

      whenIdle(() => {
        scheduled = false;
        keepNow();
      });
    },
    keepNow,
    drop: () => {
      waiting = undefined;
    },
  };
}
