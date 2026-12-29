interface PlacesHeld {
  readonly routeNames: readonly string[];
  readonly routes: readonly { readonly name: string }[];
}

export function placesUnmounted({ routeNames, routes }: PlacesHeld): readonly string[] {
  return routeNames.filter((name) => routes.every((route) => route.name !== name));
}

export function preloadPlace(name: string) {
  return { type: "PRELOAD", payload: { name } } as const;
}
