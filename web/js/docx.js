// Export Word (.docx) sans dépendance : conversion du HTML nettoyé en OOXML + archive ZIP.
import { api } from './api.js';
import { sanitizeDoc, buildToc } from './views/wordproc.js';

// ---------- ZIP (méthode « stored ») ----------
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b) => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
export function zip(files) {
  const enc = new TextEncoder(); const parts = [], central = []; let off = 0;
  const d = new Date(); const dt = ((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)), dd = (((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate());
  for (const f of files) {
    const name = enc.encode(f.name), data = typeof f.data === 'string' ? enc.encode(f.data) : f.data, crc = crc32(data);
    const lh = new DataView(new ArrayBuffer(30)); lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true); lh.setUint16(10, dt, true); lh.setUint16(12, dd, true); lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true); lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
    parts.push(new Uint8Array(lh.buffer), name, data);
    const ch = new DataView(new ArrayBuffer(46)); ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true); ch.setUint16(12, dt, true); ch.setUint16(14, dd, true); ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true); ch.setUint16(28, name.length, true); ch.setUint32(42, off, true);
    central.push(new Uint8Array(ch.buffer), name); off += 30 + name.length + data.length;
  }
  const csize = central.reduce((a, b) => a + b.length, 0);
  const end = new DataView(new ArrayBuffer(22)); end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, csize, true); end.setUint32(16, off, true);
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}

