const SESSION_KEY = "app.sidePanel.session";

export function readSidePanelSession(): string | null {
  try {
    return window.sessionStorage.getItem(SESSION_KEY);
  } catch {
    return null;
  }
}

export function writeSidePanelSession(text: string): void {
  try {
    window.sessionStorage.setItem(SESSION_KEY, text);
  } catch {}
}
