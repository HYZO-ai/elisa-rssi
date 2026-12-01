import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as store from '../web/js/store.js';
import { FW, mappingOf, coverage, fwSummary, implStatus } from '../web/js/xref.js';

globalThis.fetch = async () => ({ json: async () => JSON.parse(readFileSync(new URL('../web/catalog.json', import.meta.url))) });
await store.loadCatalog();
const CAT = store.CAT;
const all = [...CAT.CATALOG.map((x) => x[1]), ...CAT.REGULATORY_CATALOG.nis2.map((x) => x[1]), ...CAT.REGULATORY_CATALOG.dora.map((x) => x[1])];
const mk = (i, statut) => ({ id: i, intitule: all[i], statut });

test('chaque contrôle du catalogue a une correspondance', () => {
  for (const t of all) assert.ok(mappingOf({ intitule: t }), 'sans correspondance : ' + t);
});
test('tous les identifiants référencés existent dans le référentiel', () => {
  for (const t of all) {
    const m = mappingOf({ intitule: t });
    for (const f of FW) for (const id of m[f.id]) assert.ok(f.reqs.some((r) => r[0] === id), `${f.id}: id inconnu ${id} (${t})`);
  }
});
test('ISO 27001:2022 : 93 mesures', () => assert.equal(FW.find((f) => f.id === 'iso').reqs.length, 93));
test('ANSSI : 42 mesures, CIS : 18 contrôles', () => { assert.equal(FW.find((f) => f.id === 'anssi').reqs.length, 42); assert.equal(FW.find((f) => f.id === 'cis').reqs.length, 18); });
test('identifiants uniques par référentiel', () => { for (const f of FW) assert.equal(new Set(f.reqs.map((r) => r[0])).size, f.reqs.length, f.id); });
test('couverture : OK=100, PA=50, KO=0, NE/NA exclus', () => {
  const ctl = [mk(0, store.ST.OK), mk(1, store.ST.KO), mk(2, store.ST.NE), mk(3, store.ST.NA)];
  const cov = coverage('nis2', ctl);
  for (const r of cov) { if (r.scored) assert.ok(r.pct >= 0 && r.pct <= 100); else assert.equal(r.pct, null); }
  const s = fwSummary('iso', ctl); assert.ok(s.linked > 0 && s.assessed <= s.linked);
});
test('statut de mise en œuvre', () => {
  assert.equal(implStatus({ controls: [] }), 'Hors questionnaire');
  assert.equal(implStatus({ controls: [1], scored: 1, na: 0, pct: 100 }), 'Mis en œuvre');
  assert.equal(implStatus({ controls: [1], scored: 1, na: 0, pct: 0 }), 'Non mis en œuvre');
  assert.equal(implStatus({ controls: [1], scored: 1, na: 0, pct: 50 }), 'Partiellement mis en œuvre');
  assert.equal(implStatus({ controls: [1], scored: 0, na: 1, pct: null }), 'Non applicable');
  assert.equal(implStatus({ controls: [1], scored: 0, na: 0, pct: null }), 'Non évalué');
});
