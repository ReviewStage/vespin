export function logRefused(what: string): (cause: unknown) => void {
  return (cause) => console.error(`${what} did not land.`, cause);
}
