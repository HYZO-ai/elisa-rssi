import { h, clamp, saveFile, todayISO } from '../util.js';
import { icon } from '../icons.js';
import { MAP_ICON_NAMES } from '../icons.js';
import { sv } from '../charts.js';
import { S, client, commit, nid, nodesOf, edgesOf, groupsOf, nodeDims, EXPOSURES, EDGE_STYLES, EDGE_ARROWS, GROUP_KINDS, NODE_PALETTE, subscribe } from '../store.js';
import * as store from '../store.js';
import { SHEET, model, drawMap, standaloneSVG, boundsOf } from '../mapdraw.js';
import { toast, menu, closePop, formModal, confirmBox, modal, btn, empty, field } from '../ui.js';
import { logoDataURL } from '../reports.js';

const SWATCH = ['', '#dcebf6', '#d4e6ff', '#d2f0d2', '#fff0c2', '#ffdfb0', '#f9e3e1', '#f4d4ff', '#e3e7f4', '#d8e4e9'];
const EDGE_COL = ['#667c91', '#0a84ff', '#30d158', '#ff9f0a', '#ff453a', '#5e5ce6'];
const KINDS = () => store.CAT.kinds;

// ---------- bibliothèque (VLAN, types, conteneurs) ----------
const lib = (cat, cid = S.clientId) => S.db.catalog.filter((x) => x.clientId === cid && x.cat === cat).map((x) => x.value);
const types = () => [...new Set([...KINDS(), ...lib('type')])];
const containers = () => [...new Set([...GROUP_KINDS, ...lib('container')])];
function libraryEditor() {
  const cid = S.clientId; const body = h('div.stack', { style: { gap: '18px' } });
  const sec = (cat, title, hint) => {
    const list = h('div.chips'); const inp = h('input.input', { placeholder: 'Ajouter…', 'data-noenter': '1' });
    const draw = () => list.replaceChildren(...S.db.catalog.filter((x) => x.clientId === cid && x.cat === cat).map((x) => h('span.chip', x.value, h('button', { type: 'button', 'aria-label': 'Retirer', html: icon('x'), onclick: () => { S.db.catalog = S.db.catalog.filter((y) => y !== x); commit(); draw(); } }))));
    const add = () => { const v = inp.value.trim(); if (!v || lib(cat).includes(v)) return; S.db.catalog.push({ id: nid('catalog'), clientId: cid, cat, value: v }); inp.value = ''; commit(); draw(); };
    inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } };
    draw(); return h('div', h('b', title), h('div.hint', hint), h('div.row', { style: { margin: '8px 0' } }, inp, btn('Ajouter', { onClick: add })), list);
  };
  body.append(sec('vlan', 'VLAN / zones', 'Valeurs proposées dans la fiche d’un équipement.'), sec('type', 'Types d’équipement', 'S’ajoutent aux types standards.'), sec('container', 'Types de conteneur', 'S’ajoutent à : ' + GROUP_KINDS.join(', ') + '.'));
  modal({ title: 'Bibliothèque de la cartographie', sub: client().nom, body, actions: [{ label: 'Fermer', kind: 'primary', onClick: () => null }] });
}

// ---------- sélecteurs visuels ----------
function swatches(value, cols, onPick) {
  const wrap = h('div.swatches'); let cur = value || '';
  cols.forEach((c) => { const b = h('button', { type: 'button', title: c || 'Automatique', style: { background: c || 'conic-gradient(#d4e6ff,#d2f0d2,#ffdfb0,#f4d4ff,#d4e6ff)' }, class: c === cur ? 'on' : '', onclick: () => { cur = c; wrap.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); onPick(c); } }); wrap.append(b); });
  return wrap;
}
function iconPicker(value, onPick) {
  const wrap = h('div.pick'); let cur = value || '';
  const mk = (n) => { const b = h('button', { type: 'button', title: n || 'Automatique', class: n === cur ? 'on' : '', html: n ? icon(n) : '<span style="font-size:11px;font-weight:700">Auto</span>', onclick: () => { cur = n; wrap.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); onPick(n); } }); return b; };
  wrap.append(mk(''), ...MAP_ICON_NAMES.map(mk)); return wrap;
}

