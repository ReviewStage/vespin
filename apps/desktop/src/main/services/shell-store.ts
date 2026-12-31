import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { idleUpdateSnapshot } from "@repo/host/update-service";
import { MICROPHONE_STATUS } from "@repo/settings/microphone";
import type { NotificationsStatus } from "@repo/settings/settings-controls";
import { keepIdentity } from "@repo/wire";
import { type Context, Effect, type Stream, SubscriptionRef } from "effect";
import type { FollowedState, ShellSlices } from "../../host/host-contract";

export type ShellState = ShellSlices &
  Pick<FollowedState, "account"> & {
    readonly [Field in Exclude<keyof FollowedState, "account">]?: FollowedState[Field] | undefined;
  };

export function initialShellSlices(config: {
  readonly appVersion: string;
  readonly installSupported: boolean;
  readonly notifications: NotificationsStatus;
}): ShellSlices {
  return {
    update: idleUpdateSnapshot(config.appVersion, config.installSupported),
    audio: { microphoneStatus: MICROPHONE_STATUS.NOT_DETERMINED },
    notifications: { status: config.notifications },
    voiceCall: null,
    permissionCoach: null,
  };
}

export class ShellStore {
  readonly #ref: SubscriptionRef.SubscriptionRef<ShellState>;
  readonly #services: Context.Context<never>;
  readonly #tellHost: (moved: Partial<ShellSlices>) => void;

  constructor(
    initial: ShellSlices,
    services: Context.Context<never>,
    tellHost: (moved: Partial<ShellSlices>) => void,
  ) {
    this.#services = services;
    this.#tellHost = tellHost;
    this.#ref = Effect.runSyncWith(services)(
      SubscriptionRef.make<ShellState>({
        ...initial,
        account: { status: ACCOUNT_STATUS.SIGNED_OUT },
      }),
    );
  }

  snapshot(): ShellState {
    return SubscriptionRef.getUnsafe(this.#ref);
  }

  slices(): ShellSlices {
    const { update, audio, notifications, voiceCall, permissionCoach } = this.snapshot();

    return { update, audio, notifications, voiceCall, permissionCoach };
  }

  get changes(): Stream.Stream<ShellState> {
    return SubscriptionRef.changes(this.#ref);
  }

  update(moved: Partial<ShellSlices>): void {
    if (this.#move(moved)) this.#tellHost(moved);
  }

  follow({ run, account, settings, workspaceId }: FollowedState): void {
    this.#move({ run, account, settings, workspaceId });
  }

  #move(moved: Partial<ShellState>): boolean {
    const held = this.snapshot();
    const next = keepIdentity(held, { ...held, ...moved });

    if (next === held) return false;
    Effect.runSyncWith(this.#services)(SubscriptionRef.set(this.#ref, next));

    return true;
  }
}
