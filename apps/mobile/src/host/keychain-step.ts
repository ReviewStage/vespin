import { Effect, Predicate } from "effect";

export const KEYCHAIN_OPERATION = {
  READ_SHARED: "read-shared",
  WRITE_SHARED: "write-shared",
  READ_APP_ONLY: "read-app-only",
} as const;

export type KeychainOperation = (typeof KEYCHAIN_OPERATION)[keyof typeof KEYCHAIN_OPERATION];

export type KeychainReport = (operation: KeychainOperation, code: string) => void;

const REFUSED = "refused";

const THROWN = "thrown";

const MODULE_CODE = /^ERR_[A-Z_]{1,60}$/;

export function moduleCode(cause: unknown): string {
  return Predicate.hasProperty(cause, "code") &&
    Predicate.isString(cause.code) &&
    MODULE_CODE.test(cause.code)
    ? cause.code
    : THROWN;
}

export function keychainSteps(report: KeychainReport) {
  const reported = <Answer>(
    operation: KeychainOperation,
    run: () => Promise<Answer>,
    otherwise: Answer,
  ) =>
    Effect.catch(Effect.tryPromise({ try: run, catch: moduleCode }), (code) =>
      Effect.sync(() => {
        report(operation, code);

        return otherwise;
      }),
    );

  return {
    read: (operation: KeychainOperation, run: () => Promise<string | null>) =>
      reported(operation, run, null),
    write: (operation: KeychainOperation, run: () => Promise<boolean>) =>
      reported(
        operation,
        async () => {
          const kept = await run();

          if (!kept) report(operation, REFUSED);

          return kept;
        },
        false,
      ),
  };
}
