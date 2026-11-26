const app = document.getElementById('app');

/* ---------- router ---------- */
// the console owns a running AI session: stop it whenever the learner leaves
let activeConsole = null;
window.addEventListener('pagehide', () => {
  if (activeConsole) navigator.sendBeacon(`/api/enrollments/${activeConsole}/stop`);
});

async function route() {
  if (activeConsole) {
    const id = activeConsole;
    activeConsole = null;
    try { await api(`/enrollments/${id}/stop`, 'POST'); } catch { /* the page still has to move on */ }
  }
  hideTip();
  root.classList.remove('in-console');
  document.getElementById('scores-pop')?.remove();
  const m = location.hash.match(/^#\/run\/([\w-]+)$/);
  const screen = location.hash.match(/^#\/(my|all|bin)$/)?.[1] ?? 'my';
  try { await (m ? showConsole(m[1]) : showCatalog(screen)); }
  catch (x) { app.replaceChildren(el('div', { class: 'content error' }, x.message)); }
}
window.addEventListener('hashchange', route);
route();
