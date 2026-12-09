import {
  TERMINAL_CONNECTION,
  TERMINAL_FLOW,
  TERMINAL_PORT_MESSAGE,
  type TerminalConnection,
  type TerminalPortInbound,
  terminalPortOutboundSchema,
} from "@repo/features/terminal-acts";
import { Store } from "@tanstack/react-store";
import { Option, Schema } from "effect";
import type { TerminalHandle, TerminalModule, TerminalSize } from "../terminal/contract.js";
import { onTerminalPort } from "../terminal/terminal-port.js";
import {
  TERMINAL_ACTION,
  TERMINAL_STATE,
  TERMINAL_UNREACHED,
  type TerminalAction,
  type TerminalState,
  terminalLook,
} from "./terminal-model.js";

const readOutbound = Schema.decodeUnknownOption(terminalPortOutboundSchema);

const RETURN = "\r";

export const SERVICE_UNREACHED: TerminalState = {
  kind: TERMINAL_STATE.UNREACHABLE,
  why: TERMINAL_UNREACHED.SERVICE,
};

type ShellOpened = { readonly terminalId: string } | { readonly state: TerminalState };

type ShellAttached = { readonly asked: true } | { readonly state: TerminalState };

export interface ShellLink {
  readonly agentId: string;
  readonly readOnly?: boolean;
  readonly convertEol?: boolean;
  readonly open?: (size: TerminalSize) => Promise<ShellOpened>;
  readonly attach: (terminalId: string, size: TerminalSize) => Promise<ShellAttached>;
  readonly stateOf: (
    connection: TerminalConnection,
    code: number | undefined,
  ) => TerminalState | undefined;
  readonly ended: (session: TerminalSession) => void;
  readonly resume?: () => Promise<TerminalState | undefined>;
  readonly close?: (terminalId: string) => void;
}

function inputMessages(data: string): TerminalPortInbound[] {
  const messages: TerminalPortInbound[] = [];
  let at = 0;

  while (at < data.length) {
    let end = Math.min(at + TERMINAL_FLOW.MAX_INPUT_CHARS, data.length);

    if (end < data.length && isHighSurrogate(data.charCodeAt(end - 1))) end -= 1;
    messages.push({ type: TERMINAL_PORT_MESSAGE.INPUT, data: data.slice(at, end) });
    at = end;
  }

  return messages;
}

function isHighSurrogate(unit: number): boolean {
  return unit >= 0xd800 && unit <= 0xdbff;
}

function returnAction(state: TerminalState): TerminalAction | undefined {
  switch (state.kind) {
    case TERMINAL_STATE.RECONNECTING:
    case TERMINAL_STATE.UNREACHABLE:
      return TERMINAL_ACTION.RETRY;
    default:
      return undefined;
  }
}

export class TerminalSession {
  readonly link: ShellLink;
  readonly states = new Store<TerminalState>({ kind: TERMINAL_STATE.CONNECTING });
  #screen: TerminalHandle | undefined;
  #size: TerminalSize | undefined;
  #terminalId: string | undefined;
  #awaiting: string | undefined;
  #counted: string | undefined;
  #asked = 0;
  #arrived = 0;
  #port: MessagePort | undefined;
  #typed: string[] = [];
  #unacked = 0;
  #shown = false;
  #resumed = false;
  #openLink: (url: string) => void = () => undefined;

  constructor(link: ShellLink, terminalId: string | undefined) {
    this.link = link;
    this.#terminalId = terminalId;
  }

  get state(): TerminalState {
    return this.states.state;
  }

  get terminalId(): string | undefined {
    return this.#terminalId;
  }

  get screen(): TerminalHandle | undefined {
    return this.#screen;
  }

  set openLink(opener: (url: string) => void) {
    this.#openLink = opener;
  }

