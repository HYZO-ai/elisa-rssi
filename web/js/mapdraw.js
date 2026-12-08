import { sv } from './charts.js';
import { S, nodesOf, edgesOf, groupsOf, nodeDims, nodeNatural, nodeRows, NODE_PALETTE, KIND_ICON, isHyper, vmRow, vmOutdated, nodeOutdated, findIPs, currentMapId } from './store.js';
import { iconInner, hasIcon } from './icons.js';

export const SHEET = { w: 5000, h: 3500 };
export const nodeKey = (n) => 'n' + n.id;
export const groupKey = (g) => 'g' + g.id;
// Une cartographie = les éléments d'un client rattachés à une carte (mapId)
export function model(cid = S.clientId, mapId) {
  const mid = mapId === undefined ? currentMapId(cid) : mapId;
  const keep = (x) => mid == null || x.mapId === mid;
  return { nodes: nodesOf(cid).filter(keep), edges: edgesOf(cid).filter(keep), groups: groupsOf(cid).filter(keep) };
}
export function nodeFill(n) { return n.color || NODE_PALETTE[n.kind] || '#e8edf2'; }
// Couleur sombre ? (texte clair pour rester lisible avec une couleur personnalisée foncée)
export function isDark(hex) { const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '')); if (!m) return false; const v = parseInt(m[1], 16), r = v >> 16 & 255, g = v >> 8 & 255, b = v & 255; return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 < .5; }
export function nodeIcon(n) { return n.icon && hasIcon(n.icon) ? n.icon : (KIND_ICON[n.kind] || 'box'); }
export function boundsOf(m) {
  const b = [];
  m.nodes.forEach((n) => { const [w, h] = nodeDims(n); b.push([n.x, n.y, n.x + w, n.y + h]); });
  m.groups.forEach((g) => b.push([g.x, g.y, g.x + g.w, g.y + g.h]));
  if (!b.length) return null;
  return { x0: Math.min(...b.map((v) => v[0])), y0: Math.min(...b.map((v) => v[1])), x1: Math.max(...b.map((v) => v[2])), y1: Math.max(...b.map((v) => v[3])) };
}
function boxOf(m, ref) {
  if (ref[0] === 'g') { const g = m.groups.find((x) => 'g' + x.id === ref); return g ? { cx: g.x + g.w / 2, cy: g.y + g.h / 2, hw: g.w / 2, hh: g.h / 2 } : null; }
  const n = m.nodes.find((x) => 'n' + x.id === ref); if (!n) return null;
  const [w, h] = nodeDims(n); return { cx: n.x + w / 2, cy: n.y + h / 2, hw: w / 2, hh: h / 2 };
}
function edgeEnds(m, e) {
  const a = boxOf(m, e.source), b = boxOf(m, e.target); if (!a || !b) return null;
  const dx = b.cx - a.cx, dy = b.cy - a.cy;
  const end = (o, sx, sy) => { const f = Math.max(Math.abs(sx) / Math.max(1, o.hw), Math.abs(sy) / Math.max(1, o.hh), 1e-9); return [o.cx + sx / f, o.cy + sy / f]; };
  return [end(a, dx, dy), end(b, -dx, -dy)];
}
const INK = '#17324c';
const FONT = 'Segoe UI,system-ui,sans-serif';
// Panneau « danger » rouge (équipement non à jour / système obsolète)
function warnBadge(x, y, size = 24, title = 'Non à jour / système plus supporté') {
  const g = sv('g', { class: 'mwarn', transform: `translate(${x},${y})` });
  const s = size;
  g.append(sv('path', { d: `M${s / 2} 1.5 L${s - 1.5} ${s - 2} Q${s - 1} ${s - .5} ${s - 3} ${s - .5} L3 ${s - .5} Q1 ${s - .5} 1.5 ${s - 2} Z`, fill: '#ff3b30', stroke: '#fff', 'stroke-width': 1.6, 'stroke-linejoin': 'round' }));
  g.append(sv('rect', { x: s / 2 - 1.4, y: s * .33, width: 2.8, height: s * .33, rx: 1.2, fill: '#fff' }), sv('circle', { cx: s / 2, cy: s * .8, r: 1.6, fill: '#fff' }));
  g.append(sv('title', {}, title));
  return g;
}
function ctrlBtn(x, y, name, action, title) {
  const g = sv('g', { class: 'mctl', 'data-action': action, transform: `translate(${x},${y})`, style: 'cursor:pointer' });
  g.append(sv('circle', { cx: 12, cy: 12, r: 12.5, fill: '#ffffff', 'fill-opacity': .92, stroke: 'rgba(23,50,76,.25)' }));
  const ic = sv('g', { transform: 'translate(3.5,3.5) scale(.71)', fill: 'none', stroke: INK, 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }); ic.innerHTML = iconInner(name); g.append(ic);
  g.append(sv('title', {}, title));
  return g;
}
const HANDLE = 12;
function resizeHandle(x, y) { return sv('rect', { class: 'mhandle', 'data-resize': 'br', x: x - HANDLE + 2, y: y - HANDLE + 2, width: HANDLE, height: HANDLE, rx: 3, fill: '#0a84ff', stroke: '#fff', 'stroke-width': 1.5, style: 'cursor:nwse-resize' }); }

