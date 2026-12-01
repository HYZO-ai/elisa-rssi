// Piste d’audit infalsifiable : journal chaîné par hachage (SHA-256), en ajout seul.
// Chaque entrée contient le hachage de la précédente : modifier, supprimer ou réordonner une entrée casse la chaîne.
// Le serveur revérifie la chaîne et refuse toute sauvegarde qui modifie ou tronque l’historique déjà enregistré.
const K = new Uint32Array([0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);
export function sha256(str) {
  const msg = new TextEncoder().encode(str); const l = msg.length;
  const total = (((l + 9 + 63) >> 6) << 6); const buf = new Uint8Array(total); buf.set(msg); buf[l] = 0x80;
  const dv = new DataView(buf.buffer); dv.setUint32(total - 8, Math.floor((l * 8) / 4294967296)); dv.setUint32(total - 4, (l * 8) >>> 0);
  const H = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]); const w = new Uint32Array(64);
  const rr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let o = 0; o < total; o += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(o + i * 4);
    for (let i = 16; i < 64; i++) { const s0 = rr(w[i - 15], 7) ^ rr(w[i - 15], 18) ^ (w[i - 15] >>> 3), s1 = rr(w[i - 2], 17) ^ rr(w[i - 2], 19) ^ (w[i - 2] >>> 10); w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0; }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rr(e, 6) ^ rr(e, 11) ^ rr(e, 25), ch = (e & f) ^ (~e & g), t1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rr(a, 2) ^ rr(a, 13) ^ rr(a, 22), mj = (a & b) ^ (a & c) ^ (b & c), t2 = (S0 + mj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] += a; H[1] += b; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += h;
  }
  return [...H].map((x) => x.toString(16).padStart(8, '0')).join('');
}

export const GENESIS = '0'.repeat(64);
const clean = (s) => String(s ?? '').replace(/[|\r\n]+/g, ' ').trim();
export const entryHash = (e) => sha256([e.prev, e.n, e.ts, e.user, e.client, e.action, e.detail].join('|'));
export function append(db, action, detail, clientId, user = 'admin') {
  const a = db.audit || (db.audit = []);
  const e = { n: a.length + 1, ts: new Date().toISOString(), user: clean(user), client: clientId == null ? '' : String(clientId), action: clean(action), detail: clean(detail).slice(0, 400), prev: a.length ? a[a.length - 1].hash : GENESIS };
  e.hash = entryHash(e); a.push(e); return e;
}
// Vérifie toute la chaîne ; renvoie { ok, count, head, brokenAt, reason }
export function verifyChain(a = []) {
  let prev = GENESIS;
  for (let i = 0; i < a.length; i++) {
    const e = a[i];
    if (e.n !== i + 1) return { ok: false, count: a.length, brokenAt: i + 1, reason: 'Numérotation rompue (entrée supprimée, insérée ou déplacée)' };
    if (e.prev !== prev) return { ok: false, count: a.length, brokenAt: i + 1, reason: 'Lien avec l’entrée précédente rompu' };
    if (entryHash(e) !== e.hash) return { ok: false, count: a.length, brokenAt: i + 1, reason: 'Contenu modifié (empreinte incohérente)' };
    prev = e.hash;
  }
  return { ok: true, count: a.length, head: prev };
}

