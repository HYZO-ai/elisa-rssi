import { sv } from './charts.js';
import { S, nodesOf, edgesOf, groupsOf, nodeDims, nodeRows, NODE_PALETTE, KIND_ICON } from './store.js';
import { iconInner, hasIcon } from './icons.js';

export const SHEET = { w: 5000, h: 3500 };
export const nodeKey = (n) => 'n' + n.id;
export const groupKey = (g) => 'g' + g.id;
export function model(cid = S.clientId) { return { nodes: nodesOf(cid), edges: edgesOf(cid), groups: groupsOf(cid) }; }
export function nodeFill(n) { return n.color || NODE_PALETTE[n.kind] || '#e8edf2'; }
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
// Dessine tout le schéma dans le groupe SVG g (repère « feuille »)
export function drawMap(g, m, { selected = null, grid = false } = {}) {
  g.replaceChildren();
  const gg = sv('g'), eg = sv('g'), ng = sv('g'); g.append(gg, eg, ng);
  m.groups.forEach((o) => {
    const sel = selected === 'g' + o.id;
    const grp = sv('g', { class: 'mgroup', 'data-ref': 'g' + o.id, style: 'cursor:move' });
    grp.append(sv('rect', { class: 'bx', x: o.x, y: o.y, width: o.w, height: o.h, rx: 22, fill: o.color || '#dcebf6', 'fill-opacity': .62, stroke: sel ? '#0a84ff' : '#7295b4', 'stroke-width': sel ? 3.5 : 2, 'stroke-dasharray': '10 6' }));
    const label = `${o.kind}  •  ${o.label}`.slice(0, 44);
    const cw = Math.max(110, label.length * 8 + 52);
    grp.append(sv('rect', { x: o.x + 10, y: o.y + 10, width: cw, height: 30, rx: 15, fill: '#ffffff', 'fill-opacity': .8 }));
    if (o.icon && hasIcon(o.icon)) { const ic = sv('g', { transform: `translate(${o.x + 18},${o.y + 14}) scale(.92)`, fill: 'none', stroke: INK, 'stroke-width': 1.9, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }); ic.innerHTML = iconInner(o.icon); grp.append(ic); }
    grp.append(sv('text', { x: o.x + (o.icon && hasIcon(o.icon) ? 46 : 26), y: o.y + 30, 'font-size': 13, 'font-weight': 650, fill: INK, 'font-family': 'Segoe UI,system-ui,sans-serif' }, label));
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
    if (e.label) { const cx = (x1 + x2) / 2, cy = (y1 + y2) / 2, bw = e.label.length * 7 + 18; grp.append(sv('rect', { x: cx - bw / 2, y: cy - 12, width: bw, height: 24, rx: 12, fill: '#fff', stroke: '#d5dee8' }), sv('text', { x: cx, y: cy + 4.5, 'text-anchor': 'middle', 'font-size': 12.5, 'font-weight': 650, fill: '#1f435f', 'font-family': 'Segoe UI,system-ui,sans-serif' }, e.label)); }
    eg.append(grp);
  });
  m.nodes.forEach((n) => {
    const [w, h] = nodeDims(n); const sel = selected === 'n' + n.id;
    const grp = sv('g', { class: 'mnode' + (sel ? ' sel' : ''), 'data-ref': 'n' + n.id });
    grp.append(sv('rect', { class: 'bx', x: n.x, y: n.y, width: w, height: h, rx: 18, fill: nodeFill(n), stroke: sel ? '#0a84ff' : 'rgba(23,50,76,.28)', 'stroke-width': sel ? 3.5 : 1.2 }));
    grp.append(sv('rect', { x: n.x + 10, y: n.y + 10, width: 36, height: 36, rx: 12, fill: '#ffffff', 'fill-opacity': .72 }));
    const ic = sv('g', { transform: `translate(${n.x + 16},${n.y + 16}) scale(1)`, fill: 'none', stroke: INK, 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }); ic.innerHTML = iconInner(nodeIcon(n)); grp.append(ic);
    nodeRows(n).forEach((r, i) => grp.append(sv('text', { x: n.x + 58, y: n.y + 26 + i * 22 - (i ? 2 : 0), 'font-size': i === 0 ? 14.5 : 12.5, 'font-weight': i === 0 ? 700 : 500, fill: i === 0 ? INK : '#34506b', 'font-family': 'Segoe UI,system-ui,sans-serif' }, r)));
    ng.append(grp);
  });
}
export function standaloneSVG(m, { header = null, logo = null } = {}) {
  const b = boundsOf(m); if (!b) return null;
  const pad = 50, top = header ? 130 : 0;
  const W = b.x1 - b.x0 + pad * 2, H = b.y1 - b.y0 + pad * 2;
  const svg = sv('svg', { xmlns: 'http://www.w3.org/2000/svg', viewBox: `0 0 ${W} ${H + top}`, width: W, height: H + top });
  svg.append(sv('rect', { width: W, height: H + top, fill: '#f6f9fc' }));
  if (header) {
    svg.append(sv('rect', { width: W, height: top - 10, fill: '#15283f' }), sv('text', { x: 40, y: 56, 'font-size': 34, 'font-weight': 700, fill: '#fff', 'font-family': 'Segoe UI,Arial,sans-serif' }, 'ELISA  |  CARTOGRAPHIE DU SI'), sv('text', { x: 42, y: 92, 'font-size': 18, fill: '#c6e7f3', 'font-family': 'Segoe UI,Arial,sans-serif' }, header));
    if (logo) svg.append(sv('image', { href: logo, x: W - 200, y: 12, width: 170, height: 96, preserveAspectRatio: 'xMidYMid meet' }));
  }
  const g = sv('g', { transform: `translate(${pad - b.x0},${top + pad - b.y0})` });
  svg.append(g); drawMap(g, m);
  return { svg, W, H: H + top };
}
