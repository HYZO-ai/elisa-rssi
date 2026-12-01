// Classement des notes, calculé sur le poste (aucune donnée envoyée).
// Comprend l'écriture rapide : abréviations (pb, rdv, asap, tbc, maj, qd…), flèches (->, =>), @personne,
// « il faut », « penser à », points d'exclamation, cases à cocher, dates écrites de plusieurs façons.

const STOP = new Set('a au aux avec ce ces cette dans de des du elle en et est etre il ils je la le les leur mais me meme mes moi mon ne nos notre nous on ou par pas pour qu que qui sa se ses son sont sur ta te tes toi ton tu un une vos votre vous y c d j l m n s t ete fait faire avoir plus moins tres tout tous toute toutes comme aussi donc alors car si non oui bien encore deja va vont doit faut cela ca'.split(' '));

// Langage simplifié : abréviations courantes ramenées à leur forme longue avant analyse
const ABBR = [
  [/\bpbs?\b/g, 'probleme'], [/\brdv\b/g, 'rendez-vous'], [/\basap\b/g, 'urgent'], [/\burg\b/g, 'urgent'], [/\bprio\b/g, 'priorite'],
  [/\btbc\b/g, 'a confirmer'], [/\btbd\b/g, 'a definir'], [/\bqd\b/g, 'quand'], [/\bpr\b/g, 'pour'], [/\bds\b/g, 'dans'], [/\bbcp\b/g, 'beaucoup'],
  [/\bmtn\b/g, 'maintenant'], [/\btjrs?\b/g, 'toujours'], [/\bcr\b/g, 'compte rendu'], [/\bnok\b/g, 'non conforme'], [/\bko\b/g, 'echec'],
  [/\bhs\b/g, 'hors service'], [/\bdl\b/g, 'deadline'], [/\beod\b/g, 'fin de journee'], [/\beow\b/g, 'fin de semaine'], [/\bmaj\b/g, 'mise a jour'],
  [/\bm\.a\.j\b/g, 'mise a jour'], [/\bverif\b/g, 'verifier'], [/\bchecker\b/g, 'verifier'], [/\bcheck\b/g, 'verifier'], [/\bfyi\b/g, 'info'],
  [/\bnb\b/g, 'nota'], [/\bcf\b/g, 'voir'], [/\bdev\b/g, 'developpement'], [/\bprod\b/g, 'production'], [/\bpj\b/g, 'piece jointe'],
  [/\bvisio\b/g, 'visioconference'], [/\bcopil\b/g, 'comite pilotage'], [/\bcodir\b/g, 'comite direction'], [/\bcomex\b/g, 'comite direction'],
  [/\bk€/g, ' 000 euros'], [/€/g, ' euros'], [/\beur\b/g, 'euros'], [/\bw\/?e\b/g, 'week-end'], [/\bsem\b/g, 'semaine'], [/\bdispo\b/g, 'disponible'],
];
export function normalize(s) {
  let t = ' ' + String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’']/g, ' ') + ' ';
  for (const [re, v] of ABBR) t = t.replace(re, v);
  return t.replace(/\s+/g, ' ');
}

const MONTHS = 'janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre|janv|fevr?|avr|juil|sept|oct|nov|dec';
const DATE_RE = new RegExp(`((?<![\\d.])\\d{1,2}[/-]\\d{1,2}([/-]\\d{2,4})?(?![\\d.]\\d)|(?<![\\d.])\\d{1,2}\\.\\d{1,2}\\.\\d{4}(?![\\d.])|\\b\\d{1,2}(er)?\\s+(${MONTHS})\\b(\\s+\\d{4})?|\\b(fin|debut|mi-?|en|courant)\\s+(${MONTHS}|semaine|mois|annee|trimestre)\\b|\\b(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\\b|\\bavant le\\b|\\bau plus tard\\b|\\bd ici\\b|\\bsemaine prochaine\\b|\\bmois prochain\\b|\\bdemain\\b|\\bapres-demain\\b|\\bce soir\\b|\\bfin de (journee|semaine)\\b|\\bdeadline\\b|\\becheance\\b|\\bs\\d{1,2}\\b|\\bq[1-4]\\b|\\bt[1-4]\\b|\\b20\\d\\d\\b)`, 'i');

