(() => {
  'use strict';

  const key = 'lifesolver-theme';
  const system = window.matchMedia('(prefers-color-scheme: dark)');
  const motion = window.matchMedia('(prefers-reduced-motion: no-preference)');
  const root = document.documentElement;
  let preference;
  let transition;
  try { preference = localStorage.getItem(key); } catch { /* Use the device setting. */ }

  function apply() {
    const theme = ['light', 'dark'].includes(preference) ? preference : system.matches ? 'dark' : 'light';
    root.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#2d2d2d' : '#ede9df');
    document.querySelector('[data-action="toggle-theme"]')?.setAttribute('aria-pressed', String(theme === 'dark'));
  }

  window.LifesolverAppearance = {
    toggle() {
      preference = (preference || root.dataset.theme) === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem(key, preference); } catch { /* Keep the choice for this session. */ }
      if (transition || !motion.matches || !document.startViewTransition) {
        transition?.skipTransition();
        return apply();
      }
      transition = document.startViewTransition(apply);
      transition.ready.catch(() => { /* A skipped animation preserves the theme change. */ });
      transition.finished.then(() => { transition = null; });
    }
  };
  apply();
  system.addEventListener('change', apply);
})();