// Dessine tout le schéma dans le groupe SVG g (repère « feuille »)
export function drawMap(g, m, { selected = null, interactive = false } = {}) {
  g.replaceChildren();
  const gg = sv('g'), eg = sv('g'), ng = sv('g'); g.append(gg, eg, ng);
  m.groups.forEach((o) => {
    const sel = selected === 'g' + o.id;
    const grp = sv('g', { class: 'mgroup', 'data-ref': 'g' + o.id, style: 'cursor:move' });
    grp.append(sv('rect', { class: 'bx', x: o.x, y: o.y, width: o.w, height: o.h, rx: 22, fill: o.color || '#dcebf6', 'fill-opacity': .62, stroke: sel ? '#0a84ff' : '#7295b4', 'stroke-width': sel ? 3.5 : 2, 'stroke-dasharray': '10 6' }));
    const label = `${o.kind}  •  ${o.label}`.slice(0, 44);
    const cw = Math.min(o.w - 20, Math.max(110, label.length * 8 + 52));
    grp.append(sv('rect', { x: o.x + 10, y: o.y + 10, width: Math.max(60, cw), height: 30, rx: 15, fill: '#ffffff', 'fill-opacity': .8 }));
    if (o.icon && hasIcon(o.icon)) { const ic = sv('g', { transform: `translate(${o.x + 18},${o.y + 14}) scale(.92)`, fill: 'none', stroke: INK, 'stroke-width': 1.9, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }); ic.innerHTML = iconInner(o.icon); grp.append(ic); }
    grp.append(sv('text', { x: o.x + (o.icon && hasIcon(o.icon) ? 46 : 26), y: o.y + 30, 'font-size': 13, 'font-weight': 650, fill: INK, 'font-family': FONT }, label));
    if (interactive && o.desc) grp.append(sv('title', {}, o.desc));
    if (interactive && sel) grp.append(resizeHandle(o.x + o.w, o.y + o.h));
    gg.append(grp);
  });
  m.edges.forEach((e) => {
    const ends = edgeEnds(m, e); if (!ends) return;
    const [[x1, y1], [x2, y2]] = ends; const col = e.color || '#667c91';
    const len = Math.max(1, Math.hypot(x2 - x1, y2 - y1)), ux = (x2 - x1) / len, uy = (y2 - y1) / len;
    const w = e.style === 'Gras' ? 6 : 2.4;
    const grp = sv('g', { class: 'medge', 'data-edge': e.id });
    grp.append(sv('line', { x1, y1, x2, y2, stroke: 'transparent', 'stroke-width': 16 }));
    const mk = (ox, oy) => sv('line', { class: 'ln', x1: x1 + ox, y1: y1 + oy, x2: x2 + ox, y2: y2 + oy, stroke: col, 'stroke-width': e.style === 'Double' ? 2.2 : w, 'stroke-linecap': 'round', 'stroke-dasharray': e.style === 'Pointillé' ? '9 7' : null });
    if (e.style === 'Double') { grp.append(mk(-uy * 3.5, ux * 3.5), mk(uy * 3.5, -ux * 3.5)); } else grp.append(mk(0, 0));
    const tip = (tx, ty, d) => { const s = 17, sp = 9, bx = tx - d * ux * s, by = ty - d * uy * s; return sv('polygon', { points: `${tx},${ty} ${bx - uy * sp},${by + ux * sp} ${bx + uy * sp},${by - ux * sp}`, fill: col, stroke: '#fff', 'stroke-width': 1 }); };
    if (e.arrow === 'Fin' || e.arrow === 'Deux sens') grp.append(tip(x2, y2, 1));
    if (e.arrow === 'Début' || e.arrow === 'Deux sens') grp.append(tip(x1, y1, -1));
    if (e.label) { const cx = (x1 + x2) / 2, cy = (y1 + y2) / 2, bw = e.label.length * 7 + 18; grp.append(sv('rect', { x: cx - bw / 2, y: cy - 12, width: bw, height: 24, rx: 12, fill: '#fff', stroke: '#d5dee8' }), sv('text', { x: cx, y: cy + 4.5, 'text-anchor': 'middle', 'font-size': 12.5, 'font-weight': 650, fill: '#1f435f', 'font-family': FONT }, e.label)); }
    eg.append(grp);
  });
  m.nodes.forEach((n) => {
    const [w, h] = nodeDims(n); const [nw, nh] = nodeNatural(n); const sel = selected === 'n' + n.id;
    const s = Math.max(.35, Math.min(3, Math.min(w / nw, h / nh)));
    const grp = sv('g', { class: 'mnode' + (sel ? ' sel' : ''), 'data-ref': 'n' + n.id });
    grp.append(sv('rect', { class: 'bx', x: n.x, y: n.y, width: w, height: h, rx: 18, fill: nodeFill(n), stroke: sel ? '#0a84ff' : 'rgba(23,50,76,.28)', 'stroke-width': sel ? 3.5 : 1.2 }));
    const c = sv('g', { transform: `translate(${n.x},${n.y}) scale(${s})` });
    c.append(sv('rect', { x: 10, y: 10, width: 36, height: 36, rx: 12, fill: '#ffffff', 'fill-opacity': .72 }));
    const ic = sv('g', { transform: 'translate(16,16)', fill: 'none', stroke: INK, 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }); ic.innerHTML = iconInner(nodeIcon(n)); c.append(ic);
    const rows = nodeRows(n);
    const dk = isDark(nodeFill(n));
    rows.forEach((r, i) => c.append(sv('text', { x: 58, y: 26 + i * 22 - (i ? 2 : 0), 'font-size': i === 0 ? 14.5 : 12.5, 'font-weight': i === 0 ? 700 : 500, fill: dk ? (i === 0 ? '#ffffff' : '#eef3f8') : (i === 0 ? INK : '#34506b'), 'font-family': FONT }, r)));
    if (isHyper(n)) {
      const vms = n.vms || []; const y0 = 28 + rows.length * 22 + 2;
      c.append(sv('text', { x: 14, y: y0 + 8, 'font-size': 11, 'font-weight': 700, fill: dk ? '#eef3f8' : '#4a6680', 'letter-spacing': '.04em', 'font-family': FONT }, `MACHINES VIRTUELLES (${vms.length})`));
      vms.forEach((vm, i) => {
        const y = y0 + 16 + i * 34; const old = vmOutdated(vm);
        const row = sv('g', { class: 'mvm', 'data-vm': i });
        row.append(sv('rect', { x: 12, y, width: nw - 24, height: 28, rx: 9, fill: '#ffffff', 'fill-opacity': .8, stroke: old ? '#ff3b30' : 'rgba(23,50,76,.18)', 'stroke-width': old ? 1.6 : 1 }));
        row.append(sv('text', { x: 24, y: y + 18.5, 'font-size': 12.5, 'font-weight': 550, fill: INK, 'font-family': FONT }, vmRow(n, vm)));
        if (old) row.append(warnBadge(nw - 40, y + 4, 19, 'VM non à jour / système plus supporté'));
        c.append(row);
      });
      if (interactive) {
        const y = y0 + 16 + vms.length * 34;
        const add = sv('g', { class: 'mctl', 'data-action': 'vmadd', style: 'cursor:pointer' });
        add.append(sv('rect', { x: 12, y, width: nw - 24, height: 26, rx: 9, fill: 'rgba(255,255,255,.35)', stroke: 'rgba(23,50,76,.35)', 'stroke-dasharray': '5 4' }), sv('text', { x: nw / 2, y: y + 17.5, 'text-anchor': 'middle', 'font-size': 12.5, 'font-weight': 650, fill: '#2f5878', 'font-family': FONT }, '+ Ajouter une VM'));
        add.append(sv('title', {}, 'Ajouter une machine virtuelle'));
        c.append(add);
      }
    }
    grp.append(c);
    const old = nodeOutdated(n);
    if (old) grp.append(warnBadge(n.x + w - 32, n.y + 8, 24));
    if (interactive && isHyper(n)) grp.append(ctrlBtn(n.x + w - (old ? 64 : 34), n.y + 8, 'settings', 'vms', 'Machines virtuelles et champs'));
    if (interactive && n.desc) grp.append(sv('title', {}, n.desc));
    if (interactive && sel) grp.append(resizeHandle(n.x + w, n.y + h));
    ng.append(grp);
  });
}