  show(module: TerminalModule, host: HTMLElement): void {
    this.#shown = true;
    this.#screen ??= module.create({
      onInput: (data) => this.#input(data),
      onResize: (size) => this.#resized(size),
      onLink: (url) => this.#openLink(url),
      convertEol: this.link.convertEol === true,
    });
    this.#screen.attach(host);
    this.#screen.dim(terminalLook(this.state).dim);

    if (this.state.kind === TERMINAL_STATE.STOPPED) this.#enter(this.state);
  }

  hide(): void {
    this.#shown = false;
    this.#screen?.detach();
  }

  act(_action: TerminalAction): void {
    this.#screen?.focus();
    this.#resumed = false;
    this.#letGo();
    this.connect();
  }

  connect(): void {
    const size = this.#size;

    if (size === undefined) return;
    this.#letGo();
    this.#enter({ kind: TERMINAL_STATE.CONNECTING });
    const terminalId = this.#terminalId;

    if (terminalId === undefined) return void this.#open(size);
    this.#awaiting = terminalId;
    const asked = this.#ask(terminalId);
    this.link.attach(terminalId, size).then(
      (attached) => {
        if (!("state" in attached)) return;
        this.#refused(terminalId, asked);
        this.#enter(attached.state);
      },
      () => {
        this.#refused(terminalId, asked);
        this.#enter(SERVICE_UNREACHED);
      },
    );
  }

  replace(): void {
    this.#letGo();
    this.#terminalId = undefined;
    this.connect();
  }

  takes(agentId: string, terminalId: string): boolean {
    return (
      agentId === this.link.agentId && terminalId === this.#counted && this.#arrived < this.#asked
    );
  }

  attached(port: MessagePort): void {
    this.#arrived += 1;

    if (this.#arrived < this.#asked || this.#awaiting === undefined) {
      port.close();

      return;
    }

    this.#awaiting = undefined;
    this.#port = port;
    this.#unacked = 0;
    port.onmessage = (event) => {
      const message = readOutbound(event.data);

      if (Option.isSome(message)) this.#heard(message.value);
    };

    port.start();

    if (this.#size !== undefined) this.#post({ type: TERMINAL_PORT_MESSAGE.RESIZE, ...this.#size });

    for (const data of this.#typed.splice(0)) this.#send(data);
  }

  dispose(): void {
    this.#letGo();

    if (this.#terminalId !== undefined) this.link.close?.(this.#terminalId);
    this.#screen?.dispose();
    this.#screen = undefined;
  }

  detach(): void {
    if (this.#port !== undefined) this.#port.onmessage = null;
    this.#letGo();
    this.#typed = [];
    this.#size = undefined;
    this.#shown = false;
    this.#screen?.dispose();
    this.#screen = undefined;
    this.#enter({ kind: TERMINAL_STATE.CONNECTING });
  }

  #open(size: TerminalSize): void {
    this.link.open?.(size).then(
      (opened) => {
        if ("state" in opened) return this.#enter(opened.state);
        this.#terminalId = opened.terminalId;
        this.connect();
      },
      () => this.#enter(SERVICE_UNREACHED),
    );
  }

  async #resume(): Promise<void> {
    this.#resumed = true;
    this.#enter({ kind: TERMINAL_STATE.CONNECTING });

    try {
      const refused = await this.link.resume?.();

      if (refused !== undefined) return this.#enter(refused);
      this.#letGo();
      this.connect();
    } catch {
      this.#enter(SERVICE_UNREACHED);
    }
  }

  #ask(terminalId: string): number {
    if (terminalId !== this.#counted) {
      this.#counted = terminalId;
      this.#asked = 0;
      this.#arrived = 0;
    }

    this.#asked += 1;

    return this.#asked;
  }

  #refused(terminalId: string, asked: number): void {
    if (terminalId !== this.#counted || asked !== this.#asked) return;
    this.#counted = undefined;
    this.#asked = 0;
    this.#arrived = 0;
  }

  #letGo(): void {
    this.#port?.close();
    this.#port = undefined;
    this.#awaiting = undefined;
  }

  #enter(next: TerminalState): void {
    if (next.kind === TERMINAL_STATE.STOPPED && this.#shown) {
      if (!this.#resumed) return void this.#resume();

      return void this.#enter({
        kind: TERMINAL_STATE.UNREACHABLE,
        why: TERMINAL_UNREACHED.SANDBOX,
      });
    }

    if (next.kind === TERMINAL_STATE.ATTACHED) this.#resumed = false;
    this.#screen?.dim(terminalLook(next).dim);
    this.states.setState(() => next);
  }

  #resized(size: TerminalSize): void {
    const first = this.#size === undefined;
    this.#size = size;

    if (first) this.connect();
    else this.#post({ type: TERMINAL_PORT_MESSAGE.RESIZE, ...size });
  }

  #input(data: string): void {
    const state = this.state;
    const action = returnAction(state);

    if (this.link.readOnly === true && state.kind === TERMINAL_STATE.EXITED) return;

    if (state.kind === TERMINAL_STATE.EXITED) {
      this.link.ended(this);
    } else if (state.kind === TERMINAL_STATE.IDLE) {
      this.#letGo();
      this.connect();
    } else if (action !== undefined && this.#port === undefined) {
      if (data === RETURN) this.act(action);
    } else if (this.link.readOnly !== true) {
      this.#send(data);
    }
  }

  #send(data: string): void {
    if (this.#port === undefined) {
      this.#typed.push(data);

      return;
    }

    for (const message of inputMessages(data)) this.#post(message);
  }

  #post(message: TerminalPortInbound): void {
    this.#port?.postMessage(message);
  }

  #heard(message: Schema.Schema.Type<typeof terminalPortOutboundSchema>): void {
    if (message.type === TERMINAL_PORT_MESSAGE.OUTPUT) {
      this.#screen?.write(message.data, () => {
        this.#unacked += message.data.length;

        if (this.#unacked < TERMINAL_FLOW.ACK_EVERY_BYTES) return;
        this.#post({ type: TERMINAL_PORT_MESSAGE.ACK, bytes: this.#unacked });
        this.#unacked = 0;
      });

      return;
    }

    const next = this.link.stateOf(message.state, message.code);

    if (next === undefined || message.state === TERMINAL_CONNECTION.IDLE) this.#letGo();

    if (next === undefined && this.link.readOnly === true) {
      this.#enter({ kind: TERMINAL_STATE.EXITED, code: undefined });
    } else if (next === undefined) this.link.ended(this);
    else this.#enter(next);
  }
}

