import { Predicate } from "effect";
import { useLocalSearchParams } from "expo-router";
import { ShareDraftScreen } from "../../../screens/share-screens.js";
import { draftPictures } from "../../../share/draft-pictures.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

function draftDestinations(param: string | undefined): readonly string[] {
  if (param === undefined) return [];

  try {
    const read: unknown = JSON.parse(param);

    return Array.isArray(read) ? read.filter(Predicate.isString) : [];
  } catch {
    return [];
  }
}

function heldUris(param: string | undefined): readonly string[] | undefined {
  if (param === undefined) return undefined;

  try {
    const read: unknown = JSON.parse(param);

    return Array.isArray(read) ? read.filter(Predicate.isString) : undefined;
  } catch {
    return undefined;
  }
}

export default function ShareRoute() {
  const { prompt, destinations, pictures, uris } = useLocalSearchParams<{
    prompt?: string;
    destinations?: string;
    pictures?: string;
    uris?: string;
  }>();

  return (
    <ShareDraftScreen
      draft={{
        prompt: prompt ?? "",
        destinations: draftDestinations(destinations),
        pictures: draftPictures(pictures) ?? heldUris(uris),
      }}
    />
  );
}