export default {
  id: 'map', title: 'Cartographie du SI', icon: 'network', sub: 'Équipements, zones et flux',
  render(ctx) {
    const cid = S.clientId;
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

    const m = () => model(cid);
    const find = (ref) => ref && (ref[0] === 'n' ? S.db.nodes.find((x) => x.clientId === cid && 'n' + x.id === ref) : S.db.groups.find((x) => x.clientId === cid && 'g' + x.id === ref));
    const apply = () => world.setAttribute('transform', `translate(${V.x},${V.y}) scale(${V.k})`);
    const snap = () => JSON.stringify({ n: nodesOf(cid), e: edgesOf(cid), g: groupsOf(cid) });
    const push = () => { undo.push(snap()); if (undo.length > 30) undo.shift(); };
    const doUndo = () => { const s = undo.pop(); if (!s) return toast('Rien à annuler', 'info'); const o = JSON.parse(s); S.db.nodes = S.db.nodes.filter((x) => x.clientId !== cid).concat(o.n); S.db.edges = S.db.edges.filter((x) => x.clientId !== cid).concat(o.e); S.db.groups = S.db.groups.filter((x) => x.clientId !== cid).concat(o.g); selected = null; commit(); redraw(); };
    const status = () => { const mm = m(); hint.textContent = linkFrom ? 'Clique l’équipement de destination (Échap pour annuler)' : mode === 'draw' ? 'Trace un rectangle pour créer un conteneur' : `${mm.nodes.length} équipement(s) · ${mm.edges.length} flux · ${mm.groups.length} conteneur(s) · zoom ${Math.round(V.k * 100)} %`; };
    let raf = 0;
    const redraw = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { drawMap(content, m(), { selected: selected && String(selected).startsWith('e') ? null : selected }); gridRect.style.display = grid ? '' : 'none'; if (selected && String(selected)[0] === 'e') { const el = content.querySelector(`[data-edge="${String(selected).slice(1)}"] .ln`); content.querySelectorAll(`[data-edge="${String(selected).slice(1)}"] .ln`).forEach((l) => { l.setAttribute('stroke-width', 5); l.style.filter = 'drop-shadow(0 0 4px #0a84ff)'; }); } status(); toolbarState(); }); };
    const toSheet = (e) => { const r = svg.getBoundingClientRect(); return [(e.clientX - r.left - V.x) / V.k, (e.clientY - r.top - V.y) / V.k]; };
    const fit = () => { const b = boundsOf(m()); const r = svg.getBoundingClientRect(); if (!b) { V.k = .6; V.x = 40; V.y = 30; } else { const w = b.x1 - b.x0 + 120, hh = b.y1 - b.y0 + 120; V.k = clamp(Math.min(r.width / w, r.height / hh), .35, 1.4); V.x = (r.width - (b.x1 - b.x0) * V.k) / 2 - b.x0 * V.k; V.y = (r.height - (b.y1 - b.y0) * V.k) / 2 - b.y0 * V.k; } smooth(); apply(); status(); };
    const smooth = () => { world.style.transition = 'transform .45s cubic-bezier(.2,.8,.2,1)'; setTimeout(() => (world.style.transition = ''), 480); };
    const zoomAt = (f, cx, cy) => { const r = svg.getBoundingClientRect(); cx ??= r.width / 2; cy ??= r.height / 2; const k = clamp(V.k * f, .35, 3); V.x = cx - (cx - V.x) * (k / V.k); V.y = cy - (cy - V.y) * (k / V.k); V.k = k; apply(); status(); };

    // ---------- édition ----------
    async function editNode(n, at) {
      const isNew = !n; const o = n || { kind: 'Serveur', label: '', vendor: '', zone: '', exposure: 'Interne', color: '', icon: '' };
      let color = o.color || '', ic = o.icon || ''; const vl = lib('vlan');
      const extra = h('div.stack', { style: { gap: '12px', marginTop: '14px' } }, field('Couleur', swatches(color, SWATCH, (c) => (color = c))), field('Icône', iconPicker(ic, (i) => (ic = i))));
      const r = await formModal({ title: isNew ? 'Nouvel équipement' : 'Équipement', wide: true, extra, fields: [
        { key: 'label', label: 'Nom', value: o.label, full: true }, { key: 'kind', label: 'Type', type: 'select', options: types(), value: o.kind, search: true },
        { key: 'vendor', label: 'Fabricant / technologie', value: o.vendor },
        vl.length ? { key: 'zone', label: 'VLAN / zone', type: 'select', options: ['', ...new Set([...vl, o.zone].filter(Boolean))], value: o.zone } : { key: 'zone', label: 'VLAN / zone', value: o.zone },
        { key: 'exposure', label: 'Exposition', type: 'select', options: EXPOSURES, value: o.exposure }], validate: (v) => (!v.label ? 'Le nom est obligatoire.' : null) });
      if (!r) return; push();
      if (isNew) { const [x, y] = at || [V.k ? (-V.x + 300) / V.k : 200, (-V.y + 200) / V.k]; S.db.nodes.push({ id: nid('node'), clientId: cid, ...r, color, icon: ic, x: Math.round(x), y: Math.round(y) }); selected = 'n' + S.db.nodes[S.db.nodes.length - 1].id; }
      else Object.assign(n, r, { color, icon: ic });
      commit(); redraw();
    }
    async function editGroup(g, rect) {
      const isNew = !g; const o = g || { label: '', kind: 'VLAN', color: '#dcebf6', icon: '' }; let color = o.color || '#dcebf6', ic = o.icon || '';
      const extra = h('div.stack', { style: { gap: '12px', marginTop: '14px' } }, field('Couleur', swatches(color, SWATCH.slice(1), (c) => (color = c))), field('Icône', iconPicker(ic, (i) => (ic = i))));
      const r = await formModal({ title: isNew ? 'Nouveau conteneur' : 'Conteneur', extra, fields: [{ key: 'label', label: 'Nom', value: o.label, full: true }, { key: 'kind', label: 'Type', type: 'select', options: containers(), value: o.kind, full: true }], validate: (v) => (!v.label ? 'Le nom est obligatoire.' : null) });
      if (!r) { if (isNew) redraw(); return; } push();
      if (isNew) { S.db.groups.push({ id: nid('group'), clientId: cid, ...r, color, icon: ic, ...rect }); selected = 'g' + S.db.groups[S.db.groups.length - 1].id; } else Object.assign(g, r, { color, icon: ic });
      commit(); redraw();
    }
    async function editEdge(e) {
      let col = e.color || EDGE_COL[0];
      const extra = h('div.stack', { style: { marginTop: '14px' } }, field('Couleur', swatches(col, EDGE_COL, (c) => (col = c))));
      const r = await formModal({ title: 'Flux', extra, fields: [{ key: 'label', label: 'Libellé (protocole, port…)', value: e.label, full: true }, { key: 'style', label: 'Trait', type: 'select', options: EDGE_STYLES, value: e.style || 'Simple' }, { key: 'arrow', label: 'Flèche', type: 'select', options: EDGE_ARROWS, value: e.arrow || 'Fin' }] });
      if (!r) return; push(); Object.assign(e, r, { color: col }); commit(); redraw();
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
    const copy = () => { const o = find(selected); if (!o || selected[0] === 'e') return; clip = { ref: selected[0], o: JSON.parse(JSON.stringify(o)) }; toast('Copié'); };
    const paste = () => { if (!clip) return; push(); const o = { ...clip.o, id: nid(clip.ref === 'n' ? 'node' : 'group'), clientId: cid, x: clip.o.x + 40, y: clip.o.y + 40 }; if (o.label && clip.ref === 'n') o.label += ' (copie)'; (clip.ref === 'n' ? S.db.nodes : S.db.groups).push(o); clip.o = { ...o }; selected = clip.ref + o.id; commit(); redraw(); };
    const startLink = (ref) => { linkFrom = ref; mode = 'select'; svg.classList.remove('draw'); status(); };

    // ---------- pointeur ----------
    let drag = null;
    const refOf = (t) => t.closest('[data-ref]')?.dataset.ref || null; const edgeOf = (t) => t.closest('[data-edge]')?.dataset.edge || null;
    svg.addEventListener('pointerdown', (e) => {
      if (e.button === 2) return; closePop(); svg.focus({ preventScroll: true });
      const ref = refOf(e.target), ed = edgeOf(e.target);
      if (linkFrom) { if (ref && ref !== linkFrom) { push(); S.db.edges.push({ id: nid('edge'), clientId: cid, source: linkFrom, target: ref, label: '', color: EDGE_COL[0], style: 'Simple', arrow: 'Fin' }); selected = 'e' + S.db.edges[S.db.edges.length - 1].id; linkFrom = null; commit(); redraw(); editEdge(S.db.edges[S.db.edges.length - 1]); } return; }
      svg.setPointerCapture(e.pointerId); const [sx, sy] = toSheet(e);
      if (mode === 'draw' && !ref) { drag = { t: 'draw', sx, sy, x: sx, y: sy }; ghost.setAttribute('display', ''); return; }
      if (ref) {
        selected = ref; const o = find(ref); if (!o) return; push();
        const moved = [{ o, x: o.x, y: o.y }];
        if (ref[0] === 'g') S.db.nodes.filter((n) => n.clientId === cid).forEach((n) => { const [w, hh] = nodeDims(n); const cx = n.x + w / 2, cy = n.y + hh / 2; if (cx > o.x && cx < o.x + o.w && cy > o.y && cy < o.y + o.h) moved.push({ o: n, x: n.x, y: n.y }); });
        drag = { t: 'move', sx, sy, moved, did: false }; redraw(); return;
      }
      if (ed) { selected = 'e' + ed; redraw(); return; }
      selected = null; drag = { t: 'pan', cx: e.clientX, cy: e.clientY, x: V.x, y: V.y }; svg.classList.add('panning'); redraw();
    });
    svg.addEventListener('pointermove', (e) => {
      if (!drag) return;
      if (drag.t === 'pan') { V.x = drag.x + e.clientX - drag.cx; V.y = drag.y + e.clientY - drag.cy; apply(); return; }
      const [x, y] = toSheet(e);
      if (drag.t === 'move') { const dx = x - drag.sx, dy = y - drag.sy; if (!drag.did && Math.hypot(dx, dy) < 3) return; drag.did = true; drag.moved.forEach((v) => { v.o.x = clamp(Math.round((v.x + dx) / 10) * 10, 0, SHEET.w - 40); v.o.y = clamp(Math.round((v.y + dy) / 10) * 10, 0, SHEET.h - 40); }); redraw(); }
      else if (drag.t === 'draw') { drag.x = x; drag.y = y; ghost.setAttribute('x', Math.min(drag.sx, x)); ghost.setAttribute('y', Math.min(drag.sy, y)); ghost.setAttribute('width', Math.abs(x - drag.sx)); ghost.setAttribute('height', Math.abs(y - drag.sy)); }
    });
    const up = () => {
      if (!drag) return; const d = drag; drag = null; svg.classList.remove('panning');
      if (d.t === 'move') { if (d.did) commit(); else undo.pop(); }
      if (d.t === 'draw') { ghost.setAttribute('display', 'none'); const w = Math.abs(d.x - d.sx), hh = Math.abs(d.y - d.sy); mode = 'select'; svg.classList.remove('draw'); toolbarState(); if (w > 60 && hh > 50) editGroup(null, { x: Math.round(Math.min(d.sx, d.x) / 10) * 10, y: Math.round(Math.min(d.sy, d.y) / 10) * 10, w: Math.round(w / 10) * 10, h: Math.round(hh / 10) * 10 }); status(); }
    };
    svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', up);
    svg.addEventListener('wheel', (e) => { e.preventDefault(); const r = svg.getBoundingClientRect(); zoomAt(Math.exp(-e.deltaY * .0013), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
    svg.addEventListener('dblclick', (e) => { const tg = document.elementFromPoint(e.clientX, e.clientY) || e.target; const ref = refOf(tg), ed = edgeOf(tg); if (ref) { const o = find(ref); ref[0] === 'n' ? editNode(o) : editGroup(o); } else if (ed) editEdge(S.db.edges.find((x) => String(x.id) === ed)); else if (mode === 'select') editNode(null, toSheet(e).map((v) => Math.round(v / 10) * 10)); });
    svg.addEventListener('contextmenu', (e) => {
      e.preventDefault(); const ref = refOf(e.target), ed = edgeOf(e.target); const pt = { x: e.clientX, y: e.clientY }; const at = toSheet(e).map((v) => Math.round(v / 10) * 10);
      if (ref) { selected = ref; redraw(); const o = find(ref); menu([{ icon: 'edit', label: 'Modifier', onClick: () => (ref[0] === 'n' ? editNode(o) : editGroup(o)) }, { icon: 'link', label: 'Créer un flux depuis ici', onClick: () => startLink(ref) }, { icon: 'copy', label: 'Copier', onClick: copy }, { sep: true }, { icon: 'trash', label: 'Supprimer', danger: true, onClick: () => del(ref) }], pt); }
      else if (ed) { selected = 'e' + ed; redraw(); const o = S.db.edges.find((x) => String(x.id) === ed); menu([{ icon: 'edit', label: 'Modifier le flux', onClick: () => editEdge(o) }, { sep: true }, { icon: 'trash', label: 'Supprimer le flux', danger: true, onClick: () => del('e' + ed) }], pt); }
      else menu([{ icon: 'plus', label: 'Nouvel équipement ici', onClick: () => editNode(null, at) }, { icon: 'paste', label: 'Coller', disabled: !clip, onClick: paste }], pt);
    });
    const onKey = (e) => {
      if (document.querySelector('.scrim') || /INPUT|TEXTAREA/.test(document.activeElement?.tagName)) return;
      const mod = e.ctrlKey || e.metaKey;
      if (e.key === 'Escape') { linkFrom = null; mode = 'select'; svg.classList.remove('draw'); selected = null; redraw(); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && selected) { e.preventDefault(); del(selected); }
      else if (mod && e.key.toLowerCase() === 'c') copy(); else if (mod && e.key.toLowerCase() === 'v') paste(); else if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); doUndo(); }
    };
    window.addEventListener('keydown', onKey);

    // ---------- export ----------
    const build = async () => { const mm = m(); if (!boundsOf(mm)) { toast('La cartographie est vide', 'info'); return null; } return standaloneSVG(mm, { header: `${client().nom} — ${new Date().toLocaleDateString('fr-FR')}`, logo: await logoDataURL() }); };
    const exportSVG = async () => { const r = await build(); if (!r) return; const n = await saveFile(new Blob([new XMLSerializer().serializeToString(r.svg)], { type: 'image/svg+xml' }), 'Cartographie_SI.svg', [{ description: 'SVG', accept: { 'image/svg+xml': ['.svg'] } }]); if (n) toast('SVG exporté'); };
    const exportPNG = async () => {
      const r = await build(); if (!r) return; const scale = Math.min(2, 8000 / Math.max(r.W, r.H));
      const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(r.svg)], { type: 'image/svg+xml' }));
      const img = new Image(); await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
      const cv = document.createElement('canvas'); cv.width = Math.round(r.W * scale); cv.height = Math.round(r.H * scale); const cx = cv.getContext('2d'); cx.drawImage(img, 0, 0, cv.width, cv.height); URL.revokeObjectURL(url);
      const blob = await new Promise((res) => cv.toBlob(res, 'image/png')); const n = await saveFile(blob, 'Cartographie_SI.png', [{ description: 'PNG', accept: { 'image/png': ['.png'] } }]); if (n) toast('PNG exporté');
    };

    // ---------- barre d'outils ----------
    const tools = {};
    const tb = (key, ic, title, fn) => (tools[key] = h('button.ibtn', { type: 'button', title, 'aria-label': title, html: icon(ic), onclick: fn }));
    const hudTL = h('div.map-hud.tl.glass', tb('node', 'plus', 'Nouvel équipement', () => editNode()), tb('group', 'layers', 'Dessiner un conteneur', () => { mode = mode === 'draw' ? 'select' : 'draw'; linkFrom = null; svg.classList.toggle('draw', mode === 'draw'); status(); toolbarState(); }), tb('link', 'link', 'Créer un flux', () => { if (!selected || selected[0] === 'e') return toast('Sélectionne d’abord un équipement source', 'info'); startLink(selected); }),
      h('span', { style: { width: '1px', background: 'var(--hair)', margin: '4px 2px' } }), tb('grid', 'grid', 'Grille', () => { grid = !grid; redraw(); }), tb('undo', 'undo', 'Annuler (Ctrl+Z)', doUndo), tb('copy', 'copy', 'Copier (Ctrl+C)', copy), tb('paste', 'paste', 'Coller (Ctrl+V)', paste), tb('del', 'trash', 'Supprimer (Suppr)', () => del(selected)), tb('lib', 'settings', 'Bibliothèque', libraryEditor));
    const hudBR = h('div.map-hud.br.glass', tb('zo', 'zoomout', 'Zoom arrière', () => zoomAt(1 / 1.25)), tb('zi', 'zoomin', 'Zoom avant', () => zoomAt(1.25)), tb('fit', 'fit', 'Ajuster à la fenêtre', fit),
      h('span', { style: { width: '1px', background: 'var(--hair)', margin: '4px 2px' } }), tb('exp', 'download', 'Exporter', () => menu([{ icon: 'file', label: 'Exporter en SVG', onClick: exportSVG }, { icon: 'file', label: 'Exporter en PNG', onClick: exportPNG }], tools.exp, { align: 'right' })));
    function toolbarState() { tools.group?.classList.toggle('on', mode === 'draw'); tools.link?.classList.toggle('on', !!linkFrom); tools.grid?.classList.toggle('on', grid); tools.undo && (tools.undo.disabled = !undo.length); const has = selected && selected[0] !== 'e'; tools.copy && (tools.copy.disabled = !has); tools.paste && (tools.paste.disabled = !clip); tools.del && (tools.del.disabled = !selected); }
    shell.append(hudTL, hudBR, hint);
    if (!m().nodes.length && !m().groups.length) shell.append(h('div', { style: { position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', pointerEvents: 'none' } }, h('div.card.glass', { style: { pointerEvents: 'auto', textAlign: 'center' } }, empty('network', 'Cartographie vide', 'Double-clique sur la feuille ou utilise le bouton + pour ajouter un équipement.', btn('Ajouter un équipement', { kind: 'primary', icon: 'plus', onClick: () => editNode() })))));
    const ro = new ResizeObserver(() => status()); ro.observe(shell);
    requestAnimationFrame(() => { fit(); redraw(); });
    return { el: h('div.stack', shell, h('div.hint', 'Double-clic : modifier ou créer · clic droit : menu · molette : zoom · glisser sur le fond : déplacer · glisser un conteneur déplace son contenu.')), cleanup: () => { window.removeEventListener('keydown', onKey); ro.disconnect(); } };
  },
};
