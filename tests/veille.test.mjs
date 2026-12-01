import test from 'node:test';
import assert from 'node:assert/strict';
import { buildInventory, assess, filterItems, sortItems, actionFor, wordRe } from '../web/js/veillematch.js';
import { notesText, notesHTML, notesFilename } from '../web/js/notesexport.js';

const nodes = [
  { kind: 'Pare-feu', label: 'FortiGate 100F', vendor: 'Fortinet', exposure: 'Internet' },
  { kind: 'AD / IAM', label: 'Active Directory', vendor: 'Microsoft', exposure: 'Interne' },
  { kind: 'Serveur', label: 'Cluster VMware', vendor: 'VMware', exposure: 'Interne' },
  { kind: 'Sauvegarde', label: 'Veeam Backup', vendor: 'Veeam', exposure: 'Interne' },
];
const inv = buildInventory({ nodes, edges: [{ label: 'SSH admin' }], profile: { 'Utilisez-vous Citrix ?': 'Non', 'Serveur web ?': 'nginx en frontal', 'Effectif': '420' }, tech: ['PHP 8.2'], absent: ['Ivanti'] });
const it = (o) => ({ id: o.id || 'x', title: 't', product: 'P', vendor: '', match: [], vmatch: [], kinds: [], ubiq: false, score: 5, upd: '2026-11-20', date: '2026-11-20', cves: [], sources: [{ ref: 'CERTFR-2026-ALE-001', name: 'CERT-FR' }], level: 'avis', cat: 'Autre', ...o });

test('produit présent dans la cartographie : concerné, exposé Internet', () => {
  const a = assess(it({ product: 'FortiOS / FortiGate', match: ['fortigate', 'fortios'], vmatch: ['fortinet'] }), inv);
  assert.equal(a.st, 'c'); assert.equal(a.exposed, true); assert.match(a.why[0], /FortiGate 100F/);
});
test('profil et technologies déclarées pris en compte ; réponse négative ignorée', () => {
  assert.equal(assess(it({ match: ['nginx'] }), inv).st, 'c');
  assert.equal(assess(it({ match: ['php'] }), inv).st, 'c');
  assert.equal(assess(it({ match: ['ssh', 'openssh'] }), inv).st, 'c'); // flux « SSH admin »
  const citrix = assess(it({ product: 'Citrix NetScaler', match: ['netscaler', 'citrix adc'], vmatch: ['citrix'] }), inv);
  assert.equal(citrix.st, 'n', 'la question « Citrix ? » répondue « Non » ne doit pas rendre concerné');
});
test('éditeur seul : à vérifier ; déclaré absent : non concerné', () => {
  assert.equal(assess(it({ product: 'Microsoft Exchange', match: ['exchange'], vmatch: ['microsoft'] }), inv).st, 'v');
  const iv = assess(it({ product: 'Ivanti Connect Secure', match: ['ivanti', 'connect secure'] }), inv);
  assert.equal(iv.st, 'n'); assert.match(iv.why[0], /absent/);
});
test('technologie répandue ou type d’équipement : à vérifier plutôt que non concerné', () => {
  assert.equal(assess(it({ product: 'Noyau Linux', match: ['linux'], kinds: ['Serveur'], ubiq: true }), inv).st, 'v');
  assert.equal(assess(it({ product: 'Oracle Java', match: ['java'], ubiq: true }), inv).st, 'v');
  assert.equal(assess(it({ product: 'Joomla', match: ['joomla'] }), inv).st, 'n');
});
test('inventaire vide : jamais « non concerné » par défaut', () => {
  const empty = buildInventory({});
  assert.equal(assess(it({ match: ['joomla'] }), empty).st, 'v');
});
test('statut manuel prioritaire, avec motif conservé', () => {
  const a = assess(it({ match: ['fortigate'] }), inv, { st: 'd', at: '01-12-2026 10:00:00', note: 'FortiOS 7.4.9 déployé' });
  assert.equal(a.st, 'd'); assert.equal(a.manual, true); assert.equal(a.auto, 'c'); assert.match(a.why[0], /7\.4\.9/);
});
test('mots entiers uniquement (java ≠ javascript, ad ≠ adobe)', () => {
  assert.equal(wordRe('java').test('javascript'), false);
  assert.equal(wordRe('java').test('oracle java 21'), true);
  assert.equal(wordRe('ad').test('adobe'), false);
  assert.equal(wordRe('node.js').test('nodexjs'), false);
});
test('filtres, recherche et tris', () => {
  const items = [it({ id: 'a', title: 'Vuln FortiOS', score: 9.8, upd: '2026-11-23', match: ['fortigate'], level: 'alerte', cat: 'Réseau' }), it({ id: 'b', title: 'Joomla', score: 6, upd: '2026-11-22', match: ['joomla'] }), it({ id: 'c', title: 'Vieux', score: 7, upd: '2026-01-01', kev: true, cves: [{ id: 'CVE-2026-1' }] })];
  const now = new Date('2026-11-24T10:00:00Z');
  const of = (x) => assess(x, inv);
  assert.deepEqual(filterItems(items, { days: 30, now }).map((x) => x.id), ['a', 'b']);
  assert.deepEqual(filterItems(items, { days: 0, level: 'kev', now }).map((x) => x.id), ['c']);
  assert.deepEqual(filterItems(items, { days: 0, q: 'cve-2026-1', now }).map((x) => x.id), ['c']);
  assert.deepEqual(filterItems(items, { days: 30, status: 'c', assessOf: of, now }).map((x) => x.id), ['a']);
  assert.deepEqual(filterItems(items, { days: 0, min: 7, now }).map((x) => x.id), ['a', 'c']);
  assert.deepEqual(sortItems(items, 'score').map((x) => x.id), ['a', 'c', 'b']);
  assert.deepEqual(sortItems(items, 'status', of).map((x) => x.id)[0], 'a');
});
test('action proposée : priorité selon la note et l’exposition', () => {
  assert.equal(actionFor(it({ score: 9.1 }), { exposed: false }).priorite, 'Critique');
  assert.equal(actionFor(it({ score: 6 }), { exposed: true }).priorite, 'Critique');
  assert.equal(actionFor(it({ score: 7.5 }), {}).priorite, 'Haute');
  assert.match(actionFor(it({}), {}).reference, /CERTFR-2026-ALE-001/);
});

