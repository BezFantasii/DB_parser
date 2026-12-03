import { startWidget } from './presentation/widget-controller.ts';
import { registerPageRuntime } from './infrastructure/chrome/page-runtime.ts';
import { ChromeWidgetPort } from './infrastructure/chrome/widget-port.ts';
import { BUILD_ID } from './infrastructure/browser/build-id.ts';

// Installation/update and declarative content scripts can race. Keep one owner
// of listeners, timers and UI in this isolated world, even after reinjection.
const scope = globalThis as typeof globalThis & {
  __comparisonPage?: { buildId: string; alive: () => boolean; dispose: () => void };
};
let previousAlive = false;
try {
  previousAlive = scope.__comparisonPage?.alive() === true;
} catch {
  /* Invalidated extension context. */
}
if (scope.__comparisonPage?.buildId !== BUILD_ID || !previousAlive) {
  try {
    scope.__comparisonPage?.dispose();
  } catch {
    /* The old runtime may already be gone. */
  }
  document.getElementById('marketplace-comparison-widget')?.remove();
  const disposeRuntime = registerPageRuntime();
  const disposeWidget = startWidget(new ChromeWidgetPort());
  scope.__comparisonPage = {
    buildId: BUILD_ID,
    alive: () => !!chrome.runtime.id,
    dispose: () => {
      disposeWidget();
      disposeRuntime();
    },
  };
}