const MONTH_ONLY = '(janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre)';
const DATE_PRECISE = new RegExp(`((?<![\\d.])\\d{1,2}[/-]\\d{1,2}([/-]\\d{2,4})?(?![\\d.]\\d)|(?<![\\d.])\\d{1,2}\\.\\d{1,2}\\.\\d{4}(?![\\d.])|\\b\\d{1,2}(er)?\\s+(${MONTHS})\\b(\\s+\\d{4})?|\\b(fin|debut|mi-?|en|courant)\\s+(${MONTHS}|semaine|mois|annee|trimestre)\\b|\\b(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\\b|\\b${MONTH_ONLY}\\b|\\bs\\d{1,2}\\b|\\b[qt][1-4]\\b)`, 'i');
const R = {
  done: /^\s*([-*•]\s*)?\[x\]|(^|\s)(fait|termine|terminee|done|realise|realisee|clos|cloture|regle|resolu|resolue|livre|envoye)(\s*[.!✓✔]|\s*$)|[✓✔✅]/,
  action: /(^\s*([-*•]\s*)?\[ \])|(\b(todo|a faire|action|il faut|faut|faudrait|penser a|pense a|ne pas oublier|oublie pas|rappel|a prevoir|a planifier|a lancer|a envoyer|a relancer|a mettre en place|on doit|je dois|doit|devra|devons)\b)|(^\s*([-*•]|\d+[.)])?\s*(mettre|faire|verifier|envoyer|appeler|relancer|planifier|prevoir|demander|valider|corriger|installer|configurer|deployer|contacter|preparer|rediger|organiser|desactiver|activer|supprimer|ajouter|lancer|programmer|former|sensibiliser|revoir|documenter|tester|patcher|chiffrer|sauvegarder|restaurer|auditer|analyser|acheter|commander|mettre a jour|migrer|bloquer|renouveler|inventorier|recenser|cartographier|isoler|reinitialiser|changer|remplacer|signer|transmettre|presenter|proposer a|faire valider|caler|fixer|booker|reserver)\b)|(->|=>|→|➜)|(^|\s)@\w/,
  decision: /\b(decide|decidee|decision|valide|validee|validation ok|acte|actee|accord|d accord|approuve|approuvee|arbitre|arbitrage|retenu|retenue|go pour|feu vert|ok pour|on part sur|on garde|on choisit|choix|on prend|refuse|refusee|rejete|rejetee|abandonne|abandonnee|on ne fait pas|no go|pas de go|on arrete|on maintient|on reporte|reporte|reportee)\b|(^|\s)go\b/,
  question: /\?\s*$|\b(a voir|a confirmer|a definir|a clarifier|a valider \?|question|est-ce que|pourquoi|comment faire|qui s occupe|qui fait|on sait|pas clair|inconnu|incertain|en attente de reponse|attente retour)\b/,
  meeting: /\b(rendez-vous|reunion|call|appel prevu|visioconference|teams|zoom|comite|comite pilotage|comite direction|point hebdo|point mensuel|point|atelier|workshop|entretien|demo|kick-?off|seminaire|formation le|audit le)\b/,
  attention: /\b(risque|risques|critique|bloque|bloquant|blocage|probleme|incident|vulnerabilite|vulnerabilites|faille|cve|compromis|compromission|fuite|panne|hors service|echec|retard|en retard|non conforme|souci|bug|attaque|phishing|hameconnage|ransomware|rancongiciel|malware|expire|expiree|obsolete|fin de support|alerte|attention|danger|grave|perte|vol|intrusion|ddos|non patche|pas a jour|sans mfa|sans sauvegarde|mot de passe en clair)\b/,
  budget: /\d[\d\s.,]*\s*(euros|k\b)|\b(budget|devis|cout|couts|prix|tarif|facture|facturation|licence|licences|abonnement|contrat|enveloppe|investissement|opex|capex|roi)\b/,
  idea: /\b(idee|piste|pistes|proposer|proposition|suggestion|suggerer|envisager|on pourrait|pourrait|pourquoi pas|a creuser|eventuellement|bonne idee|benchmark|alternative|amelioration)\b/,
  urgent: /\b(urgent|urgence|priorite 1|p1|critique|immediat|immediatement|bloquant|des que possible|au plus vite)\b|!{2,}/,
  important: /\b(important|priorite|p2|prioritaire|majeur|majeure)\b|!/,
};

const clean = (l) => l.replace(/^\s*(->|=>|→|➜)\s*/, '').replace(/^\s*([-*•]|\d+[.)])\s*/, '').replace(/^\[[ xX]\]\s*/, '').replace(/^(->|=>|→|➜)\s*/, '').trim();
function units(text) {
  const out = [];
  String(text || '').split(/\r?\n/).forEach((line) => {
    if (!line.trim()) return;
    if (/^\s*([-*•]|\d+[.)]|\[[ xX]\])\s+/.test(line) || line.length < 160) out.push(line);
    else line.split(/(?<=[.!?;])\s+(?=[A-ZÀ-Ý0-9@])/).forEach((s) => s.trim() && out.push(s));
  });
  return out;
}
const words = (s) => normalize(s).match(/[a-z0-9]{3,}/g) || [];

