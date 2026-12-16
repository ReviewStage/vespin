export const CREDENTIAL_BARRIER = {
  LOCK: ".config/vespin/credentials.lock",
  SEAL: ".config/vespin/credentials-sealed",
  CLEAR_WAIT_SECONDS: 30,
  WRITER_WAIT_SECONDS: 5,
  WRITER_SECONDS: 10,
} as const;

export const BARRIER_HELD_EXIT = 4;

export function sealHonored(write: string): string {
  return [
    "(",
    `  flock -w ${CREDENTIAL_BARRIER.WRITER_WAIT_SECONDS} 9 || exit 0`,
    `  [ ! -e "$HOME/${CREDENTIAL_BARRIER.SEAL}" ] || exit 0`,
    `  ${write}`,
    `) 9>"$HOME/${CREDENTIAL_BARRIER.LOCK}"`,
  ].join("\n");
}

export const SEAL_LIFTED = `rm -f -- "$HOME/${CREDENTIAL_BARRIER.SEAL}"`;

export const SEALED = [
  `mkdir -p -- "$(dirname -- "$HOME/${CREDENTIAL_BARRIER.LOCK}")" || exit 1`,
  `exec 9>"$HOME/${CREDENTIAL_BARRIER.LOCK}" || exit 1`,
  `flock -w ${CREDENTIAL_BARRIER.CLEAR_WAIT_SECONDS} 9 || exit ${BARRIER_HELD_EXIT}`,
  `: > "$HOME/${CREDENTIAL_BARRIER.SEAL}" || exit 1`,
].join("\n");