// ---------- export des notes ----------
const notes = [
  { titre: 'Point hebdo <DSI>', texte: 'Point hebdo\nDécidé : MFA obligatoire.\n- [ ] @Camille politique MFA avant le 15/12 !!', creeLe: '01-12-2026 09:00:00', modifieLe: '01-12-2026 10:00:00', epingle: true, clientId: 1 },
  { titre: 'Vide', texte: '', modifieLe: '02-12-2026 10:00:00' },
];
test('export texte : contenu, client, classement', () => {
  const t = notesText(notes, { title: 'Notes — Démo', clientName: (n) => (n.clientId === 1 ? 'Démo SA' : '') });
  assert.match(t, /1\. Point hebdo <DSI>  \[épinglée\]/);
  assert.match(t, /Client : Démo SA/);
  assert.match(t, /\(note vide\)/);
  assert.match(t, /CLASSEMENT AUTOMATIQUE/);
  assert.match(t, /Décisions/);
  assert.ok(t.includes('\r\n'), 'fins de ligne Windows');
  assert.doesNotMatch(notesText(notes, { summary: false }), /CLASSEMENT/);
});
test('export PDF : HTML échappé, sans script', () => {
  const html = notesHTML([{ titre: '<script>alert(1)</script>', texte: '<img src=x onerror=alert(1)>' }], { title: 'T"' });
  assert.doesNotMatch(html, /<script>|<img/);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /^<!doctype html>/);
});
test('nom de fichier sûr', () => {
  assert.equal(notesFilename('Réunion : DSI / RSSI ?', 'pdf', new Date(2026, 11, 1)), 'Notes_Reunion_DSI_RSSI_2026-12-01.pdf');
  assert.equal(notesFilename('', 'txt', new Date(2026, 0, 5)), 'Notes_Notes_2026-01-05.txt');
});
