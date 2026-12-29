export function readText(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeText(key: string, text: string): boolean {
  try {
    window.localStorage.setItem(key, text);

    return true;
  } catch {
    return false;
  }
}
