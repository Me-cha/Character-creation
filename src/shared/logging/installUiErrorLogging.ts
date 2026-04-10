import { logUiRuntime } from "./clientLogger.ts";

let isInstalled = false;

export function installUiErrorLogging(): void {
  if (typeof window === "undefined" || isInstalled) {
    return;
  }

  isInstalled = true;

  window.addEventListener("error", (event) => {
    logUiRuntime("ui.window-error", {
      column: event.colno,
      error: event.error,
      fileName: event.filename,
      line: event.lineno,
      message: event.message,
    });
  });

  window.addEventListener("unhandledrejection", (event) => {
    logUiRuntime("ui.unhandled-rejection", {
      reason: event.reason,
    });
  });
}
