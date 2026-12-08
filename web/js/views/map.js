import { h, clamp, saveFile } from '../util.js';
import { icon } from '../icons.js';
import { MAP_ICON_NAMES } from '../icons.js';
import { sv } from '../charts.js';
import { S, client, commit, nid, nodesOf, edgesOf, groupsOf, nodeDims, EXPOSURES, EDGE_STYLES, EDGE_ARROWS, GROUP_KINDS, OS_FAMILIES, OS_KINDS, osLib, osNames, osIsEOL, VM_FIELDS, vmFieldsOf, isHyper, mapsOf, ensureMaps, currentMapId, setCurrentMap, findIPs, audit } from '../store.js';
import * as store from '../store.js';
import { SHEET, model, drawMap, standaloneSVG, boundsOf, maskIPs } from '../mapdraw.js';
import { toast, menu, closePop, formModal, confirmBox, modal, btn, empty, field, Select, toggle, seg } from '../ui.js';
import { logoDataURL } from '../reports.js';

const SWATCH = ['', '#dcebf6', '#d4e6ff', '#d2f0d2', '#fff0c2', '#ffdfb0', '#f9e3e1', '#f4d4ff', '#e3e7f4', '#d8e4e9'];
const EDGE_COL = ['#667c91', '#0a84ff', '#30d158', '#ff9f0a', '#ff453a', '#5e5ce6'];
const KINDS = () => store.CAT.kinds;
const clone = (o) => JSON.parse(JSON.stringify(o));

// ---------- bibliothèque (VLAN, types, conteneurs, systèmes) ----------
const lib = (cat, cid = S.clientId) => S.db.catalog.filter((x) => x.clientId === cid && x.cat === cat).map((x) => x.value);
const types = () => [...new Set([...KINDS(), ...lib('type')])];
const containers = () => [...new Set([...GROUP_KINDS, ...lib('container')])];
function osSection() {
  const wrap = h('div.stack', { style: { gap: '12px' } });
  const draw = () => {
    const L = osLib();
    wrap.replaceChildren(...OS_FAMILIES.map((fam) => {
      const list = h('div.chips');
      list.append(...L[fam].map((o) => h('span.chip', { class: o.eol ? 'eol' : '', title: o.eol ? 'Plus supporté : cliquer pour le marquer supporté' : 'Supporté : cliquer pour le marquer « fin de support »' },
        h('button', { type: 'button', class: 'chip-t', onclick: () => { o.eol = !o.eol; commit(); draw(); } }, o.eol ? '⚠ ' + o.name : o.name),
        h('button', { type: 'button', 'aria-label': 'Retirer', html: icon('x'), onclick: () => { L[fam] = L[fam].filter((y) => y !== o); commit(); draw(); } }))));
      const inp = h('input.input', { placeholder: `Ajouter un système ${fam === 'Autre' ? '' : fam}…`, 'data-noenter': '1' });
      const eol = h('input', { type: 'checkbox' });
      const add = () => { const v = inp.value.trim(); if (!v || L[fam].some((o) => o.name.toLowerCase() === v.toLowerCase())) return; L[fam].push({ name: v, eol: eol.checked }); inp.value = ''; eol.checked = false; commit(); draw(); };
      inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } };
      return h('div', h('b', fam), h('div.row', { style: { margin: '6px 0', alignItems: 'center' } }, inp, h('label.inline-check', eol, 'Fin de support'), btn('Ajouter', { onClick: add })), list);
    }));
  };
  draw(); return wrap;
}
function libraryEditor(onChange) {
  const cid = S.clientId; const body = h('div.stack', { style: { gap: '18px' } });
  const sec = (cat, title, hint) => {
    const list = h('div.chips'); const inp = h('input.input', { placeholder: 'Ajouter…', 'data-noenter': '1' });
    const draw = () => list.replaceChildren(...S.db.catalog.filter((x) => x.clientId === cid && x.cat === cat).map((x) => h('span.chip', x.value, h('button', { type: 'button', 'aria-label': 'Retirer', html: icon('x'), onclick: () => { S.db.catalog = S.db.catalog.filter((y) => y !== x); commit(); draw(); } }))));
    const add = () => { const v = inp.value.trim(); if (!v || lib(cat).includes(v)) return; S.db.catalog.push({ id: nid('catalog'), clientId: cid, cat, value: v }); inp.value = ''; commit(); draw(); };
    inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } };
    draw(); return h('div', h('b', title), h('div.hint', hint), h('div.row', { style: { margin: '8px 0' } }, inp, btn('Ajouter', { onClick: add })), list);
  };
  body.append(sec('vlan', 'VLAN / zones', 'Valeurs proposées dans la fiche d’un équipement.'), sec('type', 'Types d’équipement', 'S’ajoutent aux types standards.'), sec('container', 'Types de conteneur', 'S’ajoutent à : ' + GROUP_KINDS.join(', ') + '.'),
    h('div', h('b', 'Systèmes d’exploitation'), h('div.hint', 'Communs à tous les clients. Cliquer un système pour basculer « fin de support » (⚠) : les équipements et VM qui l’utilisent affichent alors le panneau danger rouge.'), osSection()));
  modal({ title: 'Bibliothèque de la cartographie', sub: client().nom, body, wide: true, onClose: () => onChange && onChange(), actions: [{ label: 'Fermer', kind: 'primary', onClick: () => null }] });
}

// ---------- sélecteurs visuels ----------
function swatches(value, cols, onPick) {
  const wrap = h('div.swatches'); let cur = value || '';
  const mark = () => { wrap.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x._c === cur)); custom.classList.toggle('on', !!cur && !cols.includes(cur)); if (cur && !cols.includes(cur)) custom.style.background = cur; };
  const set = (c) => { cur = c; mark(); onPick(c); };
  cols.forEach((c) => { const b = h('button', { type: 'button', title: c || 'Automatique', style: { background: c || 'conic-gradient(#d4e6ff,#d2f0d2,#ffdfb0,#f4d4ff,#d4e6ff)' }, onclick: () => set(c) }); b._c = c; wrap.append(b); });
  const inp = h('input', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(cur) ? cur : '#7fb2e5', 'aria-label': 'Couleur personnalisée' });
  inp.addEventListener('input', () => set(inp.value));
  const custom = h('label.swatch-custom', { title: 'Autre couleur… (palette libre)', html: icon('edit') }, inp);
  wrap.append(custom); mark();
  return wrap;
}
function iconPicker(value, onPick) {
  const wrap = h('div.pick'); let cur = value || '';
  const mk = (n) => { const b = h('button', { type: 'button', title: n || 'Automatique', class: n === cur ? 'on' : '', html: n ? icon(n) : '<span style="font-size:11px;font-weight:700">Auto</span>', onclick: () => { cur = n; wrap.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); onPick(n); } }); return b; };
  wrap.append(mk(''), ...MAP_ICON_NAMES.map(mk)); return wrap;
}
const allOS = () => OS_FAMILIES.flatMap((f) => osNames(f));

