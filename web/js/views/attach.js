import { h, kb, pickFiles, saveFile, pad } from '../util.js';
import { api } from '../api.js';
import { S, nid, commit } from '../store.js';
import { toast, modal, confirmBox, ibtn, empty } from '../ui.js';
import { icon } from '../icons.js';

const LIMIT = 20 * 1024 * 1024;
export const attachOf = (actionId) => S.db.attach.filter((x) => x.clientId === S.clientId && x.actionId === actionId);
export async function purgeAttach(actionId) { const l = S.db.attach.filter((x) => x.actionId === actionId && x.clientId === S.clientId); S.db.attach = S.db.attach.filter((x) => !l.includes(x)); await Promise.all(l.map((x) => api.delProof(x.fichier).catch(() => {}))); }
export function attachManager(action, onChange) {
  const list = h('div.stack', { style: { gap: '8px' } });
  const draw = () => {
    const rows = attachOf(action.id).sort((a, b) => b.id - a.id);
    list.replaceChildren(...(rows.length ? rows.map((p) => h('div.row', { style: { padding: '12px 14px', borderRadius: '14px', background: 'var(--field)', border: '1px solid var(--hair)' } },
      h('span', { html: icon('file'), style: { width: '22px', color: 'var(--accent)' } }),
      h('div.grow', { style: { minWidth: 0 } }, h('div', { style: { fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, p.nom), h('div.muted', { style: { fontSize: '12px' } }, `${kb(p.taille)} · ajouté le ${p.ajouteLe}`)),
      ibtn('download', 'Exporter une copie déchiffrée', async () => { if (!(await confirmBox({ title: 'Export non chiffré', text: 'La copie exportée ne sera PAS chiffrée et devra être protégée.', ok: 'Exporter' }))) return; try { const n = await saveFile(await api.getProof(p.fichier, p.sha256, p.nom), p.nom); if (n) toast('Pièce jointe exportée'); } catch (e) { toast(e.message, 'err'); } }),
      ibtn('trash', 'Supprimer', async () => { if (!(await confirmBox({ title: 'Supprimer la pièce jointe', text: `Supprimer « ${p.nom} » ?`, danger: true, ok: 'Supprimer' }))) return; try { await api.delProof(p.fichier); } catch (e) { return toast(e.message, 'err'); } S.db.attach = S.db.attach.filter((x) => x.id !== p.id); commit(); draw(); onChange && onChange(); }))) : [empty('clip', 'Aucune pièce jointe', 'Ajoute des documents (PDF, Word, images…) : ils sont chiffrés avant d’être stockés.')]));
  };
  draw();
  return modal({ title: 'Pièces jointes de l’action', sub: action.action.slice(0, 120), wide: true, body: [list, h('p.hint', { style: { fontSize: '12px' } }, 'Chiffrées (AES-256-GCM, clé protégée par Windows DPAPI) · 20 Mo maximum par fichier.')],
    actions: [{ label: 'Ajouter des fichiers', kind: 'primary', keep: true, onClick: async () => {
      const files = await pickFiles(true); let n = 0;
      for (const f of files) { try { if (f.size > LIMIT) throw new Error('supérieur à 20 Mo'); const r = await api.addProof(f); const d = new Date(); S.db.attach.push({ id: nid('attach'), clientId: S.clientId, actionId: action.id, nom: f.name, fichier: r.file, taille: r.size, sha256: r.sha256, ajouteLe: `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}` }); n++; } catch (e) { toast(`${f.name} : ${e.message}`, 'err', 5000); } }
      if (n) { commit(); toast(`${n} pièce(s) jointe(s) ajoutée(s)`); draw(); onChange && onChange(); } return false; } }, { label: 'Fermer', onClick: () => null }] });
}
