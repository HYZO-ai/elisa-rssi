import test from 'node:test';
import assert from 'node:assert/strict';
import { localSummary, normalize } from '../web/js/notesum.js';

const TXT = `Point hebdo DSI
Décidé : MFA obligatoire pour les admins avant fin janvier.
- [ ] @Camille envoyer la politique MFA avant le 15/12 !!
-> relancer le presta pour le PRA asap
il faut checker les sauvegardes, pb de restau la sem dernière
Le VPN 10.0.0.1 n'est pas à jour, CVE critique !
Devis SOC managé : 18 k€/an, à confirmer avec la DAF ?
Idée : campagne de phishing simulé au T1
- [x] inventaire des postes
Rdv avec l'auditeur jeudi 14h
Paul : mettre à jour la charte avant vendredi
Refusé : pas de budget pour le SIEM cette année`;
const txt = (l) => l.map((x) => x.text).join(' | ');

test('langage simplifié : abréviations normalisées', () => {
  const n = normalize('pb de VPN, rdv asap, tbc, maj prévue, 18 k€');
  for (const w of ['probleme', 'rendez-vous', 'urgent', 'a confirmer', 'mise a jour', '000 euros']) assert.ok(n.includes(w), w);
});
test('classement : actions avec responsable, priorité et date', () => {
  const s = localSummary([{ texte: TXT }]);
  const a = s.actions;
  assert.ok(a.some((x) => /politique MFA/.test(x.text) && x.who === 'Camille' && x.prio === 'Urgent' && x.date === '15/12'));
  assert.ok(a.some((x) => /relancer le presta/.test(x.text) && x.prio === 'Urgent'), 'flèche + asap');
  assert.ok(a.some((x) => /checker les sauvegardes/.test(x.text)), 'il faut');
  assert.ok(a.some((x) => /charte/.test(x.text) && x.who === 'Paul' && x.date === 'vendredi'), 'Nom : verbe');
  assert.equal(a[0].prio, 'Urgent', 'urgent en premier');
});
test('classement : décisions, questions, idées, réunions, budget, fait, attention', () => {
  const s = localSummary([{ texte: TXT }]);
  assert.match(txt(s.decisions), /MFA obligatoire/); assert.match(txt(s.decisions), /Refusé/);
  assert.match(txt(s.questions), /Devis SOC/);
  assert.match(txt(s.ideas), /phishing simulé/);
  assert.match(txt(s.meetings), /auditeur/);
  assert.match(txt(s.budget), /18 k€/);
  assert.match(txt(s.done), /inventaire des postes/);
  assert.match(txt(s.attention), /CVE critique/); assert.match(txt(s.attention), /sauvegardes/);
  assert.ok(!/phishing simulé/.test(txt(s.attention)), 'une idée n’est pas une alerte');
  assert.ok(!s.deadlines.some((x) => /10\.0\.0\.1/.test(x.date)), 'une adresse IP n’est pas une date');
  assert.ok(s.key.length >= 3 && s.key.length <= 5);
});
test('note vide', () => { const s = localSummary([{ texte: '' }]); assert.equal(s.key.length + s.actions.length, 0); });
