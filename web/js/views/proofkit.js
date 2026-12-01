import { h, kb, pickFiles, saveFile, todayISO, pad, fmtDate } from '../util.js';
import { icon } from '../icons.js';
import { api } from '../api.js';
import { S, nid, commit, proofsOf, peopleOf, PROOF_CATS, PROOF_STATES } from '../store.js';
import { toast, modal, confirmBox, btn, ibtn, empty, badge } from '../ui.js';

export const LIMIT = 20 * 1024 * 1024;
// Chiffre et enregistre une preuve (fichier, capture ou texte) ; lève une erreur lisible en cas d'échec
export async function storeProof(controlId, blob, name) {
  if (blob.size > LIMIT) throw new Error('Taille supérieure à 20 Mo');
  const r = await api.addProof(blob);
  const d = new Date();
  S.db.proofs.push({ id: nid('proof'), clientId: S.clientId, controlId, nom: name, fichier: r.file, taille: r.size, sha256: r.sha256, ajouteLe: `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`, categorie: 'Général', version: '1.0', responsableId: null, dateDoc: todayISO(), statut: 'À vérifier' });
}
export async function attachProofs(controlId) {
  const files = await pickFiles(true);
  if (!files.length) return 0;
  let added = 0; const errs = [];
  for (const f of files) {
    try { await storeProof(controlId, f, f.name); added++; } catch (e) { errs.push(`${f.name} : ${e.message}`); }
  }
  if (added) commit();
  if (added) toast(`${added} preuve(s) chiffrée(s) ajoutée(s)`);
  if (errs.length) toast(errs.slice(0, 3).join(' · '), 'err', 6000);
  return added;
}
export async function exportProof(p) {
  if (!(await confirmBox({ title: 'Export non chiffré', text: 'Exporter une copie déchiffrée de cette preuve ? La copie ne sera PAS chiffrée et devra être protégée.', ok: 'Exporter' }))) return;
  try { const blob = await api.getProof(p.fichier, p.sha256, p.nom); const n = await saveFile(blob, p.nom); if (n) toast('Preuve exportée — la copie est en clair'); } catch (e) { toast(e.message, 'err'); }
}
export async function deleteProof(p) {
  if (!(await confirmBox({ title: 'Supprimer une preuve', text: `Supprimer « ${p.nom} » du dossier de preuves ? Le fichier chiffré est effacé (l’effacement physique n’est pas garanti sur SSD).`, danger: true, ok: 'Supprimer' }))) return false;
  try { await api.delProof(p.fichier); } catch (e) { toast(e.message, 'err'); return false; }
  S.db.proofs = S.db.proofs.filter((x) => x.id !== p.id); commit(); return true;
}
const looksLikeCode = (t) => { const L = t.split('\n'); return L.length >= 2 && (/[{};]\s*$/m.test(t) || /^\s{2,}\S/m.test(t) || /=>|==|::|<\/?\w+>|^\s*(#|\/\/|--)/m.test(t) || /\b(function|def|import|select|from|interface|access-list|config|set|ip|route|iptables|netsh|Get-|New-)\b/i.test(t)); };
const stampName = () => { const d = new Date(); return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`; };
const safeName = (s) => String(s || '').replace(/[\\/:*?"<>|\r\n]+/g, ' ').trim().slice(0, 80);

export function proofManager(control, onChange) {
  const list = h('div.stack', { style: { gap: '8px' } });
  const composer = h('div');
  const draw = () => {
    const rows = proofsOf().filter((p) => p.controlId === control.id).sort((a, b) => b.id - a.id);
    list.replaceChildren(...(rows.length ? rows.map((p) => h('div.row', { style: { padding: '12px 14px', borderRadius: '14px', background: 'var(--field)', border: '1px solid var(--hair)' } },
      h('span', { html: icon('file'), style: { width: '22px', color: 'var(--accent)' } }),
      h('div.grow', { style: { minWidth: 0 } }, h('div', { style: { fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, p.nom), h('div.muted', { style: { fontSize: '12px' } }, `${kb(p.taille)} · ajouté le ${p.ajouteLe}`)),
      ibtn('download', 'Exporter une copie déchiffrée', () => exportProof(p)),
      ibtn('trash', 'Supprimer', async () => { if (await deleteProof(p)) { draw(); onChange && onChange(); } }))) : [empty('clip', 'Aucune preuve', 'Ajoute un fichier, ou colle une capture d’écran ou un bout de code avec Ctrl+V.')]));
  };
  draw();

  // Capture d'écran collée : enregistrée tout de suite
  const saveImage = async (blob) => {
    const ext = (blob.type.split('/')[1] || 'png').replace('jpeg', 'jpg').replace(/[^a-z0-9]/g, '');
    try { await storeProof(control.id, blob, `Capture_${stampName()}.${ext}`); commit(); toast('Capture ajoutée comme preuve (chiffrée)'); draw(); onChange && onChange(); } catch (e) { toast(e.message, 'err', 6000); }
  };
  // Texte collé : la fenêtre affiche une zone de texte (police de code si du code est détecté)
  const showText = (text) => {
    const code = looksLikeCode(text);
    const title = h('input.input', { value: (code ? 'Extrait de configuration ' : 'Note ') + todayISO(), style: { flex: 1 } });
    const ta = h('textarea.textarea', { rows: 10, style: { fontFamily: code ? 'ui-monospace, Consolas, monospace' : 'inherit', fontSize: '12.5px', whiteSpace: 'pre', overflow: 'auto' } }, text);
    const close = () => composer.replaceChildren();
    composer.replaceChildren(h('div.card.inset', { style: { marginBottom: '10px' } },
      h('div.row', { style: { gap: '10px', marginBottom: '8px', alignItems: 'center' } }, badge(code ? 'Code détecté' : 'Texte collé', code ? 'b-violet' : 'b-blue'), h('span.hint', 'Titre'), title),
      ta,
      h('div.row', { style: { gap: '8px', marginTop: '10px', justifyContent: 'flex-end' } }, btn('Annuler', { onClick: close }),
        btn('Enregistrer comme preuve', { kind: 'primary', onClick: async () => {
          const body = ta.value; if (!body.trim()) return toast('Le texte est vide', 'err');
          try { await storeProof(control.id, new Blob([body], { type: 'text/plain;charset=utf-8' }), (safeName(title.value) || 'Extrait') + '.txt'); commit(); toast('Texte ajouté comme preuve (chiffré)'); close(); draw(); onChange && onChange(); } catch (e) { toast(e.message, 'err', 6000); }
        } }))));
    ta.focus();
  };
  const fromClipboardEvent = (e) => {
    const cd = e.clipboardData; if (!cd) return;
    if (e.target && e.target.closest && e.target.closest('.card.inset') && e.target.tagName !== 'BODY') return; // collage dans le texte en cours d'édition
    const img = [...cd.items].find((it) => it.kind === 'file' && it.type.startsWith('image/'));
    if (img) { e.preventDefault(); saveImage(img.getAsFile()); return; }
    const txt = cd.getData('text/plain');
    if (txt && txt.trim()) { e.preventDefault(); showText(txt); return; }
    const f = [...cd.files][0]; if (f) { e.preventDefault(); storeProof(control.id, f, f.name).then(() => { commit(); toast('Fichier ajouté'); draw(); onChange && onChange(); }).catch((er) => toast(er.message, 'err')); }
  };
  document.addEventListener('paste', fromClipboardEvent, true);
  // Bouton « Coller » : lit le presse-papiers (le navigateur peut demander l'autorisation)
  const pasteBtn = async () => {
    try {
      const items = await navigator.clipboard.read();
      for (const it of items) { const t = it.types.find((x) => x.startsWith('image/')); if (t) return saveImage(await it.getType(t)); }
      for (const it of items) if (it.types.includes('text/plain')) { const txt = await (await it.getType('text/plain')).text(); if (txt.trim()) return showText(txt); }
      toast('Le presse-papiers est vide : copie une capture ou du texte', 'err');
    } catch { try { const txt = await navigator.clipboard.readText(); if (txt && txt.trim()) return showText(txt); toast('Le presse-papiers est vide', 'err'); } catch { toast('Accès au presse-papiers refusé : utilise Ctrl+V dans cette fenêtre', 'err', 6000); } }
  };
  const m = modal({ title: 'Preuves du contrôle', sub: control.intitule, wide: true, onClose: () => document.removeEventListener('paste', fromClipboardEvent, true),
    body: [composer, list, h('p.hint', { style: { fontSize: '12px', color: 'var(--fg-3)' } }, 'Ctrl+V colle une capture d’écran (enregistrée tout de suite) ou du texte / du code (zone de texte à valider). Pièces chiffrées (AES-256-GCM, clé protégée par Windows DPAPI) · 20 Mo maximum par fichier.')],
    actions: [{ label: 'Ajouter des preuves', kind: 'primary', keep: true, onClick: async () => { if (await attachProofs(control.id)) { draw(); onChange && onChange(); } return false; } }, { label: 'Coller (Ctrl+V)', keep: true, onClick: async () => { await pasteBtn(); return false; } }, { label: 'Fermer', onClick: () => null }] });
  return m;
}