const x = (s) => String(s ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const EMU_CM = 360000, CONTENT_W = Math.round(16 * EMU_CM), TW = 9072; // largeur utile : 16 cm
const hex = (c) => { if (!c) return null; let m = /^#([0-9a-f]{3})$/i.exec(c); if (m) return m[1].split('').map((z) => z + z).join('').toUpperCase(); m = /^#([0-9a-f]{6})/i.exec(c); if (m) return m[1].toUpperCase(); m = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(c); return m ? [m[1], m[2], m[3]].map((n) => (+n).toString(16).padStart(2, '0')).join('').toUpperCase() : null; };

async function pngOf(imgEl) {
  const blob = await api.getProof(imgEl.getAttribute('data-file'), imgEl.getAttribute('data-sha'), 'image');
  const url = URL.createObjectURL(blob);
  try {
    const im = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0);
    const png = await new Promise((r) => c.toBlob(r, 'image/png'));
    return { data: new Uint8Array(await png.arrayBuffer()), w: im.naturalWidth, h: im.naturalHeight };
  } finally { URL.revokeObjectURL(url); }
}

export async function buildDocx({ logo, titre, ref, version, statut, proprietaire, approbateur, dateApprobation, prochaineRevue, classification, org, versions = [] }, html) {
  const root = new DOMParser().parseFromString('<body>' + sanitizeDoc(html) + '</body>', 'text/html').body;
  root.querySelectorAll('[data-toc]').forEach((t) => { t.innerHTML = buildToc(root); });
  const media = []; const rels = []; let relN = 10, numN = 2; const nums = [];
  // images
  const imgs = [...root.querySelectorAll('img[data-file]')]; const imgMap = new Map();
  for (const im of imgs) { try { const p = await pngOf(im); const k = media.length + 1; media.push({ name: `image${k}.png`, data: p.data }); const rid = 'rId' + relN++; rels.push(`<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image${k}.png"/>`); const pct = +(im.getAttribute('data-w') || 75) / 100; let w = Math.min(CONTENT_W * pct, p.w * 9525), hh = w * p.h / p.w; if (hh > 20 * EMU_CM) { hh = 20 * EMU_CM; w = hh * p.w / p.h; } imgMap.set(im, { rid, w: Math.round(w), h: Math.round(hh), id: k, name: im.getAttribute('data-name') || 'image' }); } catch { /* image indisponible : ignorée */ } }

  const LOGO = {};
  if (logo) { try { const bin = atob(logo.split(',')[1]); const data = Uint8Array.from(bin, (ch) => ch.charCodeAt(0)); const im = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = logo; }); const k = media.length + 1; media.push({ name: `image${k}.png`, data }); const rid = 'rId' + relN++; rels.push(`<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image${k}.png"/>`); let hh = 1.4 * EMU_CM, w = hh * im.naturalWidth / im.naturalHeight; if (w > 6 * EMU_CM) { w = 6 * EMU_CM; hh = w * im.naturalHeight / im.naturalWidth; } imgMap.set(LOGO, { rid, w: Math.round(w), h: Math.round(hh), id: k, name: 'logo' }); } catch { /* logo ignoré */ } }
  // ----- inline -----
  const runXml = (text, f) => {
    if (!text) return '';
    const pr = []; if (f.style) pr.push(`<w:rStyle w:val="${f.style}"/>`);
    if (f.font) pr.push(`<w:rFonts w:ascii="${f.font}" w:hAnsi="${f.font}" w:cs="${f.font}"/>`);
    if (f.b) pr.push('<w:b/>'); if (f.i) pr.push('<w:i/>'); if (f.s) pr.push('<w:strike/>');
    if (f.color) pr.push(`<w:color w:val="${f.color}"/>`); if (f.sz) pr.push(`<w:sz w:val="${f.sz}"/><w:szCs w:val="${f.sz}"/>`);
    if (f.hl) pr.push(`<w:shd w:val="clear" w:color="auto" w:fill="${f.hl}"/>`);
    if (f.u) pr.push('<w:u w:val="single"/>'); if (f.va) pr.push(`<w:vertAlign w:val="${f.va}"/>`);
    return `<w:r>${pr.length ? `<w:rPr>${pr.join('')}</w:rPr>` : ''}<w:t xml:space="preserve">${x(text)}</w:t></w:r>`;
  };
  const drawing = (im) => { const d = imgMap.get(im); if (!d) return ''; return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${d.w}" cy="${d.h}"/><wp:docPr id="${d.id}" name="${x(d.name)}" descr="${x(d.name)}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${d.id}" name="${x(d.name)}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${d.rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${d.w}" cy="${d.h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`; };
  const fmtOf = (el, f) => {
    const g = { ...f }, t = el.tagName;
    if (t === 'B' || t === 'STRONG') g.b = true; if (t === 'I' || t === 'EM') g.i = true; if (t === 'U') g.u = true; if (t === 'S' || t === 'STRIKE' || t === 'DEL') g.s = true;
    if (t === 'SUB') g.va = 'subscript'; if (t === 'SUP') g.va = 'superscript'; if (t === 'CODE') g.font = 'Consolas'; if (t === 'MARK') g.hl = 'FFF2A8';
    if (t === 'A') { g.u = true; g.color = '0A6FD6'; } if (t === 'SPAN' && el.hasAttribute('data-ref')) { g.b = true; g.color = '0A6FD6'; }
    const s = el.style; if (s) {
      const c = hex(s.color); if (c) g.color = c; const bg = hex(s.backgroundColor); if (bg) g.hl = bg;
      if (s.fontWeight === '700' || s.fontWeight === 'bold') g.b = true; if (s.fontStyle === 'italic') g.i = true;
      if (/underline/.test(s.textDecorationLine || s.textDecoration)) g.u = true; if (/line-through/.test(s.textDecorationLine || s.textDecoration)) g.s = true;
      const m = /^(\d+)pt$/.exec(s.fontSize || ''); if (m) g.sz = +m[1] * 2;
    }
    return g;
  };
  const inline = (node, f, pre) => {
    let out = '';
    for (const n of node.childNodes) {
      if (n.nodeType === 3) { let t = n.nodeValue; if (!pre) t = t.replace(/[ \t\r\n ]+/g, (m) => (m.includes(' ') && m.length === 1 ? ' ' : ' ')); if (t) out += runXml(t, f); continue; }
      if (n.nodeType !== 1) continue;
      const t = n.tagName;
      if (t === 'BR') out += '<w:r><w:br/></w:r>';
      else if (t === 'IMG') out += drawing(n);
      else if (t === 'A') { const rid = 'rId' + relN++; rels.push(`<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${x(n.getAttribute('href'))}" TargetMode="External"/>`); out += `<w:hyperlink r:id="${rid}" w:history="1">${inline(n, fmtOf(n, f), pre)}</w:hyperlink>`; }
      else if (BLOCKS.has(t)) continue;
      else out += inline(n, fmtOf(n, f), pre);
    }
    return out;
  };
  const BLOCKS = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'UL', 'OL', 'LI', 'TABLE', 'BLOCKQUOTE', 'PRE', 'HR']);
  const jcOf = (el) => { const a = el.style && el.style.textAlign; return a === 'center' ? 'center' : a === 'right' ? 'right' : a === 'justify' ? 'both' : null; };
  const par = (runs, o = {}) => {
    const pp = [];
    if (o.style) pp.push(`<w:pStyle w:val="${o.style}"/>`); if (o.keepNext) pp.push('<w:keepNext/>');
    if (o.num) pp.push(`<w:numPr><w:ilvl w:val="${o.num.lvl}"/><w:numId w:val="${o.num.id}"/></w:numPr>`);
    if (o.bdr) pp.push(o.bdr); if (o.shd) pp.push(`<w:shd w:val="clear" w:color="auto" w:fill="${o.shd}"/>`);
    if (o.spacing) pp.push(o.spacing); if (o.ind) pp.push(o.ind); if (o.jc) pp.push(`<w:jc w:val="${o.jc}"/>`);
    return `<w:p>${pp.length ? `<w:pPr>${pp.join('')}</w:pPr>` : ''}${runs}</w:p>`;
  };
  const hasBlockKid = (el) => [...el.children].some((c) => BLOCKS.has(c.tagName));

  // ----- blocs -----
  function flow(el, ctx) {
    let out = ''; let buf = '';
    const flush = () => { if (buf.replace(/<w:rPr>.*?<\/w:rPr>/g, '').includes('<w:t') || buf.includes('<w:drawing') || buf.includes('<w:br/>')) out += par(buf, ctx.p || {}); buf = ''; };
    for (const n of el.childNodes) {
      if (n.nodeType === 3) { const t = n.nodeValue.replace(/[ \t\r\n]+/g, ' '); if (t.trim() || buf) buf += runXml(buf ? t : t.replace(/^ /, ''), ctx.f || {}); continue; }
      if (n.nodeType !== 1) continue;
      const t = n.tagName;
      if (!BLOCKS.has(t)) { if (t === 'IMG') buf += drawing(n); else if (t === 'BR') buf += '<w:r><w:br/></w:r>'; else buf += inline({ childNodes: [n] }, ctx.f || {}); continue; }
      flush();
      out += block(n, ctx);
    }
    flush();
    return out;
  }
  function block(n, ctx) {
    const t = n.tagName, f = ctx.f || {};
    const base = { ...(ctx.p || {}) }; const jc = jcOf(n); if (jc) base.jc = jc;
    if (n.hasAttribute('data-toc')) return [...n.children].map((d, i) => par(runXml(d.textContent, i === 0 ? { b: true } : {}), i === 0 ? { keepNext: true } : { ind: `<w:ind w:left="${(+d.getAttribute('data-lvl') || 0) * 360}"/>`, spacing: '<w:spacing w:before="0" w:after="40"/>' })).join('') + par('');
    if (/^H[1-4]$/.test(t)) return par(inline(n, fmtOf(n, f)), { ...base, style: 'Heading' + t[1], keepNext: true });
    if (t === 'P' || t === 'DIV') { if (hasBlockKid(n)) return flow(n, { ...ctx, p: base }); const r = inline(n, fmtOf(n, f)); return r ? par(r, base) : par(''); }
    if (t === 'BLOCKQUOTE') return flow(n, { f: { ...f, i: true, color: '44526F' }, p: { ...base, ind: '<w:ind w:left="567"/>', bdr: '<w:pBdr><w:left w:val="single" w:sz="18" w:space="8" w:color="0A84FF"/></w:pBdr>', shd: 'F1F6FD' } });
    if (t === 'PRE') return (n.textContent || '').replace(/\n$/, '').split('\n').map((l) => par(runXml(l || ' ', { ...f, font: 'Consolas', sz: 19 }), { ...base, shd: 'F2F4F8', spacing: '<w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/>' })).join('') + par('');
    if (t === 'HR') return n.hasAttribute('data-pb') ? '<w:p><w:r><w:br w:type="page"/></w:r></w:p>' : par('', { bdr: '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="BFC8D8"/></w:pBdr>' });
    if (t === 'UL' || t === 'OL') return list(n, ctx, 0, null);
    if (t === 'TABLE') return table(n, ctx);
    if (t === 'LI') return flow(n, ctx);
    return flow(n, ctx);
  }
  function list(n, ctx, lvl, numId) {
    const ordered = n.tagName === 'OL';
    let id = ordered ? ++numN : 1; if (ordered) nums.push(id);
    let out = '';
    for (const li of [...n.children].filter((c) => c.tagName === 'LI')) {
      let buf = ''; const nested = [];
      for (const c of li.childNodes) {
        if (c.nodeType === 1 && (c.tagName === 'UL' || c.tagName === 'OL')) { nested.push(c); continue; }
        if (c.nodeType === 1 && BLOCKS.has(c.tagName) && c.tagName !== 'LI') { buf += inline(c, fmtOf(c, ctx.f || {})); continue; }
        if (c.nodeType === 3) buf += runXml(c.nodeValue.replace(/[ \t\r\n]+/g, ' ').replace(/^ /, ''), ctx.f || {}); else if (c.nodeType === 1) buf += inline({ childNodes: [c] }, ctx.f || {});
      }
      out += par(buf, { ...(ctx.p || {}), style: 'ListParagraph', num: { id, lvl: Math.min(lvl, 5) }, jc: jcOf(li) || (ctx.p || {}).jc });
      nested.forEach((c) => { out += list(c, ctx, lvl + 1); });
    }
    return out;
  }
  function table(n, ctx) {
    const rows = [...n.querySelectorAll('tr')].filter((r) => r.closest('table') === n);
    const cols = Math.max(1, ...rows.map((r) => [...r.children].reduce((a, c) => a + (parseInt(c.getAttribute('colspan') || '1', 10) || 1), 0)));
    const gw = Math.floor(TW / cols);
    let o = `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="${TW}" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="40" w:type="dxa"/><w:left w:w="100" w:type="dxa"/><w:bottom w:w="40" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${Array.from({ length: cols }, () => `<w:gridCol w:w="${gw}"/>`).join('')}</w:tblGrid>`;
    rows.forEach((r, ri) => {
      o += `<w:tr>${ri === 0 && r.children[0] && r.children[0].tagName === 'TH' ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}`;
      for (const c of r.children) {
        if (!/^(TD|TH)$/.test(c.tagName)) continue;
        const cs = Math.min(cols, parseInt(c.getAttribute('colspan') || '1', 10) || 1); const th = c.tagName === 'TH'; const bg = hex(c.style.backgroundColor) || (th ? 'E3ECF8' : null);
        const inner = hasBlockKid(c) ? flow(c, { f: th ? { b: true } : {}, p: { spacing: '<w:spacing w:before="0" w:after="40"/>' } }) : par(inline(c, th ? { b: true } : {}), { jc: jcOf(c), spacing: '<w:spacing w:before="0" w:after="40"/>' });
        o += `<w:tc><w:tcPr><w:tcW w:w="${gw * cs}" w:type="dxa"/>${cs > 1 ? `<w:gridSpan w:val="${cs}"/>` : ''}${bg ? `<w:shd w:val="clear" w:color="auto" w:fill="${bg}"/>` : ''}</w:tcPr>${inner || par('')}</w:tc>`;
      }
      o += '</w:tr>';
    });
    return o + '</w:tbl>' + par('', { spacing: '<w:spacing w:before="0" w:after="60"/>' });
  }

  // ----- document -----
  const meta = [['Référence', ref], ['Version', version], ['Statut', statut], ['Propriétaire', proprietaire], ['Approbateur', approbateur], ['Date d’approbation', dateApprobation], ['Prochaine revue', prochaineRevue], ['Classification', classification]].filter(([, v]) => v);
  const kvTable = (pairs, w1 = 2400) => `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="${TW}" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="40" w:type="dxa"/><w:left w:w="100" w:type="dxa"/><w:bottom w:w="40" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid><w:gridCol w:w="${w1}"/><w:gridCol w:w="${TW - w1}"/></w:tblGrid>${pairs.map(([k, v]) => `<w:tr><w:tc><w:tcPr><w:tcW w:w="${w1}" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="E3ECF8"/></w:tcPr>${par(runXml(k, { b: true, sz: 20 }), { spacing: '<w:spacing w:before="0" w:after="0"/>' })}</w:tc><w:tc><w:tcPr><w:tcW w:w="${TW - w1}" w:type="dxa"/></w:tcPr>${par(runXml(String(v), { sz: 20 }), { spacing: '<w:spacing w:before="0" w:after="0"/>' })}</w:tc></w:tr>`).join('')}</w:tbl>`;
  let body = (imgMap.has(LOGO) ? par(drawing(LOGO), { spacing: '<w:spacing w:before="0" w:after="160"/>' }) : '') + par(runXml(titre || 'Document', {}), { style: 'Title' }) + par(runXml([org, 'Document du registre documentaire'].filter(Boolean).join(' — '), { color: '6B7893', sz: 20 }), { spacing: '<w:spacing w:before="0" w:after="200"/>' }) + kvTable(meta) + par('', { spacing: '<w:spacing w:before="0" w:after="120"/>' });
  body += flow(root, { f: {}, p: {} });
  if (versions.length) {
    body += par(runXml('Historique des versions', {}), { style: 'Heading1', keepNext: true });
    const vs = versions.slice().reverse();
    body += `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="${TW}" w:type="dxa"/><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid><w:gridCol w:w="1200"/><w:gridCol w:w="1900"/><w:gridCol w:w="5972"/></w:tblGrid>${[['Version', 'Date', 'Modification'], ...vs.map((v) => [v.version, v.date, v.note || ''])].map((r, i) => `<w:tr>${r.map((c, j) => `<w:tc><w:tcPr><w:tcW w:w="${[1200, 1900, 5972][j]}" w:type="dxa"/>${i === 0 ? '<w:shd w:val="clear" w:color="auto" w:fill="E3ECF8"/>' : ''}</w:tcPr>${par(runXml(String(c), { b: i === 0, sz: 20 }), { spacing: '<w:spacing w:before="0" w:after="0"/>' })}</w:tc>`).join('')}</w:tr>`).join('')}</w:tbl>`;
  }
  const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
  const sect = '<w:sectPr><w:headerReference w:type="default" r:id="rId4"/><w:footerReference w:type="default" r:id="rId5"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1417" w:right="1417" w:bottom="1417" w:left="1417" w:header="709" w:footer="709" w:gutter="0"/></w:sectPr>';
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NS}><w:body>${body}${sect}</w:body></w:document>`;
  const hdr = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr ${NS}><w:p><w:pPr><w:pStyle w:val="Header"/><w:jc w:val="right"/></w:pPr>${runXml([ref, titre].filter(Boolean).join(' — '), { color: '6B7893', sz: 16 })}</w:p></w:hdr>`;
  const ftr = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr ${NS}><w:p><w:pPr><w:pStyle w:val="Footer"/><w:tabs><w:tab w:val="right" w:pos="${TW}"/></w:tabs></w:pPr>${runXml((classification ? classification.toUpperCase() + ' — ' : '') + (org || '') + (version ? ' — v' + version : ''), { color: '6B7893', sz: 16 })}<w:r><w:tab/></w:r>${runXml('Page ', { color: '6B7893', sz: 16 })}<w:fldSimple w:instr=" PAGE "><w:r><w:rPr><w:color w:val="6B7893"/><w:sz w:val="16"/></w:rPr><w:t>1</w:t></w:r></w:fldSimple>${runXml(' / ', { color: '6B7893', sz: 16 })}<w:fldSimple w:instr=" NUMPAGES "><w:r><w:rPr><w:color w:val="6B7893"/><w:sz w:val="16"/></w:rPr><w:t>1</w:t></w:r></w:fldSimple></w:p></w:ftr>`;
  const lvlB = ['•', '○', '▪', '•', '○', '▪'], lvlN = ['decimal', 'lowerLetter', 'lowerRoman', 'decimal', 'lowerLetter', 'lowerRoman'];
  const lv = (i, fmt, txt) => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${txt}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 + i * 360}" w:hanging="360"/></w:pPr>${fmt === 'bullet' ? '<w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/></w:rPr>' : ''}</w:lvl>`;
  const numbering = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:numbering ${NS}><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>${lvlB.map((c, i) => lv(i, 'bullet', c)).join('')}</w:abstractNum><w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>${lvlN.map((f, i) => lv(i, f, `%${i + 1}.`)).join('')}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>${nums.map((id) => `<w:num w:numId="${id}"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>`).join('')}</w:numbering>`;
  const hs = (n, sz, col, before) => `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="${before}" w:after="100"/><w:outlineLvl w:val="${n - 1}"/></w:pPr><w:rPr><w:b/><w:color w:val="${col}"/><w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr></w:style>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="fr-FR"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
