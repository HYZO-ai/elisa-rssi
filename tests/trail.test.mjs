import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { sha256, append, verifyChain, trailInit, trailSync, GENESIS } from '../web/js/trail.js';

const mkdb = () => ({ clients: [{ id: 1, nom: 'A' }], controls: [], proofs: [], risks: [], actions: [], audit: [] });

test('SHA-256 identique à node:crypto', () => {
  for (const s of ['', 'abc', 'é€😀'.repeat(50), 'x'.repeat(1000)]) assert.equal(sha256(s), createHash('sha256').update(s, 'utf8').digest('hex'));
});
test('chaîne saine, falsification détectée', () => {
  const db = mkdb(); for (let i = 0; i < 6; i++) append(db, 'a', 'd' + i, 1);
  assert.ok(verifyChain(db.audit).ok);
  assert.equal(db.audit[0].prev, GENESIS);
  const bad = structuredClone(db.audit); bad[2].detail = 'x'; assert.equal(verifyChain(bad).brokenAt, 3);
  const del = structuredClone(db.audit); del.splice(1, 1); assert.ok(!verifyChain(del).ok);
  const swp = structuredClone(db.audit); [swp[1], swp[2]] = [swp[2], swp[1]]; assert.ok(!verifyChain(swp).ok);
});
test('trailSync journalise ajout, modification et suppression', () => {
  const db = mkdb(); trailInit(db); const n0 = db.audit.length;
  db.controls.push({ id: 1, clientId: 1, intitule: 'MFA', statut: 'Non évalué', commentaire: '' });
  assert.ok(trailSync(db, 'rssi'));
  db.controls[0].statut = 'Conforme'; trailSync(db, 'rssi');
  db.risks.push({ id: 1, clientId: 1, scenario: 'Ransomware' }); trailSync(db, 'rssi');
  db.risks.length = 0; trailSync(db, 'rssi');
  const acts = db.audit.slice(n0).map((e) => e.action);
  assert.ok(acts.includes('control.status') && acts.includes('risk.add') && acts.includes('risk.delete'), acts.join());
  assert.ok(db.audit.every((e) => e.user !== '' ) && verifyChain(db.audit).ok);
});
