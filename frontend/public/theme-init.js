// Runs before first paint so the page never flashes the wrong theme. Kept in sync with src/lib/theme.ts.
// The choice lives in sessionStorage. A new visit opens in light mode; a reload keeps that tab's choice.
(function () {
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  var stored = null;
  try {
    stored = sessionStorage.getItem('sk-theme');
  } catch (e) {}
  var dark =
    stored === 'dark' || (stored === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', dark ? '#0b0b0c' : '#f7f7f5');
})();
