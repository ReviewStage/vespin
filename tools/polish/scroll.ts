export function scrollScript(role: string, by: number): string {
  return `(() => {
  const box = document.querySelector(${JSON.stringify(`[role="${role}"]`)});
  if (box === null) return false;
  box.dispatchEvent(new WheelEvent("wheel", { bubbles: true, deltaY: ${JSON.stringify(by)} }));
  box.scrollTop += ${JSON.stringify(by)};
  return true;
})()`;
}
