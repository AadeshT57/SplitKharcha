// Runs before first paint so the page never flashes the wrong theme. Kept in sync with src/lib/theme.ts.
// The choice lives in sessionStorage, so every new tab opens dark and a reload keeps that tab's choice.
(function () {
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  var stored = null;
  try {
    stored = sessionStorage.getItem('sk-theme');
  } catch (e) {}
  var dark =
    stored === 'light' ? false : stored === 'system' ? window.matchMedia('(prefers-color-scheme: dark)').matches : true;
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
})();