export const TERMINAL_KIND = {
  CLOUD: "cloud",
  LOCAL: "local",
} as const;

export type TerminalKind = (typeof TERMINAL_KIND)[keyof typeof TERMINAL_KIND];

type SessionsHeld = Map<TerminalKind, Map<string, Map<string, TerminalSession>>>;

export class TerminalSessions {
  readonly #held = new Map<string | undefined, SessionsHeld>();
  #account: string | undefined;
  #stopHearing: (() => void) | undefined;

  #every(): TerminalSession[] {
    return [...this.#held.values()].flatMap((kinds) =>
      [...kinds.values()].flatMap((agents) =>
        [...agents.values()].flatMap((shells) => [...shells.values()]),
      ),
    );
  }

  session(
    account: string | undefined,
    kind: TerminalKind,
    agentId: string,
    key: string,
    make: () => TerminalSession,
  ): TerminalSession {
    const kinds: SessionsHeld = this.#held.get(account) ?? new Map();
    this.#held.set(account, kinds);
    const agents = kinds.get(kind) ?? new Map<string, Map<string, TerminalSession>>();
    kinds.set(kind, agents);
    const held = agents.get(agentId) ?? new Map<string, TerminalSession>();
    agents.set(agentId, held);
    const found = held.get(key);

    if (found !== undefined) return found;
    const made = make();
    held.set(key, made);
    this.#stopHearing ??= onTerminalPort((ticket, port) => {
      const taker = this.#every().find((each) => each.takes(ticket.agentId, ticket.terminalId));

      if (taker === undefined) port.close();
      else taker.attached(port);
    });

    return made;
  }

  end(
    account: string | undefined,
    kind: TerminalKind,
    agentId: string,
    keys?: readonly string[],
  ): void {
    const agents = this.#held.get(account)?.get(kind);
    const held = agents?.get(agentId);

    if (held === undefined) return;

    for (const key of keys ?? [...held.keys()]) {
      held.get(key)?.dispose();
      held.delete(key);
    }

    if (held.size === 0) agents?.delete(agentId);

    if (this.#every().length > 0) return;
    this.#stopHearing?.();
    this.#stopHearing = undefined;
  }

  own(account: string | undefined): void {
    if (account === this.#account) return;
    this.#account = account;

    for (const [owner, kinds] of this.#held) {
      if (owner === account) continue;

      for (const agents of kinds.values()) {
        for (const shells of agents.values()) for (const each of shells.values()) each.detach();
      }
    }
  }

  dispose(): void {
    for (const each of this.#every()) each.dispose();
    this.#held.clear();
    this.#stopHearing?.();
    this.#stopHearing = undefined;
  }
}
