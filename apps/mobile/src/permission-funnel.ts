import {
  PRODUCT_EVENT,
  PRODUCT_NOTIFICATION_PERMISSION,
  type ProductEvent,
  type ProductNotificationPermission,
} from "@repo/features/analytics";
import { moduleCode } from "./host/keychain-step.js";
import { failureWithoutToken, type PushFailure } from "./push-step.js";

export const PERMISSION_STEP = {
  READ: "read",
  ASK: "ask",
} as const;

export type PermissionStep = (typeof PERMISSION_STEP)[keyof typeof PERMISSION_STEP];

interface PermissionFunnelSeams {
  readonly report: (step: PermissionStep, failure: PushFailure) => void;
  readonly capture: (event: ProductEvent) => void;
}

interface PermissionFunnel {
  readonly asks: () => void;
  readonly stands: (permission: ProductNotificationPermission) => void;
  readonly failed: (step: PermissionStep, cause: unknown) => void;
}

export function permissionFunnel({ report, capture }: PermissionFunnelSeams): PermissionFunnel {
  let last: ProductNotificationPermission | undefined;

  return {
    asks: () => {
      if (last !== PRODUCT_NOTIFICATION_PERMISSION.UNDETERMINED) return;
      capture({
        name: PRODUCT_EVENT.NOTIFICATION_PERMISSION_ASK,
        at: Date.now(),
        properties: {},
      });
    },
    stands: (permission) => {
      const from = last;
      last = permission;

      if (from === undefined || from === permission) return;
      capture({
        name: PRODUCT_EVENT.NOTIFICATION_PERMISSION_CHANGE,
        at: Date.now(),
        properties: { permission_from: from, permission_to: permission },
      });
    },
    failed: (step, cause) => {
      const failure = {
        ...failureWithoutToken(`The notification permission ${step}`, cause),
        code: moduleCode(cause),
      };

      console.error(failure.error.message);
      report(step, failure);
    },
  };
}
