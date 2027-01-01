import { type NativeModule, requireNativeModule } from "expo";

export interface KeptPhone {
  readonly origin: string;
  readonly deviceToken: string;
  readonly environment: string;
  readonly headers: Readonly<Record<string, string>>;
}

type LiveActivityEvents = {
  readonly onStartToken: (event: { readonly token: string }) => void;
  readonly onActivityToken: (event: { readonly token: string }) => void;
  readonly onActivityEnded: (event: { readonly token?: string | null }) => void;
  readonly onCallPress: (event: { readonly press: string; readonly agentId: string }) => void;
};

declare class LiveActivityModule extends NativeModule<LiveActivityEvents> {
  startFixture(contentState: string): Promise<void>;
  keepPhone(phone: string | null): void;
  syncAgents(contentState: string): Promise<void>;
  endAll(): Promise<void>;
  startCall(attributes: string, contentState: string): Promise<void>;
  updateCall(contentState: string): Promise<void>;
  endCall(): Promise<void>;
  reloadInboxWidget(): void;
  keepAgentsWidget(contentState: string): Promise<void>;
  beginBackgroundTask(name: string): number;
  endBackgroundTask(identifier: number): void;
  backgroundTimeRemaining(): Promise<number>;
}

export const liveActivityModule = requireNativeModule<LiveActivityModule>("LiveActivity");