// Repère les adresses IP dans les textes du SVG : chaque adresse devient un <tspan class="ipm"> au contenu brouillé
export function maskIPs(root, mode = 'blur') {
  let count = 0;
  root.querySelectorAll('text').forEach((t) => {
    const txt = t.textContent; const hits = findIPs(txt); if (!hits.length) return;
    const parts = []; let at = 0;
    hits.forEach(([a, b]) => {
      if (a > at) parts.push(document.createTextNode(txt.slice(at, a)));
      // Gabarit fixe : ni la valeur ni la longueur de l'adresse ne transparaissent
      const d3 = () => String(100 + Math.floor(Math.random() * 900));
      const masked = mode === 'blur' ? `${d3()}.${d3()}.${d3()}.${d3()}` : '•••.•••.•••.•••';
      parts.push(sv('tspan', { class: 'ipm' }, masked)); at = b; count++;
    });
    if (at < txt.length) parts.push(document.createTextNode(txt.slice(at)));
    t.replaceChildren(...parts);
  });
  return count;
}

export function standaloneSVG(m, { header = null, logo = null, restricted = false } = {}) {
  const b = boundsOf(m); if (!b) return null;
  const pad = 50, band = header ? (restricted ? 186 : 120) : 0, top = header ? band + 10 : 0;
  const W = Math.max(b.x1 - b.x0 + pad * 2, restricted ? 1000 : 0), H = b.y1 - b.y0 + pad * 2;
  const svg = sv('svg', { xmlns: 'http://www.w3.org/2000/svg', viewBox: `0 0 ${W} ${H + top}`, width: W, height: H + top });
  svg.append(sv('rect', { width: W, height: H + top, fill: '#f6f9fc' }));
  if (header) {
    svg.append(sv('rect', { width: W, height: band, fill: '#15283f' }), sv('text', { x: 40, y: 56, 'font-size': 34, 'font-weight': 700, fill: '#fff', 'font-family': 'Segoe UI,Arial,sans-serif' }, 'ELISA  |  CARTOGRAPHIE DU SI'), sv('text', { x: 42, y: 92, 'font-size': 18, fill: '#c6e7f3', 'font-family': 'Segoe UI,Arial,sans-serif' }, header));
    if (restricted) svg.append(sv('text', { x: 40, y: 158, 'font-size': 44, 'font-weight': 800, fill: '#ff3b30', 'letter-spacing': '.04em', 'font-family': 'Segoe UI,Arial,sans-serif' }, 'DOCUMENT DIFFUSION RESTREINTE'));
    if (logo) svg.append(sv('image', { href: logo, x: W - 200, y: 12, width: 170, height: 96, preserveAspectRatio: 'xMidYMid meet' }));
  }
  const g = sv('g', { transform: `translate(${pad - b.x0 + (W - (b.x1 - b.x0 + pad * 2)) / 2},${top + pad - b.y0})` });
  svg.append(g); drawMap(g, m);
  return { svg, W, H: H + top };
}
