import { h, debounce } from '../util.js';
import { CAT, S, commit } from '../store.js';
import { toast, btn, section } from '../ui.js';

let tab = null;
export default {
  id: 'profile', title: 'Profil', icon: 'list',
  render() {
    const cats = Object.keys(CAT.PROFILE); tab = tab || cats[0];
    const data = (S.db.profile[S.clientId] ||= {});
    const total = cats.reduce((n, c) => n + CAT.PROFILE[c].length, 0);
    const answered = () => Object.values(data).filter((v) => v && v.trim()).length;
    const prog = h('i'); const lbl = h('span.hint');
    const upd = () => { prog.style.width = (100 * answered() / total) + '%'; lbl.textContent = `${answered()} / ${total} réponses`; };
    const body = h('div.stack');
    const chips = h('div.chips');
    const saveSoon = debounce(() => { commit(true); }, 400);
    const draw = () => {
      chips.replaceChildren(...cats.map((c) => { const n = CAT.PROFILE[c].filter((q) => (data[q] || '').trim()).length; return h('button.chip', { class: c === tab ? 'on' : '', onclick: () => { tab = c; draw(); } }, `${c} · ${n}/${CAT.PROFILE[c].length}`); }));
      body.replaceChildren(...CAT.PROFILE[tab].map((q, i) => h('div.q', h('div.qn', h('em', String(i + 1).padStart(2, '0')), q),
        h('input.input', { value: data[q] || '', placeholder: 'Réponse libre : nombre, technologie, description ou oui/non', oninput: (e) => { data[q] = e.target.value; upd(); saveSoon(); }, onblur: () => commit(true) }))));
      upd();
    };
    draw();
    return h('div.stack',
      h('div.card.glass', section('Découverte client — questionnaire approfondi', `${total} questions par rubriques · réponses libres et facultatives · enregistrement automatique`), h('div.row', h('div.progress.grow', prog), lbl), h('div', { style: { height: '14px' } }), chips),
      h('div.card.glass', body));
  },
};
