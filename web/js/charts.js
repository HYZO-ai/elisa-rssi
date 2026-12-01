import { h, tween, ease, esc, clamp } from './util.js';
import { bindTip, tip } from './ui.js';

const NS = 'http://www.w3.org/2000/svg';
export const sv = (tag, attrs = {}, ...kids) => { const e = document.createElementNS(NS, tag); for (const k in attrs) if (attrs[k] != null) e.setAttribute(k, attrs[k]); kids.flat().forEach((c) => c != null && e.append(c instanceof Node ? c : document.createTextNode(c))); return e; };
let uid = 0; const nextId = (p) => `${p}${++uid}`;
const css = (v, fb) => (getComputedStyle(document.querySelector('.dir') || document.documentElement).getPropertyValue(v).trim() || fb);
const pol = (cx, cy, r, a) => [cx + r * Math.cos(a), cy + r * Math.sin(a)];
function arcPath(cx, cy, r, a0, a1) {
  const [x0, y0] = pol(cx, cy, r, a0), [x1, y1] = pol(cx, cy, r, a1);
  return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${r} ${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

// ---------- anneau / donut ----------
export function donut(items, { size = 220, thick = 26, big = '', small = '', gap = .035 } = {}) {
  const total = items.reduce((a, i) => a + i.value, 0);
  const R = size / 2 - thick / 2 - 4, c = size / 2;
  const root = h('div.chart', { style: { maxWidth: size + 'px', margin: '0 auto' } });
  const svg = sv('svg', { viewBox: `0 0 ${size} ${size}` });
  svg.append(sv('circle', { cx: c, cy: c, r: R, fill: 'none', stroke: css('--track', '#0001'), 'stroke-width': thick }));
  const paths = []; let acc = 0;
  items.forEach((it, i) => {
    if (!it.value) return;
    const a0 = -Math.PI / 2 + 2 * Math.PI * acc / total, a1 = -Math.PI / 2 + 2 * Math.PI * (acc + it.value) / total; acc += it.value;
    const p = sv('path', { fill: 'none', stroke: it.color, 'stroke-width': thick, 'stroke-linecap': 'round', style: 'transition:stroke-width .25s,opacity .25s' });
    p._a = [a0, a1]; p._it = it; svg.append(p); paths.push(p);
  });
  const t1 = sv('text', { x: c, y: c + 2, 'text-anchor': 'middle', 'font-size': size * .2, 'font-weight': 750, fill: css('--fg', '#000'), 'letter-spacing': '-1' }, big);
  const t2 = sv('text', { x: c, y: c + size * .13, 'text-anchor': 'middle', 'font-size': size * .058, 'font-weight': 600, fill: css('--fg-3', '#888') }, small);
  svg.append(t1, t2); root.append(svg);
  if (!total) svg.append(sv('text', { x: c, y: c + size * .3, 'text-anchor': 'middle', 'font-size': 12, fill: css('--fg-3', '#888') }, 'Aucune donnée'));
  const draw = (p) => paths.forEach((el) => { const [a0, a1] = el._a; const span = (a1 - a0) * p; const g = Math.min(gap, span / 2); el.setAttribute('d', span < .02 ? '' : arcPath(c, c, R, a0 + g * p, a0 + Math.max(span - g * p, g))); });
  tween(1200, draw, ease.out);
  paths.forEach((p) => {
    p.addEventListener('mouseenter', () => { paths.forEach((o) => (o.style.opacity = o === p ? 1 : .35)); p.setAttribute('stroke-width', thick + 7); });
    p.addEventListener('mousemove', (e) => tip.show(`${esc(p._it.label)}<small>${p._it.value} · ${Math.round(100 * p._it.value / total)} %</small>`, e.clientX, e.clientY));
    p.addEventListener('mouseleave', () => { paths.forEach((o) => (o.style.opacity = 1)); p.setAttribute('stroke-width', thick); tip.hide(); });
  });
  return root;
}
export const legend = (items) => h('div.legend', items.map((i) => h('span', h('i', { style: { background: i.color } }), `${i.label}${i.value != null ? ' · ' + i.value : ''}`)));

// ---------- barre empilée ----------
export function stackedBar(items, { height = 38 } = {}) {
  const total = items.reduce((a, i) => a + i.value, 0);
  const root = h('div', { style: { display: 'flex', height: height + 'px', borderRadius: '14px', overflow: 'hidden', background: 'var(--track)', gap: '2px' } });
  items.forEach((it) => {
    if (!it.value) return;
    const seg = h('div', { style: { width: '0%', background: it.color, transition: 'width 1.3s cubic-bezier(.22,.9,.25,1)', minWidth: '0', position: 'relative' } });
    root.append(seg); requestAnimationFrame(() => requestAnimationFrame(() => (seg.style.width = (100 * it.value / total) + '%')));
    bindTip(seg, () => `${esc(it.label)}<small>${it.value} · ${Math.round(100 * it.value / total)} %</small>`);
  });
  return root;
}

// ---------- barres horizontales ----------
export function hbars(rows, { right = (r) => Math.round(r.value) + ' %', max = 100 } = {}) {
  const root = h('div');
  rows.forEach((r, i) => {
    const bar = h('i', { style: { background: r.color || 'linear-gradient(90deg,var(--accent),var(--teal))', transitionDelay: i * 70 + 'ms' } });
    const row = h('div.hbar', h('div.nm', { title: r.label }, r.label), h('div.tr', bar), h('div.pc', right(r)));
    root.append(row);
    requestAnimationFrame(() => requestAnimationFrame(() => (bar.style.width = clamp(100 * r.value / max, 0, 100) + '%')));
    if (r.tip) bindTip(row, () => r.tip);
  });
  return root;
}

// ---------- radar ----------
export function radar(labels, values, { size = 440 } = {}) {
  const W = size, Hh = size * .86, cx = W / 2, cy = Hh / 2 + 4, R = Math.min(W * .27, Hh * .34);
  const n = labels.length;
  const root = h('div.chart');
  const id = nextId('rg');
  const svg = sv('svg', { viewBox: `-70 0 ${W + 140} ${Hh}` });
  svg.append(sv('defs', {}, sv('radialGradient', { id, cx: '50%', cy: '50%', r: '60%' }, sv('stop', { offset: '0', 'stop-color': css('--accent', '#0a84ff'), 'stop-opacity': '.45' }), sv('stop', { offset: '1', 'stop-color': css('--accent', '#0a84ff'), 'stop-opacity': '.12' }))));
  const ang = (i) => -Math.PI / 2 + 2 * Math.PI * i / n;
  const pt = (i, f) => pol(cx, cy, R * f, ang(i));
  [.25, .5, .75, 1].forEach((l) => svg.append(sv('polygon', { points: labels.map((_, i) => pt(i, l).join(',')).join(' '), fill: l === 1 ? css('--glass-weak', '#fff1') : 'none', stroke: css('--hair', '#0002'), 'stroke-width': 1 })));
  labels.forEach((l, i) => { const [x, y] = pt(i, 1); svg.append(sv('line', { x1: cx, y1: cy, x2: x, y2: y, stroke: css('--hair', '#0002') })); });
  const shape = sv('polygon', { fill: `url(#${id})`, stroke: css('--accent', '#0a84ff'), 'stroke-width': 2.8, 'stroke-linejoin': 'round' });
  svg.append(shape);
  const dots = values.map((v, i) => { const d = sv('circle', { r: 5, fill: css('--accent', '#0a84ff'), stroke: '#fff', 'stroke-width': 2, style: 'cursor:pointer' }); svg.append(d); return d; });
  labels.forEach((l, i) => {
    const [x, y] = pol(cx, cy, R * 1.2, ang(i)); const ax = Math.abs(x - cx) < 8 ? 'middle' : x > cx ? 'start' : 'end';
    const dx = ax === 'start' ? 6 : ax === 'end' ? -6 : 0;
    svg.append(sv('text', { x: x + dx, y: y - 2, 'text-anchor': ax, 'font-size': 12.5, 'font-weight': 650, fill: css('--fg', '#000') }, l), sv('text', { x: x + dx, y: y + 14, 'text-anchor': ax, 'font-size': 12, 'font-weight': 700, fill: css('--accent', '#0a84ff') }, Math.round(values[i]) + ' %'));
  });
  const draw = (p) => { shape.setAttribute('points', values.map((v, i) => pt(i, v / 100 * p).join(',')).join(' ')); dots.forEach((d, i) => { const [x, y] = pt(i, values[i] / 100 * p); d.setAttribute('cx', x); d.setAttribute('cy', y); }); };
  draw(0); tween(1300, draw, ease.back);
  dots.forEach((d, i) => { d.addEventListener('mousemove', (e) => tip.show(`${esc(labels[i])}<small>${Math.round(values[i])} % conformes</small>`, e.clientX, e.clientY)); d.addEventListener('mouseleave', () => tip.hide()); d.addEventListener('mouseenter', () => d.setAttribute('r', 8)); d.addEventListener('mouseleave', () => d.setAttribute('r', 5)); });
  root.append(svg); return root;
}

// ---------- courbe lissée ----------
export function lineChart(points, { w = 900, ht = 320, fmt = (d, long) => (d instanceof Date ? d.toLocaleDateString('fr-FR', long ? { month: 'long', year: 'numeric' } : { month: 'short' }) : d) } = {}) {
  const padL = 46, padR = 22, padT = 18, padB = 36;
  const root = h('div.chart'); const id = nextId('lc'), clip = nextId('cp');
  const svg = sv('svg', { viewBox: `0 0 ${w} ${ht}` });
  const X = (i) => padL + (w - padL - padR) * i / Math.max(1, points.length - 1);
  const Y = (v) => padT + (ht - padT - padB) * (1 - v / 100);
  const acc = css('--accent', '#0a84ff');
  svg.append(sv('defs', {}, sv('linearGradient', { id, x1: 0, y1: 0, x2: 0, y2: 1 }, sv('stop', { offset: '0', 'stop-color': acc, 'stop-opacity': '.4' }), sv('stop', { offset: '1', 'stop-color': acc, 'stop-opacity': '0' })), sv('clipPath', { id: clip }, sv('rect', { x: 0, y: 0, width: 0, height: ht }))));
  [0, 25, 50, 75, 100].forEach((p) => { svg.append(sv('line', { x1: padL, x2: w - padR, y1: Y(p), y2: Y(p), stroke: css('--hair', '#0002'), 'stroke-dasharray': '3 6' }), sv('text', { x: padL - 10, y: Y(p) + 4, 'text-anchor': 'end', 'font-size': 11.5, fill: css('--fg-3', '#888') }, p + ' %')); });
  points.forEach((p, i) => { if (i % 2 === 0 || i === points.length - 1) svg.append(sv('text', { x: X(i), y: ht - 10, 'text-anchor': 'middle', 'font-size': 11.5, fill: css('--fg-3', '#888') }, fmt(p.date))); });
  const xy = points.map((p, i) => [X(i), Y(p.value)]);
  let d = `M${xy[0][0]} ${xy[0][1]}`;
  for (let i = 0; i < xy.length - 1; i++) { const p0 = xy[i - 1] || xy[i], p1 = xy[i], p2 = xy[i + 1], p3 = xy[i + 2] || p2; const cl = (v) => Math.min(Y(0), Math.max(Y(100), v)); d += `C${p1[0] + (p2[0] - p0[0]) / 6} ${cl(p1[1] + (p2[1] - p0[1]) / 6)},${p2[0] - (p3[0] - p1[0]) / 6} ${cl(p2[1] - (p3[1] - p1[1]) / 6)},${p2[0]} ${p2[1]}`; }
  const g = sv('g', { 'clip-path': `url(#${clip})` });
  g.append(sv('path', { d: d + `L${xy.at(-1)[0]} ${Y(0)}L${xy[0][0]} ${Y(0)}Z`, fill: `url(#${id})` }), sv('path', { d, fill: 'none', stroke: acc, 'stroke-width': 3.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
  xy.forEach(([x, y]) => g.append(sv('circle', { cx: x, cy: y, r: 4.5, fill: css('--glass-strong', '#fff'), stroke: acc, 'stroke-width': 2.5 })));
  const guide = sv('line', { y1: padT, y2: ht - padB, stroke: acc, 'stroke-opacity': .5, 'stroke-dasharray': '4 4', opacity: 0 });
  const hot = sv('circle', { r: 7, fill: acc, stroke: '#fff', 'stroke-width': 2.5, opacity: 0 });
  svg.append(g, guide, hot);
  const rect = svg.querySelector('clipPath rect');
  tween(1600, (p) => rect.setAttribute('width', (w * p).toFixed(1)), ease.inOut);
  svg.addEventListener('mousemove', (e) => {
    const r = svg.getBoundingClientRect(); const x = (e.clientX - r.left) / r.width * w;
    let k = 0, best = 1e9; xy.forEach(([px], i) => { const dd = Math.abs(px - x); if (dd < best) { best = dd; k = i; } });
    guide.setAttribute('x1', xy[k][0]); guide.setAttribute('x2', xy[k][0]); guide.setAttribute('opacity', 1);
    hot.setAttribute('cx', xy[k][0]); hot.setAttribute('cy', xy[k][1]); hot.setAttribute('opacity', 1);
    tip.show(`${fmt(points[k].date, true)}<small>${points[k].value.toFixed(0)} % conformes avec preuve</small>`, e.clientX, e.clientY);
  });
  svg.addEventListener('mouseleave', () => { guide.setAttribute('opacity', 0); hot.setAttribute('opacity', 0); tip.hide(); });
  root.append(svg); return root;
}

// ---------- petit anneau de progression ----------
export function ring(pct, { size = 54, thick = 6, color } = {}) {
  const R = (size - thick) / 2, c = size / 2, L = 2 * Math.PI * R;
  const col = color || (pct == null ? css('--fg-3', '#888') : pct >= 75 ? '#30d158' : pct >= 40 ? '#ff9f0a' : '#ff453a');
  const arc = sv('circle', { cx: c, cy: c, r: R, fill: 'none', stroke: col, 'stroke-width': thick, 'stroke-linecap': 'round', 'stroke-dasharray': `0 ${L}`, transform: `rotate(-90 ${c} ${c})` });
  const svg = sv('svg', { viewBox: `0 0 ${size} ${size}`, class: 'dom-ring' }, sv('circle', { cx: c, cy: c, r: R, fill: 'none', stroke: css('--track', '#0001'), 'stroke-width': thick }), arc, sv('text', { x: c, y: c + 4, 'text-anchor': 'middle', 'font-size': size * .26, 'font-weight': 750, fill: css('--fg', '#000') }, pct == null ? '—' : Math.round(pct) + '%'));
  tween(1100, (p) => arc.setAttribute('stroke-dasharray', `${(L * (pct || 0) / 100 * p).toFixed(2)} ${L}`));
  return svg;
}

// ---------- matrice 5×5 ----------
export function riskMatrix(risks, { onPick, impacts, likes } = {}) {
  const root = h('div.rm'); const cells = new Map();
  for (let i = 5; i >= 1; i--) {
    root.append(h('div.ax', i));
    for (let v = 1; v <= 5; v++) {
      const list = risks.filter((r) => r.impact === i && r.vraisemblance === v), s = i * v;
      const cell = h('div.cell', { class: (s >= 15 ? 'c-high' : s >= 8 ? 'c-mid' : 'c-low') + (list.length ? '' : ' c0'), style: { '--d': (5 - i) * 5 + v } }, list.length || '');
      cell.onclick = () => { root.querySelectorAll('.cell.sel').forEach((c) => c.classList.remove('sel')); cell.classList.add('sel'); onPick && onPick(list, i, v); };
      bindTip(cell, () => `${impacts[i - 1]} × ${likes[v - 1]}<small>Score ${s}/25 · ${list.length} scénario(s)</small>`);
      root.append(cell);
    }
  }
  root.append(h('div.ax'));
  for (let v = 1; v <= 5; v++) root.append(h('div.ax', v));
  return h('div', root, h('div', { style: { display: 'flex', justifyContent: 'space-between', fontSize: '11.5px', fontWeight: 700, color: 'var(--fg-3)', padding: '6px 0 0 34px' } }, h('span', '← Impact (↑)'), h('span', 'Vraisemblance →')));
}
