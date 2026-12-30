export const useHeldWhileHidden = () => undefined;
export const fieldsStand = () => false;
export const emptySecretsAndRelease = () => Promise.resolve();

export { BUZZ } from "@repo/ui-native/haptics-model";

export { heldValue, useHeldValue } from "@repo/ui-native/held-value";

export const PICTURE_FILE_EXTENSIONS: readonly string[] = ["png"];

export const pictureExtension = (type: string) => (type === "image/png" ? "png" : undefined);