// Détails d'une ligne : responsable (@nom, « Nom : »), date repérée, priorité
function details(raw, norm) {
  const who = (raw.match(/@([\p{L}][\p{L}.-]{1,30})/u) || raw.match(/^\s*(?:[-*•]\s*)?(?:\[[ xX]\]\s*)?([A-ZÉ][\p{L}-]{1,20}(?:\s[A-ZÉ][\p{L}-]{1,20})?)\s*:\s/u) || raw.match(/\b(?:pour|par|avec|voir avec|demander à|relancer)\s+([A-ZÉ][\p{L}-]{2,20})\b/u) || [])[1] || '';
  const nr = normalize(raw);
  const dm = nr.match(DATE_PRECISE) || nr.match(DATE_RE);
  const date = dm ? dm[0].trim() : '';
  const prio = R.urgent.test(norm) ? 'Urgent' : R.important.test(norm) ? 'Important' : '';
  const wn = normalize(who);
  const label = !who || ['decision', 'action', 'attention', 'idea', 'budget', 'question', 'meeting', 'done'].some((k) => R[k].test(wn)) || /^\s*(note|info|nota|objet|sujet|contexte|rappel|todo|point|resume|bilan|conclusion|remarque)\s*$/.test(wn);
  return { who: label ? '' : who, date, prio };
}

// Classement : chaque ligne reçoit une catégorie principale et des étiquettes secondaires.
// notes = [{ titre, texte }] ; renvoie les sections et les points clés.
export function localSummary(notes) {
  const S = { actions: [], decisions: [], questions: [], ideas: [], done: [], deadlines: [], meetings: [], attention: [], budget: [], key: [] };
  const freq = new Map();
  notes.forEach((n) => units(n.texte).forEach((u) => words(u).forEach((w) => !STOP.has(w) && freq.set(w, (freq.get(w) || 0) + 1))));
  const seen = new Set(); const cand = [];
  notes.forEach((n, ni) => {
    const U = units(n.texte);
    U.forEach((u, ui) => {
      const c = clean(u); const k = c.toLowerCase(); if (!c || seen.has(k)) return; seen.add(k);
      if (ui === 0 && U.length > 1 && c.length < 80 && !/[.!?:]$/.test(c) && !/^\s*([-*•]|\[)/.test(u)) return; // première ligne = titre
      const t = normalize(u); const d = details(u, t);
      const item = { text: c, ...d };
      let boost = 1;
      if (R.done.test(t) || /^\s*([-*•]\s*)?\[x\]/i.test(u)) { S.done.push(item); return; }
      const tBody = t.replace(/^\s*@?[a-z-]+( [a-z-]+)?\s*:\s*/, ' '); // « Paul : mettre à jour… »
      const lab = (t.match(/^\s*([a-z]+)\b/) || [])[1] || '';
      if (/^(decide|decidee|decision|valide|validee|acte|actee|refuse|refusee|go|arbitrage|accord)$/.test(lab)) { S.decisions.push(item); boost = 1.6; }
      else if (/^(question|questions)$/.test(lab)) { S.questions.push(item); boost = 1.2; }
      else if (/^(idee|idees|piste|pistes|suggestion)$/.test(lab)) { S.ideas.push(item); boost = 0.9; }
      else if (R.action.test(t) || R.action.test(tBody) || R.action.test(u)) { S.actions.push(item); boost = 1.15; }
      else if (R.decision.test(t)) { S.decisions.push(item); boost = 1.6; }
      else if (R.question.test(t)) { S.questions.push(item); boost = 1.2; }
      else if (R.idea.test(t)) { S.ideas.push(item); boost = 0.9; }
      const isIdea = S.ideas.length && S.ideas[S.ideas.length - 1] === item;
      if (DATE_RE.test(t) || DATE_PRECISE.test(t)) { S.deadlines.push(item); boost += 0.2; }
      if (R.meeting.test(t)) S.meetings.push(item);
      if (R.attention.test(t) && !isIdea) { S.attention.push(item); boost += 0.4; }
      if (R.budget.test(t)) S.budget.push(item);
      if (d.prio === 'Urgent') boost += 0.5;
      const ws = words(c).filter((w) => !STOP.has(w));
      cand.push({ item, ni, ui, score: boost * ws.reduce((a, w) => a + Math.log(1 + (freq.get(w) || 0)), 0) / Math.sqrt(Math.max(4, ws.length)) });
    });
  });
  const rank = { Urgent: 0, Important: 1, '': 2 };
  S.actions.sort((a, b) => rank[a.prio] - rank[b.prio]);
  S.attention.sort((a, b) => rank[a.prio] - rank[b.prio]);
  S.key = cand.sort((a, b) => b.score - a.score).slice(0, 5).sort((a, b) => a.ni - b.ni || a.ui - b.ui).map((x) => x.item);
  return { ...S, stats: { notes: notes.length, lines: seen.size } };
}