// ---------- machines virtuelles d'un hyperviseur ----------
function vmEditor(n, onSave) {
  let fields = clone(vmFieldsOf(n)); let vms = clone(n.vms || []);
  if (!vms.length) vms.push({});
  const dl = h('datalist#elisa-os-list', ...allOS().map((o) => h('option', { value: o })));
  const table = h('div.vm-table'); const cfg = h('div.vm-cfg'); let showCfg = false;
  const drawTable = () => {
    const cols = `repeat(${fields.length}, minmax(110px,1fr)) 92px 34px`;
    const head = h('div.vm-row.vm-head', { style: { gridTemplateColumns: cols } }, ...fields.map((f) => h('span', f.l)), h('span', 'Non à jour'), h('span'));
    const rows = vms.map((vm, i) => h('div.vm-row', { style: { gridTemplateColumns: cols } },
      ...fields.map((f) => { const inp = h('input.input', { value: vm[f.k] || '', placeholder: f.l, list: f.k === 'os' ? 'elisa-os-list' : null, 'data-noenter': '1' }); inp.oninput = () => { vm[f.k] = inp.value; warn(); }; return inp; }),
      (() => { const t = toggle(!!vm.outdated, (v) => { vm.outdated = v; }); return h('div', { style: { display: 'grid', placeItems: 'center' } }, t); })(),
      h('button.ibtn', { type: 'button', title: 'Supprimer cette VM', html: icon('trash'), onclick: () => { vms.splice(i, 1); drawTable(); } })));
    const warn = () => rows.forEach((r, i) => r.classList.toggle('eol', osIsEOL(vms[i]?.os)));
    table.replaceChildren(head, ...rows, h('div.row', { style: { marginTop: '6px' } }, btn('Ajouter une VM', { icon: 'plus', onClick: () => { vms.push({}); drawTable(); table.querySelector('.vm-row:last-of-type input')?.focus(); } })));
    warn();
  };
  const drawCfg = () => {
    cfg.style.display = showCfg ? '' : 'none';
    const inp = h('input.input', { placeholder: 'Nouveau champ (ex. Rôle, RAM, Propriétaire)…', 'data-noenter': '1' });
    const add = () => { const v = inp.value.trim(); if (!v) return; fields.push({ k: 'f' + Date.now().toString(36), l: v }); drawCfg(); drawTable(); };
    inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } };
    cfg.replaceChildren(h('b', 'Champs des tiroirs'), h('div.hint', 'Renommer, ajouter ou retirer les champs affichés pour chaque machine virtuelle.'),
      ...fields.map((f, i) => { const nm = h('input.input', { value: f.l, 'data-noenter': '1' }); nm.oninput = () => { f.l = nm.value || f.k; drawTable(); };
        return h('div.row', { style: { margin: '6px 0' } }, nm,
          h('button.ibtn', { type: 'button', title: 'Monter', html: icon('chevu'), disabled: i === 0, onclick: () => { [fields[i - 1], fields[i]] = [fields[i], fields[i - 1]]; drawCfg(); drawTable(); } }),
          h('button.ibtn', { type: 'button', title: 'Retirer ce champ', html: icon('trash'), disabled: fields.length < 2, onclick: () => { fields.splice(i, 1); drawCfg(); drawTable(); } })); }),
      h('div.row', { style: { marginTop: '8px' } }, inp, btn('Ajouter le champ', { onClick: add })),
      h('div.row', { style: { marginTop: '4px' } }, btn('Champs par défaut', { sm: true, onClick: () => { fields = clone(VM_FIELDS); drawCfg(); drawTable(); } })));
  };
  const gear = h('button.btn.sm', { type: 'button', html: icon('settings'), onclick: () => { showCfg = !showCfg; gear.classList.toggle('primary', showCfg); drawCfg(); } }, h('span', 'Champs'));
  drawTable(); drawCfg();
  modal({ title: `Machines virtuelles — ${n.label}`, sub: 'Chaque tiroir = une VM. Saisis par exemple VMware, puis les VM hébergées avec leur IP et leur OS.', wide: true,
    body: [dl, h('div.row', { style: { justifyContent: 'flex-end', marginBottom: '8px' } }, gear), cfg, table],
    actions: [{ label: 'Annuler', onClick: () => null }, { label: 'Enregistrer', kind: 'primary', onClick: () => { onSave({ vmFields: fields, vms }); } }] });
}

