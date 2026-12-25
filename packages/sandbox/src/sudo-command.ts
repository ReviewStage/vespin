const KEPT_PREFIX = "VESPIN_KEPT_";

const ENV_KEY = new RegExp(`^(?!${KEPT_PREFIX}|_vespin_)[A-Za-z_][A-Za-z0-9_]*$`, "u");

const KEEPING = [
  '_vespin_kept=",$1,"; shift',
  "for _vespin_name in $(compgen -e); do",
  `  case "$_vespin_kept" in *",$_vespin_name,"*) export "${KEPT_PREFIX}$_vespin_name=:\${!_vespin_name}" ;; esac`,
  '  case "$_vespin_name" in PATH | TERM | LANG | LC_*) ;; *) unset -v "$_vespin_name" 2> /dev/null ;; esac',
  "done",
  'exec sudo "$@"',
].join("\n");

const KEPT = [
  `for _vespin_name in $(compgen -e ${KEPT_PREFIX}); do`,
  `  export "\${_vespin_name#${KEPT_PREFIX}}=\${!_vespin_name:1}"`,
  '  unset -v "$_vespin_name"',
  "done",
  'exec "$@"',
].join("\n");

export function sudoCommand(
  options: readonly string[],
  names: readonly string[],
  command: readonly string[],
): readonly [string, ...string[]] {
  for (const name of names) {
    if (!ENV_KEY.test(name)) throw new Error(`an env name sudo cannot keep: ${name}`);
  }

  if (names.length === 0) return ["sudo", ...options, "--", ...command];

  return [
    "bash",
    "-p",
    "-c",
    KEEPING,
    "sudo",
    names.join(","),
    ...options,
    "-H",
    "-E",
    "--",
    "bash",
    "-c",
    KEPT,
    "kept",
    ...command,
  ];
}
