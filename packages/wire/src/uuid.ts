export const UUID_HEX_SOURCE = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

export const UUID_PATTERN = new RegExp(`^${UUID_HEX_SOURCE}$`, "iu");

export const LOWERCASE_UUID_PATTERN = new RegExp(`^${UUID_HEX_SOURCE}$`, "u");

export function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

export function isLowercaseUuid(value: string): boolean {
  return LOWERCASE_UUID_PATTERN.test(value);
}
