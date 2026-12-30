export interface SessionReplayBootstrap {
  permitted: boolean;
  flags: boolean;
  appVersion: string;
  packaged: boolean;
  accountId?: string | undefined;
  name?: string | undefined;
  email?: string | undefined;
}