<w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/><w:uiPriority w:val="1"/><w:semiHidden/></w:style>
<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:uiPriority w:val="99"/><w:semiHidden/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:before="0" w:after="60"/></w:pPr><w:rPr><w:b/><w:color w:val="0F2748"/><w:sz w:val="48"/><w:szCs w:val="48"/></w:rPr></w:style>
${hs(1, 32, '0F2748', 320)}${hs(2, 27, '0A6FD6', 240)}${hs(3, 24, '0F2748', 200)}${hs(4, 22, '44526F', 160)}
<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="60"/><w:contextualSpacing/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="Header"><w:name w:val="header"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="0"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="Footer"><w:name w:val="footer"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="0"/></w:pPr></w:style>
<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:basedOn w:val="TableNormal"/><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="BFC8D8"/><w:left w:val="single" w:sz="4" w:space="0" w:color="BFC8D8"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="BFC8D8"/><w:right w:val="single" w:sz="4" w:space="0" w:color="BFC8D8"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="BFC8D8"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="BFC8D8"/></w:tblBorders></w:tblPr></w:style></w:styles>`;
  const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/><Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/><Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>${rels.join('')}</Relationships>`;
  const ct = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/><Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`;
  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const core = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${x(titre)}</dc:title><dc:creator>${x(proprietaire || 'ELISA')}</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`;
  const app = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>ELISA</Application></Properties>`;
  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`;
  return zip([{ name: '[Content_Types].xml', data: ct }, { name: '_rels/.rels', data: rootRels }, { name: 'word/document.xml', data: documentXml }, { name: 'word/_rels/document.xml.rels', data: docRels }, { name: 'word/styles.xml', data: styles }, { name: 'word/numbering.xml', data: numbering }, { name: 'word/header1.xml', data: hdr }, { name: 'word/footer1.xml', data: ftr }, { name: 'docProps/core.xml', data: core }, { name: 'docProps/app.xml', data: app }, ...media.map((m) => ({ name: 'word/media/' + m.name, data: m.data }))]);
}
