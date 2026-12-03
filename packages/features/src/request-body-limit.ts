export const FUNCTION_BODY_LIMIT_BYTES = 4_500_000;

const JSON_MARGIN_BYTES = 500_000;

const DATA_URL_MARGIN_BYTES = 100_000;

function decodedBytesOf(characters: number): number {
  return Math.floor((characters * 3) / 4);
}

export const MAX_REQUEST_FILES_BYTES = decodedBytesOf(
  FUNCTION_BODY_LIMIT_BYTES - JSON_MARGIN_BYTES,
);

export const MAX_REQUEST_DATA_URL_BYTES = decodedBytesOf(
  FUNCTION_BODY_LIMIT_BYTES - DATA_URL_MARGIN_BYTES,
);
