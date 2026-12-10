export function busyRenderFor(busyMs: number): (writing: boolean) => void {
  return (writing) => {
    if (!writing) return;
    const until = performance.now() + busyMs;

    while (performance.now() < until) {}
  };
}
