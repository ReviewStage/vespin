export function livedInId(series: number, n: number): string {
  return `4d1e7a0${series}-5c3b-4e2a-9f1d-${n.toString(16).padStart(12, "0")}`;
}

export function livedInAgentId(story: number): string {
  return livedInId(1, 0x100 + story);
}

export function livedInTaskId(story: number): string {
  return livedInId(2, story);
}