// ---------- détection automatique des changements (sans modifier chaque écran) ----------
let snap = null;
const sigs = (db) => {
  const m = new Map();
  const put = (k, v, c) => m.set(k, { v, c });
  db.clients.forEach((c) => put('client:' + c.id, `${c.nom}\u0001${!!c.nis2}\u0001${!!c.dora}\u0001${c.logo ? c.logo.sha256 : ''}`, c.id));
  db.controls.forEach((k) => put('control:' + k.id, `${k.statut}\u0001${(k.commentaire || '').length}\u0001${k.intitule}`, k.clientId));
  db.proofs.forEach((p) => put('proof:' + p.id, `${p.nom}\u0001${p.sha256}`, p.clientId));
  (db.attach || []).forEach((p) => put('attach:' + p.id, `${p.nom}\u0001${p.sha256}`, p.clientId));
  db.risks.forEach((r) => put('risk:' + r.id, r.scenario, r.clientId));
  db.actions.forEach((a) => put('action:' + a.id, `${a.action}\u0001${a.statut}`, a.clientId));
  (db.docs || []).forEach((d) => put('doc:' + d.id, `${d.ref}\u0001${d.titre}\u0001${d.statut}\u0001${d.version}`, d.clientId));
  (db.dfiles || []).forEach((f) => put('file:' + f.id, `${f.nom}\u0001${f.sha256}`, f.clientId));
  (db.notes || []).forEach((n) => put('note:' + n.id, n.titre, n.clientId ?? ''));
  Object.entries(db.soa || {}).forEach(([cid, o]) => Object.entries(o).forEach(([id, s]) => { if (id === '_meta') { if (s.perimetre || s.approbateur || (s.version && s.version !== '1.0')) put(`soa:${cid}:_meta`, `M\u0001${s.version}|${s.perimetre}|${s.approbateur}`, Number(cid)); return; } put(`soa:${cid}:${id}`, `${s.app === false ? 'N' : 'O'}\u0001${s.just || ''}`, Number(cid)); }));
  return m;
};
const LABEL = { client: 'Client', control: 'Contrôle', proof: 'Preuve', attach: 'Pièce jointe', risk: 'Risque', action: 'Action', doc: 'Document', file: 'Fichier', soa: 'SoA', note: 'Note' };
export function trailInit(db) {
  let added = false;
  if (!db.audit || !db.audit.length) { append(db, 'audit.init', 'Initialisation de la piste d’audit infalsifiable (journal chaîné SHA-256)', null, 'système'); added = true; }
  snap = sigs(db); return added;
}
// À appeler avant chaque sauvegarde : ajoute au journal les créations, modifications et suppressions détectées.
export function trailSync(db, user = 'admin') {
  if (!snap) return false;
  const now = sigs(db); let n = 0;
  const liveClients = new Set(db.clients.map((c) => c.id)); const newClients = new Set();
  for (const [k, v] of now) if (k.startsWith('client:') && !snap.has(k)) newClients.add(v.c);
  const desc = (key, rec) => {
    const [t, id] = key.split(':'); const x = (() => { switch (t) { case 'client': return db.clients.find((c) => c.id == id); case 'control': return db.controls.find((c) => c.id == id); case 'proof': return db.proofs.find((c) => c.id == id); case 'attach': return (db.attach || []).find((c) => c.id == id); case 'risk': return db.risks.find((c) => c.id == id); case 'action': return db.actions.find((c) => c.id == id); case 'doc': return (db.docs || []).find((c) => c.id == id); case 'file': return (db.dfiles || []).find((c) => c.id == id); case 'note': return (db.notes || []).find((c) => c.id == id); default: return null; } })();
    return x;
  };
  for (const [k, v] of now) {
    const old = snap.get(k); const t = k.split(':')[0];
    if (t === 'control' && newClients.has(v.c)) continue;
    if (t === 'soa') { if ((!old || old.v !== v.v) && k.endsWith(':_meta')) { append(db, 'soa.meta', 'Métadonnées de la SoA modifiées (version, périmètre ou approbateur)', v.c, user); n++; } else if (!old || old.v !== v.v) { append(db, 'soa.change', `${k.split(':')[2]} : ${v.v.startsWith('N') ? 'exclu' : 'applicable'}${v.v.slice(2) ? ' — ' + v.v.slice(2) : ''}`, v.c, user); n++; } continue; }
    const x = desc(k, v); const name = x ? (x.nom || x.intitule || x.scenario || x.action || x.titre || '') : '';
    if (!old) { append(db, t + '.add', `${LABEL[t]} ajouté : ${name}${x && x.sha256 ? ' (sha256 ' + x.sha256.slice(0, 16) + '…)' : ''}${t === 'doc' ? ' [' + x.ref + ']' : ''}`, v.c, user); n++; }
    else if (old.v !== v.v) {
      let d = `${LABEL[t]} modifié : ${name}`;
      if (t === 'control') d = `Contrôle « ${name} » : ${old.v.split('\u0001')[0]} → ${v.v.split('\u0001')[0]}${old.v.split('\u0001')[1] !== v.v.split('\u0001')[1] ? ' (commentaire modifié)' : ''}`;
      if (t === 'doc') { const [, , os, ov] = old.v.split('\u0001'); const [, , ns, nv] = v.v.split('\u0001'); d = `Document ${x.ref} « ${name} »${os !== ns ? ` : statut ${os} → ${ns}` : ''}${ov !== nv ? ` : version ${ov} → ${nv}` : ''}`; }
      if (t === 'action') d = `Action « ${name} » : ${old.v.split('\u0001')[1]} → ${v.v.split('\u0001')[1]}`;
      append(db, (t === 'control' ? 'control.status' : t + '.update'), d, v.c, user); n++;
    }
  }
  for (const [k, o] of snap) {
    if (now.has(k)) continue; const t = k.split(':')[0];
    if (t === 'client') { append(db, 'client.delete', `Client supprimé (id ${o.c}) : ${o.v.split('\u0001')[0]}`, o.c, user); n++; continue; }
    if (o.c !== '' && !liveClients.has(o.c)) continue; // suppression en cascade d’un client
    if (t === 'control') continue;
    if (t === 'soa') continue;
    append(db, t + '.delete', `${LABEL[t]} supprimé : ${o.v.split('\u0001')[0]}`, o.c, user); n++;
  }
  snap = now; return n > 0;
}
