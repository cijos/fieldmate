// Light or dark: the saved choice, else the computer's setting. Loaded in <head> so the page never flashes.
(() => {
  const root = document.documentElement, key = 'fm-theme';
  const system = () => matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  const set = t => { root.dataset.theme = t; document.querySelectorAll('.theme').forEach(b => { b.textContent = t === 'dark' ? '☀' : '☾'; b.title = b.ariaLabel = t === 'dark' ? 'Light mode' : 'Dark mode'; }); };
  set(localStorage.getItem(key) || system());
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (!localStorage.getItem(key)) set(system()); });
  addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('.theme').forEach(b => b.onclick = () => {
      const t = root.dataset.theme === 'dark' ? 'light' : 'dark';
      localStorage.setItem(key, t);
      set(t);
    });
    set(root.dataset.theme);
  });
})();
