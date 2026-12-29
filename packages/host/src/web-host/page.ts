import type {
  ProductEvent,
  ProductEventPropertiesFor,
  ProductSurfaceEventName,
} from "@repo/features/analytics";
import type { FeedBadge } from "@repo/features/inbox-feed-model";
import type { TerminalPortTicket } from "@repo/features/terminal-acts";
import type { NotificationsStatus } from "@repo/settings/settings-controls";
import type { CompletionSound } from "@repo/wire/app-settings";
import { Effect, Queue, Stream } from "effect";
import type { HostOperator } from "../host-operator.js";

type Answered<Value> = Value | Promise<Value>;

interface PageNotice {
  readonly id: number;
  readonly title: string;
  readonly body: string;
}

export interface HostPage {
  readonly currentAddress: () => Answered<string>;
  readonly leaveFor: (url: string, signingIn: boolean) => Answered<void>;
  readonly takeSignInLeft: () => Answered<boolean>;
  readonly open: (url: string, press?: string) => Answered<void>;
  readonly openMail: (url: string) => Answered<void>;
  readonly reload: () => Answered<void>;
  readonly askUpdate: () => Answered<void>;
  readonly focus: () => Answered<void>;
  readonly notice: (notice: PageNotice) => Answered<void>;
  readonly badge: (badge: FeedBadge) => Answered<void>;
  readonly chime: (sound: CompletionSound) => Answered<void>;
  readonly count: (event: ProductEvent) => Answered<void>;
  readonly attachTerminal: (ticket: TerminalPortTicket, port: MessagePort) => Answered<void>;
  readonly copyText: (words: string) => Answered<void>;
  readonly copyImage: (png: string) => Answered<void>;
  readonly copyRich: (copied: {
    readonly html: string;
    readonly text: string;
    readonly png?: string | undefined;
  }) => Answered<void>;
  readonly saveFile: (file: { readonly name: string; readonly text: string }) => Answered<boolean>;
}

type SurfaceEvent = (host: Pick<HostOperator, "recordEvent">) => Effect.Effect<void>;

export interface PageTells {
  readonly online: (online: boolean) => void;
  readonly shown: (shown: boolean) => void;
  readonly fullScreen: (fullScreen: boolean) => void;
  readonly notifications: (status: NotificationsStatus) => void;
  readonly revisited: () => void;
  readonly filesChanged: () => void;
  readonly drawn: () => void;
  readonly noticeClicked: (id: number) => void;
  readonly surfaceEvent: <Name extends ProductSurfaceEventName>(
    name: Name,
    properties: ProductEventPropertiesFor<Name>,
  ) => void;
}

interface Heard<Value> {
  readonly tell: (value: Value) => void;
  readonly onTold: (listener: (value: Value) => void) => () => void;
}

function heard<Value>(): Heard<Value> {
  const listeners = new Set<(value: Value) => void>();

  return {
    tell: (value) => {
      for (const listener of [...listeners]) listener(value);
    },
    onTold: (listener) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
  };
}

interface Standing<Value> extends Heard<Value> {
  readonly now: () => Value | undefined;
}

function standing<Value>(): Standing<Value> {
  const { tell, onTold } = heard<Value>();
  let now: { readonly value: Value } | undefined;

  return {
    now: () => now?.value,
    tell: (value) => {
      now = { value };
      tell(value);
    },
    onTold: (listener) => {
      if (now !== undefined) listener(now.value);

      return onTold(listener);
    },
  };
}

export function toldStream<Value>({ onTold }: Heard<Value>): Stream.Stream<Value> {
  return Stream.callback<Value>((queue) =>
    Effect.acquireRelease(
      Effect.sync(() => onTold((value) => Queue.offerUnsafe(queue, value))),
      (stop) => Effect.sync(stop),
    ),
  );
}

export function pageHeard() {
  const online = standing<boolean>();
  const shown = standing<boolean>();
  const fullScreen = standing<boolean>();
  const notifications = standing<NotificationsStatus>();
  const drawn = standing<true>();
  const revisited = heard<void>();
  const filesChanged = heard<void>();
  const noticeClicked = heard<number>();
  const surfaceEvent = heard<SurfaceEvent>();

  const tells: PageTells = {
    online: online.tell,
    shown: shown.tell,
    fullScreen: fullScreen.tell,
    notifications: notifications.tell,
    revisited: () => revisited.tell(),
    filesChanged: () => filesChanged.tell(),
    drawn: () => drawn.tell(true),
    noticeClicked: noticeClicked.tell,
    surfaceEvent: (name, properties) =>
      surfaceEvent.tell((host) => host.recordEvent(name, properties)),
  };

  return {
    tells,
    online,
    shown,
    fullScreen,
    notifications,
    drawn,
    revisited,
    filesChanged,
    noticeClicked,
    surfaceEvent,
  };
}

export type PageHeard = ReturnType<typeof pageHeard>;