export default {
  id: 'map', title: 'Cartographie du SI', icon: 'network', sub: 'Équipements, zones et flux',
  render(ctx) {
    const cid = S.clientId;
    if (ensureMaps(cid).changed) commit(true);
    const mid = () => currentMapId(cid);
    const mapName = () => (mapsOf(cid).find((x) => x.id === mid()) || {}).name || 'Cartographie';
    const V = { x: 40, y: 30, k: .6 }; let selected = null, mode = 'select', grid = true, linkFrom = null, clip = null;
    const undo = [];
    const svg = sv('svg', { class: 'map-svg', tabindex: 0 });
    const world = sv('g'); const sheet = sv('rect', { x: 0, y: 0, width: SHEET.w, height: SHEET.h, rx: 24, fill: 'var(--map-sheet, #f7fafd)', stroke: 'rgba(100,130,160,.25)' });
    const defs = sv('defs'); const pat = sv('pattern', { id: 'mgrid', width: 40, height: 40, patternUnits: 'userSpaceOnUse' }, sv('circle', { cx: 2, cy: 2, r: 1.5, fill: 'rgba(90,120,150,.32)' })); defs.append(pat);
    const gridRect = sv('rect', { x: 0, y: 0, width: SHEET.w, height: SHEET.h, fill: 'url(#mgrid)', 'pointer-events': 'none' });
    const content = sv('g'); const ghost = sv('rect', { rx: 18, fill: 'rgba(10,132,255,.14)', stroke: '#0a84ff', 'stroke-width': 2, 'stroke-dasharray': '8 5', display: 'none', 'pointer-events': 'none' });
    world.append(sheet, gridRect, content, ghost); svg.append(defs, world);
    const hint = h('div.map-hud.bl.glass');
    const shell = h('div.map-shell', svg);
    const emptyBox = h('div.map-empty');

    const m = () => model(cid, mid());
    const find = (ref) => ref && (ref[0] === 'n' ? S.db.nodes.find((x) => x.clientId === cid && 'n' + x.id === ref) : S.db.groups.find((x) => x.clientId === cid && 'g' + x.id === ref));
    const apply = () => world.setAttribute('transform', `translate(${V.x},${V.y}) scale(${V.k})`);
    const snap = () => JSON.stringify({ n: nodesOf(cid), e: edgesOf(cid), g: groupsOf(cid) });
    const push = () => { undo.push(snap()); if (undo.length > 30) undo.shift(); };
    const doUndo = () => { const s = undo.pop(); if (!s) return toast('Rien à annuler', 'info'); const o = JSON.parse(s); S.db.nodes = S.db.nodes.filter((x) => x.clientId !== cid).concat(o.n); S.db.edges = S.db.edges.filter((x) => x.clientId !== cid).concat(o.e); S.db.groups = S.db.groups.filter((x) => x.clientId !== cid).concat(o.g); selected = null; commit(); redraw(); };
    const status = () => { const mm = m(); hint.textContent = linkFrom ? 'Clique l’équipement de destination (Échap pour annuler)' : mode === 'draw' ? 'Trace un rectangle pour créer un conteneur' : `${mapName()} · ${mm.nodes.length} équipement(s) · ${mm.edges.length} flux · ${mm.groups.length} conteneur(s) · zoom ${Math.round(V.k * 100)} %`; };
    let raf = 0;
    const redraw = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { const mm = m(); drawMap(content, mm, { selected: selected && String(selected).startsWith('e') ? null : selected, interactive: true }); gridRect.style.display = grid ? '' : 'none'; if (selected && String(selected)[0] === 'e') { content.querySelectorAll(`[data-edge="${String(selected).slice(1)}"] .ln`).forEach((l) => { l.setAttribute('stroke-width', 5); l.style.filter = 'drop-shadow(0 0 4px #0a84ff)'; }); } emptyBox.style.display = mm.nodes.length || mm.groups.length ? 'none' : ''; status(); toolbarState(); }); };
    const toSheet = (e) => { const r = svg.getBoundingClientRect(); return [(e.clientX - r.left - V.x) / V.k, (e.clientY - r.top - V.y) / V.k]; };
    const fit = () => { const b = boundsOf(m()); const r = svg.getBoundingClientRect(); if (!b) { V.k = .6; V.x = 40; V.y = 30; } else { const w = b.x1 - b.x0 + 120, hh = b.y1 - b.y0 + 120; V.k = clamp(Math.min(r.width / w, r.height / hh), .35, 1.4); V.x = (r.width - (b.x1 - b.x0) * V.k) / 2 - b.x0 * V.k; V.y = (r.height - (b.y1 - b.y0) * V.k) / 2 - b.y0 * V.k; } smooth(); apply(); status(); };
    const smooth = () => { world.style.transition = 'transform .45s cubic-bezier(.2,.8,.2,1)'; setTimeout(() => (world.style.transition = ''), 480); };
    const zoomAt = (f, cx, cy) => { const r = svg.getBoundingClientRect(); cx ??= r.width / 2; cy ??= r.height / 2; const k = clamp(V.k * f, .2, 3); V.x = cx - (cx - V.x) * (k / V.k); V.y = cy - (cy - V.y) * (k / V.k); V.k = k; apply(); status(); };

    // ---------- édition ----------
    function editVMs(n) { vmEditor(n, (r) => { push(); Object.assign(n, r); commit(); redraw(); }); }
    async function editNode(n, at) {
      const isNew = !n;
      const o = clone(n || { kind: 'Serveur', label: '', vendor: '', zone: '', exposure: 'Interne', color: '', icon: '', ip: '', role: '', osFamily: '', osVersion: '', outdated: false, desc: '' });
      let color = o.color || '', ic = o.icon || ''; const vl = lib('vlan');
      const V2 = { label: o.label || '', kind: o.kind || 'Serveur', vendor: o.vendor || '', zone: o.zone || '', exposure: o.exposure || 'Interne', ip: o.ip || '', role: o.role || '', osFamily: o.osFamily || '', osVersion: o.osVersion || '', outdated: !!o.outdated, desc: o.desc || '' };
      const inp = (key, ph) => { const el = h('input.input', { value: V2[key], placeholder: ph || '', autocomplete: 'off' }); el.oninput = () => { V2[key] = el.value; if (key === 'osVersion') eolHint(); }; return el; };
      const dyn = h('div.form-grid'); const eolLine = h('div.hint.eol-hint');
      const eolHint = () => { eolLine.textContent = osIsEOL(V2.osVersion) ? '⚠ Ce système n’est plus supporté par son éditeur : le panneau danger s’affichera automatiquement.' : ''; };
      const drawDyn = () => {
        const isOS = OS_KINDS.includes(V2.kind); const items = [];
        if (isOS) {
          items.push(field('Rôle / fonction', inp('role', 'ex. Contrôleur de domaine, ERP, fichiers')), field('Modèle / constructeur', inp('vendor', 'ex. Dell PowerEdge R750, VMware')));
          const fam = Select({ options: ['', ...OS_FAMILIES].map((v) => ({ value: v, label: v || '— Aucun —' })), value: V2.osFamily, onChange: (v) => { V2.osFamily = v; if (!osNames(v).includes(V2.osVersion)) V2.osVersion = ''; drawDyn(); } });
          const vers = [...new Set([...osNames(V2.osFamily), V2.osVersion].filter(Boolean))];
          const ver = V2.osFamily ? Select({ options: vers.map((v) => ({ value: v, label: osIsEOL(v) ? v + '  ⚠ plus supporté' : v })), value: V2.osVersion, search: true, placeholder: 'Choisir la version…', onChange: (v) => { V2.osVersion = v; eolHint(); } }) : h('div.hint', { style: { paddingTop: '10px' } }, 'Choisis d’abord la famille (Windows, Linux…).');
          items.push(field('Système (OS)', fam), field('Version / distribution', ver));
        } else items.push(field('Fabricant / technologie', inp('vendor')));
        dyn.replaceChildren(...items); eolHint();
      };
      const kindSel = Select({ options: types(), value: V2.kind, search: true, onChange: (v) => { V2.kind = v; drawDyn(); } });
      const zone = vl.length ? Select({ options: ['', ...new Set([...vl, V2.zone].filter(Boolean))], value: V2.zone, onChange: (v) => (V2.zone = v) }) : inp('zone');
      const expo = Select({ options: EXPOSURES, value: V2.exposure, onChange: (v) => (V2.exposure = v) });
      const outd = toggle(V2.outdated, (v) => (V2.outdated = v));
      const desc = h('textarea.textarea', { rows: 3, placeholder: 'Notes internes : non affichées sur la carte ni dans les exports (visibles au survol).', value: V2.desc }); desc.oninput = () => (V2.desc = desc.value);
      const nameI = inp('label'); const err = h('div.err-line');
      const base = h('div.form-grid', h('div.field', { style: { gridColumn: '1/-1' } }, h('label', 'Nom'), nameI), field('Type', kindSel), field('Adresse IP (facultatif)', inp('ip', 'ex. 10.0.20.15 ou 10.0.20.0/24')));
      const net = h('div.form-grid', field('VLAN / zone', zone), field('Exposition', expo));
      const body = [base, dyn, eolLine, net,
        h('div.toggle-row', { style: { margin: '10px 0 4px' } }, outd, h('b', 'Non à jour'), h('span.hint', { style: { marginLeft: '6px' } }, 'affiche le panneau danger rouge (automatique si l’OS n’est plus supporté)')),
        field('Description (invisible sur la carte)', desc),
        h('div.stack', { style: { gap: '12px', marginTop: '10px' } }, field('Couleur', swatches(color, SWATCH, (c) => (color = c))), field('Icône', iconPicker(ic, (i) => (ic = i)))),
        !isNew && n.w ? h('div.row', { style: { marginTop: '8px' } }, btn('Taille automatique', { icon: 'fit', sm: true, onClick: () => { push(); delete n.w; delete n.h; commit(); redraw(); toast('Taille automatique rétablie'); } })) : null,
        err];
      drawDyn();
      const r = await new Promise((res) => {
        const md = modal({ title: isNew ? 'Nouvel équipement' : 'Équipement', wide: true, body, onClose: (v) => res(v || null),
          actions: [{ label: 'Annuler', onClick: () => null }, { label: 'Enregistrer', kind: 'primary', keep: true, onClick: () => { V2.label = V2.label.trim(); if (!V2.label) { err.textContent = 'Le nom est obligatoire.'; return false; } md.close({ ...V2, ip: V2.ip.trim() }); return false; } }] });
      });
      if (!r) return; push();
      if (!OS_KINDS.includes(r.kind)) { r.osFamily = ''; r.osVersion = ''; r.role = ''; }
      if (isNew) {
        const rr = svg.getBoundingClientRect(); let [x, y] = at || [Math.round(((rr.width / 2 - V.x) / V.k - 120) / 10) * 10, Math.round(((rr.height / 2 - V.y) / V.k - 60) / 10) * 10];
        if (!at) for (let i = 0; i < 40 && m().nodes.some((q) => Math.abs(q.x - x) < 30 && Math.abs(q.y - y) < 30); i++) { x += 40; y += 40; }
        const o2 = { id: nid('node'), clientId: cid, mapId: mid(), ...r, color, icon: ic, x: Math.round(x), y: Math.round(y) };
        if (isHyper(o2)) { o2.vmFields = clone(VM_FIELDS); o2.vms = [{}]; }
        S.db.nodes.push(o2); selected = 'n' + o2.id;
        commit(); redraw();
        if (isHyper(o2)) setTimeout(() => editVMs(o2), 250);
        return;
      }
      Object.assign(n, r, { color, icon: ic });
      if (isHyper(n) && !n.vms) { n.vmFields = clone(VM_FIELDS); n.vms = [{}]; }
      commit(); redraw();
    }
    async function editGroup(g, rect) {
      const isNew = !g; const o = g || { label: '', kind: 'VLAN', color: '#dcebf6', icon: '', desc: '' }; let color = o.color || '#dcebf6', ic = o.icon || '';
      const extra = h('div.stack', { style: { gap: '12px', marginTop: '14px' } }, field('Couleur', swatches(color, SWATCH.slice(1), (c) => (color = c))), field('Icône', iconPicker(ic, (i) => (ic = i))));
      const r = await formModal({ title: isNew ? 'Nouveau conteneur' : 'Conteneur', extra, wide: true, fields: [{ key: 'label', label: 'Nom', value: o.label, full: true }, { key: 'kind', label: 'Type', type: 'select', options: containers(), value: o.kind, full: true }, { key: 'desc', label: 'Description (invisible sur la carte)', type: 'textarea', rows: 3, value: o.desc || '', full: true, placeholder: 'Notes internes, visibles au survol uniquement.' }], validate: (v) => (!v.label ? 'Le nom est obligatoire.' : null) });
      if (!r) { if (isNew) redraw(); return; } push();
      if (isNew) { S.db.groups.push({ id: nid('group'), clientId: cid, mapId: mid(), ...r, color, icon: ic, ...rect }); selected = 'g' + S.db.groups[S.db.groups.length - 1].id; } else Object.assign(g, r, { color, icon: ic });
      commit(); redraw();
    }
    async function editEdge(e) {
      let col = e.color || EDGE_COL[0];
      const extra = h('div.stack', { style: { marginTop: '14px' } }, field('Couleur', swatches(col, EDGE_COL, (c) => (col = c))));
      const r = await formModal({ title: 'Flux', extra, fields: [{ key: 'label', label: 'Libellé (protocole, port…)', value: e.label, full: true }, { key: 'style', label: 'Trait', type: 'select', options: EDGE_STYLES, value: e.style || 'Simple' }, { key: 'arrow', label: 'Flèche', type: 'select', options: EDGE_ARROWS, value: e.arrow || 'Fin' }] });
      if (!r) return; push(); Object.assign(e, r, { color: col || EDGE_COL[0] }); commit(); redraw();
    }
    const entName = (ref) => { const o = find(ref); return o ? o.label : ref; };
    const del = async (ref) => {
      if (!ref) return;
      if (ref[0] === 'e') { push(); S.db.edges = S.db.edges.filter((x) => 'e' + x.id !== ref); }
      else {
        const nm = entName(ref); const used = edgesOf(cid).filter((x) => x.source === ref || x.target === ref).length;
        if (!(await confirmBox({ title: `Supprimer « ${nm} » ?`, text: used ? `${used} flux lié(s) seront aussi supprimés.` : 'Cette action peut être annulée avec Ctrl+Z.', ok: 'Supprimer', danger: true }))) return;
        push(); S.db.edges = S.db.edges.filter((x) => !(x.clientId === cid && (x.source === ref || x.target === ref)));
        if (ref[0] === 'n') S.db.nodes = S.db.nodes.filter((x) => 'n' + x.id !== ref || x.clientId !== cid); else S.db.groups = S.db.groups.filter((x) => 'g' + x.id !== ref || x.clientId !== cid);
      }
      selected = null; commit(); redraw();
    };
    const copy = () => { const o = find(selected); if (!o || selected[0] === 'e') return; clip = { ref: selected[0], o: clone(o) }; toast('Copié'); };
    const paste = () => { if (!clip) return; push(); const o = { ...clone(clip.o), id: nid(clip.ref === 'n' ? 'node' : 'group'), clientId: cid, mapId: mid(), x: clip.o.x + 40, y: clip.o.y + 40 }; if (o.label && clip.ref === 'n') o.label += ' (copie)'; (clip.ref === 'n' ? S.db.nodes : S.db.groups).push(o); clip.o = clone(o); selected = clip.ref + o.id; commit(); redraw(); };
    const startLink = (ref) => { linkFrom = ref; mode = 'select'; svg.classList.remove('draw'); status(); };

    // ---------- cartographies multiples ----------
    let mapSel;
    const switchMap = (id) => { setCurrentMap(id, cid); selected = null; linkFrom = null; undo.length = 0; buildMapSel(); redraw(); requestAnimationFrame(fit); };
    const newMap = async () => {
      const r = await formModal({ title: 'Nouvelle cartographie', sub: client().nom, fields: [{ key: 'name', label: 'Nom', value: '', full: true, placeholder: 'ex. Site de Lille, Datacenter, Réseau OT…' }], submit: 'Créer', validate: (v) => (!v.name ? 'Le nom est obligatoire.' : null) });
      if (!r) return; const o = { id: nid('map'), clientId: cid, name: r.name }; S.db.maps.push(o); commit(); switchMap(o.id); toast('Cartographie créée');
    };
    const renameMap = async () => {
      const cur = mapsOf(cid).find((x) => x.id === mid()); if (!cur) return;
      const r = await formModal({ title: 'Renommer la cartographie', fields: [{ key: 'name', label: 'Nom', value: cur.name, full: true }], validate: (v) => (!v.name ? 'Le nom est obligatoire.' : null) });
      if (!r) return; cur.name = r.name; commit(); buildMapSel(); status();
    };
    const deleteMap = async () => {
      const list = mapsOf(cid); if (list.length < 2) return toast('Il faut garder au moins une cartographie', 'info');
      const cur = list.find((x) => x.id === mid()); const mm = m();
      if (!(await confirmBox({ title: `Supprimer « ${cur.name} » ?`, text: `${mm.nodes.length} équipement(s), ${mm.groups.length} conteneur(s) et ${mm.edges.length} flux de cette carte seront supprimés définitivement.`, ok: 'Supprimer', danger: true }))) return;
      for (const k of ['nodes', 'edges', 'groups']) S.db[k] = S.db[k].filter((x) => !(x.clientId === cid && x.mapId === cur.id));
      S.db.maps = S.db.maps.filter((x) => x !== cur); commit(); switchMap(mapsOf(cid)[0].id); toast('Cartographie supprimée');
    };
    const mapBox = h('div.map-hud.tr.glass');
    function buildMapSel() {
      mapSel = Select({ options: () => mapsOf(cid).map((x) => ({ value: x.id, label: x.name })), value: mid(), compact: true, onChange: (v) => switchMap(v) });
      mapSel.classList.add('map-sel'); mapSel.title = 'Choisir la cartographie';
      mapBox.replaceChildren(h('span.map-sel-ic', { html: icon('network') }), mapSel, tb('mnew', 'plus', 'Nouvelle cartographie', newMap), tb('mren', 'edit', 'Renommer la cartographie', renameMap), tb('mdel', 'trash', 'Supprimer la cartographie', deleteMap), tb('full', isMax() ? 'minimize' : 'maximize', isMax() ? 'Quitter le plein écran' : 'Plein écran', toggleMax));
      tools.mdel.disabled = mapsOf(cid).length < 2;
    }

    // ---------- plein écran ----------
    const isMax = () => shell.classList.contains('max');
    const setMaxUI = () => { buildMapSel(); requestAnimationFrame(() => { sizeShell(); fit(); }); };
    function toggleMax() {
      if (isMax()) { shell.classList.remove('max'); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); }
      else { shell.classList.add('max'); document.documentElement.requestFullscreen?.().catch(() => {}); }
      setMaxUI();
    }
    const onFs = () => { if (!document.fullscreenElement && isMax()) { shell.classList.remove('max'); setMaxUI(); } };
    document.addEventListener('fullscreenchange', onFs);
    // La carte occupe toute la hauteur disponible de la fenêtre
    const sizeShell = () => { if (isMax()) { shell.style.height = ''; return; } const top = shell.getBoundingClientRect().top; shell.style.height = Math.max(420, Math.floor(innerHeight - top - 52)) + 'px'; };

    // ---------- pointeur ----------
    let drag = null;
    const refOf = (t) => t.closest('[data-ref]')?.dataset.ref || null; const edgeOf = (t) => t.closest('[data-edge]')?.dataset.edge || null;
    const rectOf = (o, ref) => { if (ref[0] === 'g') return { x: o.x, y: o.y, w: o.w, h: o.h }; const [w, hh] = nodeDims(o); return { x: o.x, y: o.y, w, h: hh }; };
    const edgesAt = (ref, x, y) => { const o = find(ref); if (!o) return null; const r = rectOf(o, ref); const tol = 7 / V.k; const inX = x > r.x - tol && x < r.x + r.w + tol, inY = y > r.y - tol && y < r.y + r.h + tol; if (!inX || !inY) return null; const ed = { l: Math.abs(x - r.x) < tol, r: Math.abs(x - (r.x + r.w)) < tol, t: Math.abs(y - r.y) < tol, b: Math.abs(y - (r.y + r.h)) < tol }; return ed.l || ed.r || ed.t || ed.b ? ed : null; };
    // Bord le plus proche (utile aux coins arrondis où le clic tombe hors de la forme)
    const nearEdge = (x, y) => { const mm = m(); const refs = [...(selected && selected[0] !== 'e' ? [selected] : []), ...mm.nodes.map((n) => 'n' + n.id).reverse(), ...mm.groups.map((g) => 'g' + g.id).reverse()]; for (const r of refs) { const ed = edgesAt(r, x, y); if (ed) return { ref: r, ed }; } return null; };
    const cursorFor = (ed) => (!ed ? '' : (ed.l && ed.t) || (ed.r && ed.b) ? 'nwse-resize' : (ed.r && ed.t) || (ed.l && ed.b) ? 'nesw-resize' : ed.l || ed.r ? 'ew-resize' : 'ns-resize');
    svg.addEventListener('pointerdown', (e) => {
      if (e.button === 2) return; closePop(); svg.focus({ preventScroll: true });
      const ref = refOf(e.target), ed = edgeOf(e.target);
      const act = e.target.closest('[data-action]')?.dataset.action;
      if (act && ref) { const n = find(ref); selected = ref; if (act === 'vms') editVMs(n); else if (act === 'vmadd') { push(); n.vms = [...(n.vms || []), {}]; commit(); redraw(); editVMs(n); } return; }
      if (linkFrom) { if (ref && ref !== linkFrom) { push(); S.db.edges.push({ id: nid('edge'), clientId: cid, mapId: mid(), source: linkFrom, target: ref, label: '', color: EDGE_COL[0], style: 'Simple', arrow: 'Fin' }); selected = 'e' + S.db.edges[S.db.edges.length - 1].id; linkFrom = null; commit(); redraw(); editEdge(S.db.edges[S.db.edges.length - 1]); } return; }
      svg.setPointerCapture(e.pointerId); const [sx, sy] = toSheet(e);
      if (mode === 'draw' && !ref) { drag = { t: 'draw', sx, sy, x: sx, y: sy }; ghost.setAttribute('display', ''); return; }
      if (!ref && !ed) { const ne = nearEdge(sx, sy); if (ne) { const o = find(ne.ref); selected = ne.ref; push(); drag = { t: 'resize', o, ref: ne.ref, ed: ne.ed, r: rectOf(o, ne.ref), sx, sy, did: false }; redraw(); return; } }
      if (ref) {
        const o = find(ref); if (!o) return;
        const hd = e.target.closest('[data-resize]') ? { r: true, b: true } : edgesAt(ref, sx, sy);
        selected = ref; push();
        if (hd) { const r = rectOf(o, ref); drag = { t: 'resize', o, ref, ed: hd, r, sx, sy, did: false }; redraw(); return; }
        const moved = [{ o, x: o.x, y: o.y }];
        if (ref[0] === 'g') S.db.nodes.filter((n) => n.clientId === cid && n.mapId === o.mapId).forEach((n) => { const [w, hh] = nodeDims(n); const cx = n.x + w / 2, cy = n.y + hh / 2; if (cx > o.x && cx < o.x + o.w && cy > o.y && cy < o.y + o.h) moved.push({ o: n, x: n.x, y: n.y }); });
        drag = { t: 'move', sx, sy, moved, did: false }; redraw(); return;
      }
      if (ed) { selected = 'e' + ed; redraw(); return; }
      selected = null; drag = { t: 'pan', cx: e.clientX, cy: e.clientY, x: V.x, y: V.y }; svg.classList.add('panning'); redraw();
    });
    svg.addEventListener('pointermove', (e) => {
      if (!drag) { const ref = refOf(e.target); if (mode === 'select' && !linkFrom && !e.target.closest('[data-action]')) { const [x, y] = toSheet(e); svg.style.cursor = e.target.closest('[data-resize]') ? 'nwse-resize' : ref ? cursorFor(edgesAt(ref, x, y)) : cursorFor(nearEdge(x, y)?.ed); } else svg.style.cursor = ''; return; }
      if (drag.t === 'pan') { V.x = drag.x + e.clientX - drag.cx; V.y = drag.y + e.clientY - drag.cy; apply(); return; }
      const [x, y] = toSheet(e);
      if (drag.t === 'move') { const dx = x - drag.sx, dy = y - drag.sy; if (!drag.did && Math.hypot(dx, dy) < 3) return; drag.did = true; drag.moved.forEach((v) => { v.o.x = clamp(Math.round((v.x + dx) / 10) * 10, 0, SHEET.w - 40); v.o.y = clamp(Math.round((v.y + dy) / 10) * 10, 0, SHEET.h - 40); }); redraw(); }
      else if (drag.t === 'resize') {
        const dx = x - drag.sx, dy = y - drag.sy; if (!drag.did && Math.hypot(dx, dy) < 2) return; drag.did = true;
        const r = drag.r, ed = drag.ed, isG = drag.ref[0] === 'g', minW = isG ? 140 : 110, minH = isG ? 90 : 46, sn = (v) => Math.round(v / 5) * 5;
        let x0 = r.x, y0 = r.y, x1 = r.x + r.w, y1 = r.y + r.h;
        if (ed.l) x0 = Math.min(sn(r.x + dx), x1 - minW); if (ed.r) x1 = Math.max(sn(r.x + r.w + dx), x0 + minW);
        if (ed.t) y0 = Math.min(sn(r.y + dy), y1 - minH); if (ed.b) y1 = Math.max(sn(r.y + r.h + dy), y0 + minH);
        Object.assign(drag.o, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }); redraw();
      }
      else if (drag.t === 'draw') { drag.x = x; drag.y = y; ghost.setAttribute('x', Math.min(drag.sx, x)); ghost.setAttribute('y', Math.min(drag.sy, y)); ghost.setAttribute('width', Math.abs(x - drag.sx)); ghost.setAttribute('height', Math.abs(y - drag.sy)); }
    });
    const up = () => {
      if (!drag) return; const d = drag; drag = null; svg.classList.remove('panning');
      if (d.t === 'move' || d.t === 'resize') { if (d.did) commit(); else undo.pop(); }
      if (d.t === 'draw') { ghost.setAttribute('display', 'none'); const w = Math.abs(d.x - d.sx), hh = Math.abs(d.y - d.sy); mode = 'select'; svg.classList.remove('draw'); toolbarState(); if (w > 60 && hh > 50) editGroup(null, { x: Math.round(Math.min(d.sx, d.x) / 10) * 10, y: Math.round(Math.min(d.sy, d.y) / 10) * 10, w: Math.round(w / 10) * 10, h: Math.round(hh / 10) * 10 }); status(); }
    };
    svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', up);
    svg.addEventListener('wheel', (e) => { e.preventDefault(); const r = svg.getBoundingClientRect(); zoomAt(Math.exp(-e.deltaY * .0013), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
    svg.addEventListener('dblclick', (e) => { const tg = document.elementFromPoint(e.clientX, e.clientY) || e.target; if (tg.closest('[data-action]')) return; const ref = refOf(tg), ed = edgeOf(tg); if (ref) { const o = find(ref); ref[0] === 'n' ? editNode(o) : editGroup(o); } else if (ed) editEdge(S.db.edges.find((x) => String(x.id) === ed)); else if (mode === 'select') editNode(null, toSheet(e).map((v) => Math.round(v / 10) * 10)); });
    svg.addEventListener('contextmenu', (e) => {
      e.preventDefault(); const ref = refOf(e.target), ed = edgeOf(e.target); const pt = { x: e.clientX, y: e.clientY }; const at = toSheet(e).map((v) => Math.round(v / 10) * 10);
      if (ref) {
        selected = ref; redraw(); const o = find(ref); const isN = ref[0] === 'n';
        menu([{ icon: 'edit', label: 'Modifier', onClick: () => (isN ? editNode(o) : editGroup(o)) },
          ...(isN && isHyper(o) ? [{ icon: 'hypervisor', label: 'Machines virtuelles…', onClick: () => editVMs(o) }] : []),
          ...(isN ? [{ icon: 'alert', label: o.outdated ? 'Marquer à jour' : 'Marquer non à jour', onClick: () => { push(); o.outdated = !o.outdated; commit(); redraw(); } }] : []),
          ...(isN && o.w ? [{ icon: 'fit', label: 'Taille automatique', onClick: () => { push(); delete o.w; delete o.h; commit(); redraw(); } }] : []),
          { icon: 'link', label: 'Créer un flux depuis ici', onClick: () => startLink(ref) }, { icon: 'copy', label: 'Copier', onClick: copy }, { sep: true }, { icon: 'trash', label: 'Supprimer', danger: true, onClick: () => del(ref) }], pt);
      }
      else if (ed) { selected = 'e' + ed; redraw(); const o = S.db.edges.find((x) => String(x.id) === ed); menu([{ icon: 'edit', label: 'Modifier le flux', onClick: () => editEdge(o) }, { sep: true }, { icon: 'trash', label: 'Supprimer le flux', danger: true, onClick: () => del('e' + ed) }], pt); }
      else menu([{ icon: 'plus', label: 'Nouvel équipement ici', onClick: () => editNode(null, at) }, { icon: 'paste', label: 'Coller', disabled: !clip, onClick: paste }], pt);
    });
    const onKey = (e) => {
      if (document.querySelector('.scrim') || /INPUT|TEXTAREA/.test(document.activeElement?.tagName)) return;
      const mod = e.ctrlKey || e.metaKey;
      if (e.key === 'Escape') { if (isMax() && !document.fullscreenElement) { toggleMax(); return; } linkFrom = null; mode = 'select'; svg.classList.remove('draw'); selected = null; redraw(); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && selected) { e.preventDefault(); del(selected); }
      else if (mod && e.key.toLowerCase() === 'c') copy(); else if (mod && e.key.toLowerCase() === 'v') paste(); else if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); doUndo(); }
      else if (e.key === 'F11' || (e.key.toLowerCase() === 'f' && !mod && !e.altKey)) { e.preventDefault(); toggleMax(); }
    };
    window.addEventListener('keydown', onKey);

    // ---------- export (public / diffusion restreinte, IP floutées) ----------
    const exportDialog = (kind) => new Promise((res) => {
      const mm = m(); let restricted = false, hideIP = false;
      const texts = [...mm.nodes.flatMap((n) => [n.label, n.vendor, n.zone, n.ip, n.role, n.osVersion, ...(n.vms || []).flatMap((v) => Object.values(v).filter((x) => typeof x === 'string'))]), ...mm.groups.map((g) => g.label), ...mm.edges.map((e) => e.label)];
      const nIP = texts.reduce((a, t) => a + findIPs(t).length, 0);
      const s = seg([{ value: 'pub', label: 'Public' }, { value: 'dr', label: 'Diffusion restreinte' }], 'pub', (v) => { restricted = v === 'dr'; note(); });
      const t = toggle(false, (v) => { hideIP = v; note(); });
      const info = h('div.hint', { style: { marginTop: '10px' } });
      const note = () => { info.textContent = `${restricted ? 'Le bandeau portera la mention « DOCUMENT DIFFUSION RESTREINTE » en rouge.' : 'Aucune mention de diffusion dans le bandeau.'} ${hideIP ? (kind === 'png' ? `Les adresses IP détectées (${nIP}) seront floutées et rendues illisibles.` : `Les adresses IP détectées (${nIP}) seront masquées (•••).`) : `${nIP} adresse(s) IP détectée(s) sur la carte, laissée(s) visible(s).`}`; };
      note();
      modal({ title: `Exporter « ${mapName()} » en ${kind.toUpperCase()}`, sub: client().nom,
        body: [field('Diffusion', s), h('div.toggle-row', { style: { marginTop: '14px' } }, t, h('b', 'Cacher les adresses IP'), h('span.hint', { style: { marginLeft: '6px' } }, 'IPv4, IPv6, réseaux (CIDR), ports, dans tous les champs')), info],
        onClose: (v) => res(v || null),
        actions: [{ label: 'Annuler', onClick: () => null }, { label: 'Exporter', kind: 'primary', onClick: () => ({ restricted, hideIP }) }] });
    });
    const build = async (opt) => { const mm = m(); if (!boundsOf(mm)) { toast('La cartographie est vide', 'info'); return null; } return standaloneSVG(mm, { header: `${client().nom} — ${mapName()} — ${new Date().toLocaleDateString('fr-FR')}`, logo: await logoDataURL(), restricted: opt.restricted }); };
    const fileBase = (opt) => 'Cartographie_' + mapName().replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_|_$/g, '') + (opt.restricted ? '_DIFFUSION_RESTREINTE' : '');
    const trace = (kind, opt, n) => audit('Export cartographie ' + kind.toUpperCase(), `${mapName()} · ${opt.restricted ? 'diffusion restreinte' : 'public'}${opt.hideIP ? ` · ${n} IP masquée(s)` : ''}`);
    const exportSVG = async () => {
      const opt = await exportDialog('svg'); if (!opt) return;
      const r = await build(opt); if (!r) return; const n = opt.hideIP ? maskIPs(r.svg, 'dots') : 0;
      const ok = await saveFile(new Blob([new XMLSerializer().serializeToString(r.svg)], { type: 'image/svg+xml' }), fileBase(opt) + '.svg', [{ description: 'SVG', accept: { 'image/svg+xml': ['.svg'] } }]); if (ok) { trace('svg', opt, n); toast('SVG exporté'); }
    };
    const exportPNG = async () => {
      const opt = await exportDialog('png'); if (!opt) return;
      const r = await build(opt); if (!r) return; const scale = Math.min(2, 8000 / Math.max(r.W, r.H));
      let boxes = [], n = 0;
      if (opt.hideIP) {
        n = maskIPs(r.svg, 'blur');
        const host = h('div', { style: { position: 'fixed', left: '-100000px', top: '0', visibility: 'hidden', pointerEvents: 'none' } }); host.append(r.svg); document.body.append(host);
        r.svg.querySelectorAll('tspan.ipm').forEach((ts) => { const b = ts.getBBox(), M = ts.getCTM(); if (!M) return; const p = (x, y) => new DOMPoint(x, y).matrixTransform(M); const a = p(b.x, b.y), c = p(b.x + b.width, b.y + b.height); boxes.push([Math.min(a.x, c.x), Math.min(a.y, c.y), Math.abs(c.x - a.x), Math.abs(c.y - a.y)]); });
        host.remove();
      }
      const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(r.svg)], { type: 'image/svg+xml' }));
      const img = new Image(); await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
      const cv = document.createElement('canvas'); cv.width = Math.round(r.W * scale); cv.height = Math.round(r.H * scale); const cx = cv.getContext('2d'); cx.drawImage(img, 0, 0, cv.width, cv.height); URL.revokeObjectURL(url);
      boxes.forEach(([x, y, w, hh]) => {
        const pad = 3 * scale, X = Math.max(0, Math.floor(x * scale - pad)), Y = Math.max(0, Math.floor(y * scale - pad)), W = Math.ceil(w * scale + pad * 2), H = Math.ceil(hh * scale + pad * 2);
        const tmp = document.createElement('canvas'); tmp.width = W; tmp.height = H; tmp.getContext('2d').drawImage(cv, X, Y, W, H, 0, 0, W, H);
        cx.save(); cx.beginPath(); cx.rect(X, Y, W, H); cx.clip(); cx.filter = `blur(${Math.max(4, hh * scale * .32)}px)`; cx.drawImage(tmp, X, Y); cx.drawImage(tmp, X, Y); cx.restore();
      });
      const blob = await new Promise((res) => cv.toBlob(res, 'image/png')); const ok = await saveFile(blob, fileBase(opt) + '.png', [{ description: 'PNG', accept: { 'image/png': ['.png'] } }]); if (ok) { trace('png', opt, n); toast('PNG exporté'); }
    };

    // ---------- barre d'outils ----------
    const tools = {};
    function tb(key, ic, title, fn) { return (tools[key] = h('button.ibtn', { type: 'button', title, 'aria-label': title, html: icon(ic), onclick: fn })); }
    const hudTL = h('div.map-hud.tl.glass', tb('node', 'plus', 'Nouvel équipement', () => editNode()), tb('group', 'layers', 'Dessiner un conteneur', () => { mode = mode === 'draw' ? 'select' : 'draw'; linkFrom = null; svg.classList.toggle('draw', mode === 'draw'); status(); toolbarState(); }), tb('link', 'link', 'Créer un flux', () => { if (!selected || selected[0] === 'e') return toast('Sélectionne d’abord un équipement source', 'info'); startLink(selected); }),
      h('span', { style: { width: '1px', background: 'var(--hair)', margin: '4px 2px' } }), tb('grid', 'grid', 'Grille', () => { grid = !grid; redraw(); }), tb('undo', 'undo', 'Annuler (Ctrl+Z)', doUndo), tb('copy', 'copy', 'Copier (Ctrl+C)', copy), tb('paste', 'paste', 'Coller (Ctrl+V)', paste), tb('del', 'trash', 'Supprimer (Suppr)', () => del(selected)), tb('lib', 'settings', 'Bibliothèque : VLAN, types, conteneurs, systèmes d’exploitation', () => libraryEditor(redraw)));
    const hudBR = h('div.map-hud.br.glass', tb('zo', 'zoomout', 'Zoom arrière', () => zoomAt(1 / 1.25)), tb('zi', 'zoomin', 'Zoom avant', () => zoomAt(1.25)), tb('fit', 'fit', 'Ajuster à la fenêtre', fit),
      h('span', { style: { width: '1px', background: 'var(--hair)', margin: '4px 2px' } }), tb('exp', 'download', 'Exporter', () => menu([{ icon: 'file', label: 'Exporter en PNG', onClick: exportPNG }, { icon: 'file', label: 'Exporter en SVG', onClick: exportSVG }], tools.exp, { align: 'right' })));
    function toolbarState() { tools.group?.classList.toggle('on', mode === 'draw'); tools.link?.classList.toggle('on', !!linkFrom); tools.grid?.classList.toggle('on', grid); tools.undo && (tools.undo.disabled = !undo.length); const has = selected && selected[0] !== 'e'; tools.copy && (tools.copy.disabled = !has); tools.paste && (tools.paste.disabled = !clip); tools.del && (tools.del.disabled = !selected); }
    buildMapSel();
    emptyBox.append(h('div.card.glass', { style: { pointerEvents: 'auto', textAlign: 'center' } }, empty('network', 'Cartographie vide', 'Double-clique sur la feuille ou utilise le bouton + pour ajouter un équipement.', btn('Ajouter un équipement', { kind: 'primary', icon: 'plus', onClick: () => editNode() }))));
    shell.append(hudTL, mapBox, hudBR, hint, emptyBox);
    const onResize = () => { sizeShell(); status(); };
    window.addEventListener('resize', onResize);
    const ro = new ResizeObserver(() => status()); ro.observe(shell);
    requestAnimationFrame(() => { sizeShell(); fit(); redraw(); });
    return { el: h('div.stack', shell, h('div.hint.map-help', 'Double-clic : modifier ou créer · clic droit : menu · glisser un bord ou le coin bleu : redimensionner · molette : zoom · F : plein écran')),
      cleanup: () => { window.removeEventListener('keydown', onKey); window.removeEventListener('resize', onResize); document.removeEventListener('fullscreenchange', onFs); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); ro.disconnect(); } };
  },
};
