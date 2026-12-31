export function reloadWhenRestored(reload: () => void): void {
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) reload();
  });
}
