// Runs before first paint so the page never flashes the wrong theme. Kept in sync with src/lib/theme.ts.
(function () {
  try {
    var stored = localStorage.getItem('sk-theme');
    var dark = stored === 'dark' || (stored !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  } catch (e) {
    document.documentElement.dataset.theme = 'light';
  }
})();
