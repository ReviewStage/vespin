export const SANDBOX_TEMP = {
  FOLDER: "/tmp",
  COMMAND_ENV: ".sandbox-env",
  COMMAND_JOBS: ".computesdk",
  EGRESS: "computesdk-egress",
  UPLOAD_PREFIX: ".vespin-files-",
} as const;

export const SANDBOX_TEMP_WRITTEN: readonly string[] = [
  SANDBOX_TEMP.COMMAND_ENV,
  SANDBOX_TEMP.COMMAND_JOBS,
  SANDBOX_TEMP.EGRESS,
  `${SANDBOX_TEMP.UPLOAD_PREFIX}*`,
];
