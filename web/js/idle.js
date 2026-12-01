// Verrouillage automatique après inactivité (OWASP ASVS 3.3.2, guide d'hygiène ANSSI) :
// l'interface enregistre puis se verrouille d'elle-même ; le serveur expire la session 2 min plus tard.
const EVENTS = ['mousemove', 'mousedown', 'keydown', 'wheel', 'touchstart', 'scroll'];
let last = Date.now(), lastTouch = 0, minutes = 15, timer = null, onLock = null, onTouch = null;

const act = () => { last = Date.now(); };
export function setIdleMinutes(m) { minutes = Number(m) || 0; last = Date.now(); }
export function startIdle({ minutes: m, lock, touch }) {
  setIdleMinutes(m); onLock = lock; onTouch = touch;
  EVENTS.forEach((e) => window.addEventListener(e, act, { passive: true, capture: true }));
  clearInterval(timer);
  timer = setInterval(tick, 15000);
}
async function tick() {
  const now = Date.now();
  if (minutes > 0 && now - last > minutes * 60000) { clearInterval(timer); onLock && onLock(minutes); return; }
  // activité récente : prolonge la session côté serveur au plus une fois par minute
  if (last > lastTouch && now - lastTouch > 60000) { lastTouch = now; try { await onTouch(); } catch { /* 401 géré globalement */ } }
}
export const idleState = () => ({ minutes, idleFor: Math.round((Date.now() - last) / 1000) });
