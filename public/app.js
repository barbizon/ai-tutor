const app = document.getElementById('app');

/* ---------- router ---------- */
// the console owns a running AI session: stop it whenever the learner leaves
let activeConsole = null;
let activeBuilder = null;    // leave() of the open builder page: stops an interview turn, ends polling
let stopTracking = null;     // stops the on-screen time heartbeat of the open console
let consoleView = null;      // switches the open console between the chat and a lesson record without leaving it
window.addEventListener('pagehide', () => {
  if (stopTracking) { stopTracking(); stopTracking = null; }
  if (activeConsole) navigator.sendBeacon(`/api/enrollments/${activeConsole}/stop`);
});

async function route() {
  if (activeBuilder) { const leave = activeBuilder; activeBuilder = null; await leave(); }
  const bm = location.hash.match(/^#\/builder(?:\/([\w-]+))?$/);
  const m = location.hash.match(/^#\/run\/([\w-]+)(?:\/item\/([\w.-]+))?$/);
  // moving between the chat and a record stays in the console: the AI session keeps running
  if (m && activeConsole === m[1] && consoleView) { await consoleView(m[2] ?? null); return; }
  if (activeConsole) {
    const id = activeConsole;
    activeConsole = null;
    consoleView = null;
    if (stopTracking) { stopTracking(); stopTracking = null; }
    try { await api(`/enrollments/${id}/stop`, 'POST'); } catch { /* the page still has to move on */ }
  }
  hideTip();
  root.classList.remove('in-console');
  document.getElementById('scores-pop')?.remove();
  const ins = location.hash.match(/^#\/insights(?:\/([\w-]*))?$/);
  const cm = location.hash.match(/^#\/course\/([\w-]+)$/);
  const screen = ins ? 'insights' : cm ? 'course' : location.hash.match(/^#\/(my|all|bin)$/)?.[1] ?? 'my';
  if (bm) {
    try { await showBuilder(bm[1] ?? null); }
    catch (x) { app.replaceChildren(el('div', { class: 'content error' }, x.message)); }
    return;
  }
  try { await (m ? showConsole(m[1], m[2] ?? null) : showCatalog(screen, ins?.[1] ?? cm?.[1])); }
  catch (x) { app.replaceChildren(el('div', { class: 'content error' }, x.message)); }
}
window.addEventListener('hashchange', route);
route();
