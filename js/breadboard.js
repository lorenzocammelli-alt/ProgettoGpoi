// breadboard.js — Disegno SVG della breadboard e collegamento manuale (dentro #breadboard-area).
// L'utente clicca un pin, poi il pin con cui collegarlo. I pin compatibili si evidenziano.
// Clic su un filo (o sulla × nell'elenco) per rimuoverlo. Tastiera: Tab, Invio/Spazio, Esc.
//
// Come è fatto il disegno:
//   - a sinistra il microcontrollore, con i pin in colonna (non sta sulla breadboard: l'Uno non ci entra);
//   - a destra la breadboard: righe a-e e f-j (ogni colonna di 5 fori è collegata), canale centrale,
//     linee di alimentazione (+ e −) sopra e sotto;
//   - la linea + in alto porta la tensione logica della scheda, quella in basso l'altra (3.3 V o 5 V);
//   - ogni componente ha una gamba per colonna: in alto se si alimenta con la tensione logica della scheda,
//     in basso se gli serve l'altra; i fili arrivano nel foro libero della stessa colonna;
//   - VCC e GND dei componenti vanno alle linee di alimentazione con un ponticello corto;
//     la scheda alimenta le linee con un filo solo per linea.

import { getSelectedComponents, perCambio } from './state.js';
import { pinsDi } from './pins.js';
import { valuta } from './rules.js';
import { getCollegamenti, aggiungiFilo, rimuoviFilo, potaFili, perCambioFili } from './wires.js';

const NS = 'http://www.w3.org/2000/svg';

// Misure (unità SVG). P = distanza tra due fori.
const P = 20;
const MCU = { x: 30, y: 30, w: 150, testa: 40, riga: 20 };
const BB_X = 240, BB_Y = 30, BB_H = 362;
const COL0 = BB_X + 66;                       // x del primo foro
const colX = (c) => COL0 + c * P;
// y di ogni riga della breadboard
const Y = { piuSu: BB_Y + 22, menoSu: BB_Y + 42, numeri: BB_Y + 63, menoGiu: BB_Y + 320, piuGiu: BB_Y + 340 };
'abcde'.split('').forEach((r, i) => { Y[r] = BB_Y + 82 + i * P; });
'fghij'.split('').forEach((r, i) => { Y[r] = BB_Y + 202 + i * P; });

// Colori dei fili (in base al pin del componente)
const COLORI = { gnd: '#1b1f1d', vcc: '#d6322b', sda: '#2563b0', scl: '#d4a100', passivo: '#7a8480' };
const VERDE = '#0a7d4f';
const colore = (tipo) => COLORI[tipo] ?? VERDE;

// Crea un elemento SVG
function s(tag, attrs = {}, testo) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (testo !== undefined) e.textContent = testo;
  return e;
}

// Nome corto per il disegno: "BME280 (modulo)" -> "BME280"
const nomeCorto = (c) => c.nome.split(' (')[0];

export function avviaBreadboard({ dati }) {
  const area = document.getElementById('breadboard-area');
  const segnaposto = area.querySelector('.placeholder');
  const stato = document.getElementById('status');
  const elenco = document.getElementById('wire-list');
  const elencoVuoto = document.getElementById('wires-empty');

  const hint = document.createElement('p');
  hint.className = 'bb-hint';
  hint.setAttribute('role', 'status');
  const svg = s('svg', { class: 'bb-svg', role: 'group', 'aria-label': 'Breadboard con i collegamenti' });
  const sotto = document.createElement('div'); // legenda e componenti aggiuntivi
  sotto.className = 'bb-sotto';
  area.append(hint, svg, sotto);

  let tuttiPin = [];          // tutti i pin disegnati
  let selezionato = null;     // pin attualmente selezionato
  const nomi = new Map();     // id componente -> nome

  const messaggio = (testo, livello = 'info') => {
    hint.textContent = testo;
    hint.dataset.livello = livello;
    stato.textContent = testo;
  };

  function messaggioBase(scelti) {
    if (!scelti.some((c) => c.categoria === 'microcontrollore')) return 'Aggiungi un microcontrollore per iniziare.';
    if (scelti.length < 2) return 'Aggiungi almeno un componente da collegare.';
    return 'Clicca un pin, poi il pin con cui collegarlo (oppure usa "Collega automaticamente"). Clicca un filo per rimuoverlo.';
  }

  // ---------- Layout ----------
  // Tensione delle due linee +: in alto quella logica della scheda, in basso l'altra
  function tensioniLinee(mcu) {
    const su = mcu?.logica_v ?? 3.3;
    return { su, giu: su === 5 ? 3.3 : 5 };
  }

  // In basso vanno i componenti che non si possono alimentare con la tensione logica della scheda
  function metaDi(c, pins, linee) {
    if (!pins.some((p) => p.tipo === 'vcc')) return 'su';
    const { alim_min_v: min, alim_max_v: max } = c;
    const fuori = (min != null && linee.su < min) || (max > 0 && linee.su > max);
    return fuori ? 'giu' : 'su';
  }

  function calcolaLayout(scelti) {
    const mcu = scelti.find((c) => c.categoria === 'microcontrollore');
    const linee = tensioniLinee(mcu);
    const modelli = [];

    if (mcu) {
      const pins = pinsDi(mcu, dati);
      const m = { c: mcu, pins, mcu: true, x: MCU.x, y: MCU.y, w: MCU.w, h: MCU.testa + pins.length * MCU.riga + 12 };
      pins.forEach((p, i) => Object.assign(p, { x: m.x + m.w, y: m.y + MCU.testa + MCU.riga * i + MCU.riga / 2 }));
      modelli.push(m);
    }

    // Componenti: una gamba per colonna, da sinistra a destra, una colonna vuota tra uno e l'altro
    const prossima = { su: 2, giu: 2 };
    scelti.filter((c) => c !== mcu).forEach((c) => {
      const pins = pinsDi(c, dati);
      const meta = metaDi(c, pins, linee);
      const larghezzaNome = nomeCorto(c).length * 6.6 + 12;
      const colonne = Math.max(pins.length, Math.ceil(larghezzaNome / P));
      const inizio = prossima[meta];
      const prima = inizio + Math.floor((colonne - pins.length) / 2);
      pins.forEach((p, i) => {
        const x = colX(prima + i);
        // gamba nella riga b (in alto) o i (in basso); i fili arrivano nella riga a o j
        Object.assign(p, meta === 'su' ? { x, y: Y.b, arrivo: Y.a } : { x, y: Y.i, arrivo: Y.j });
      });
      modelli.push({ c, pins, mcu: false, meta, x: colX(inizio) - P / 2 + 2, w: colonne * P - 4 });
      prossima[meta] += colonne + 1;
    });

    const colonne = Math.max(30, prossima.su, prossima.giu) + 1;
    const larghezza = COL0 + (colonne - 1) * P + 30;
    const altezzaMcu = mcu ? MCU.y + modelli[0].h : 0;
    return { mcu, linee, modelli, colonne, larghezza, altezza: Math.max(BB_Y + BB_H, altezzaMcu) + 30 };
  }

  // ---------- Selezione dei pin ----------
  function pulisciEvidenziazioni() {
    tuttiPin.forEach((p) => p.el.setAttribute('class', 'bb-pin'));
  }

  function deseleziona() {
    selezionato = null;
    pulisciEvidenziazioni();
  }

  function seleziona(p) {
    deseleziona();
    selezionato = p;
    p.el.classList.add('selezionato');
    tuttiPin.filter((q) => q.mcu !== p.mcu).forEach((q) => {
      const [pm, pc] = p.mcu ? [p, q] : [q, p];
      const { livello } = valuta(pm, pc, pm.modello.c, pc.modello.c);
      q.el.classList.add(livello === 'ok' ? 'compatibile' : livello === 'avviso' ? 'avviso' : 'incompatibile');
    });
    messaggio(`Selezionato ${p.label} di ${p.modello.c.nome}. Scegli un pin evidenziato.`);
  }

  function alPin(p) {
    if (!selezionato) return seleziona(p);
    if (selezionato === p) { deseleziona(); return messaggio(messaggioBase(getSelectedComponents())); }
    if (selezionato.mcu === p.mcu) return seleziona(p); // stesso lato: cambia selezione

    const [pm, pc] = p.mcu ? [p, selezionato] : [selezionato, p];
    deseleziona();
    if (getCollegamenti().some((f) => f.comp === pc.gid)) {
      return messaggio(`Il pin ${pc.label} di ${pc.modello.c.nome} è già collegato.`, 'errore');
    }
    const esito = valuta(pm, pc, pm.modello.c, pc.modello.c);
    if (esito.livello === 'errore') return messaggio(esito.messaggio, 'errore');
    aggiungiFilo({ mcu: pm.gid, comp: pc.gid, ...esito }); // ridisegna in automatico
    messaggio(esito.messaggio, esito.livello);
  }

  // ---------- Disegno della breadboard vuota ----------
  function disegnaBreadboard(colonne, linee) {
    const g = s('g', { class: 'bb-base', 'aria-hidden': 'true' });
    const larghezza = COL0 - BB_X + (colonne - 1) * P + 26;
    g.append(
      s('rect', { x: BB_X, y: BB_Y, width: larghezza, height: BB_H, rx: 10, class: 'bb-tavola' }),
      s('rect', { x: BB_X + 6, y: Y.e + 12, width: larghezza - 12, height: Y.f - Y.e - 24, rx: 3, class: 'bb-canale' })
    );
    // Linee di alimentazione: rosso = +, blu = −
    const xa = COL0 - 8, xb = colX(colonne - 1) + 8;
    [[Y.piuSu - 10, '#d6322b'], [Y.menoSu + 10, '#2563b0'], [Y.menoGiu - 10, '#2563b0'], [Y.piuGiu + 10, '#d6322b']]
      .forEach(([y, colore]) => g.append(s('line', { x1: xa, x2: xb, y1: y, y2: y, stroke: colore, 'stroke-width': 2 })));
    const etichetta = (y, testo, colore) =>
      g.append(s('text', { x: BB_X + 8, y: y + 4, class: 'bb-etichetta-linea', fill: colore }, testo));
    etichetta(Y.piuSu, `+${linee.su}V`, '#d6322b');
    etichetta(Y.menoSu, '− GND', '#2563b0');
    etichetta(Y.menoGiu, '− GND', '#2563b0');
    etichetta(Y.piuGiu, `+${linee.giu}V`, '#d6322b');

    // Fori
    const foro = (x, y) => g.append(s('rect', { x: x - 3, y: y - 3, width: 6, height: 6, rx: 1, class: 'bb-foro' }));
    for (let c = 0; c < colonne; c++) {
      const x = colX(c);
      ['piuSu', 'menoSu', ...'abcdefghij', 'menoGiu', 'piuGiu'].forEach((r) => foro(x, Y[r]));
      if (c === 0 || (c + 1) % 5 === 0) g.append(s('text', { x, y: Y.numeri + 3, class: 'bb-numero' }, c + 1));
    }
    // Lettere delle righe
    [...'abcdefghij'].forEach((r) => g.append(s('text', { x: COL0 - 22, y: Y[r] + 3, class: 'bb-numero' }, r)));
    return g;
  }

  // ---------- Disegno dei componenti ----------
  function disegnaMcu(m) {
    const g = s('g', { 'data-cat': m.c.categoria });
    g.append(
      s('rect', { x: m.x, y: m.y, width: m.w, height: m.h, rx: 10, class: 'bb-blocco' }),
      s('rect', { x: m.x, y: m.y, width: m.w, height: 7, rx: 3, class: 'bb-barra' }),
      s('text', { x: m.x + m.w / 2, y: m.y + 27, 'text-anchor': 'middle', class: 'bb-titolo' }, nomeCorto(m.c))
    );
    return g;
  }

  function disegnaComponente(m) {
    const su = m.meta === 'su';
    const y1 = su ? Y.b + 9 : Y.f - 13, y2 = su ? Y.e + 13 : Y.i - 9;
    const g = s('g', { 'data-cat': m.c.categoria, class: 'bb-comp' });
    g.append(
      s('rect', { x: m.x, y: y1, width: m.w, height: y2 - y1, rx: 4, class: 'bb-corpo' }),
      s('text', { x: m.x + m.w / 2, y: su ? y2 - 6 : y1 + 14, 'text-anchor': 'middle', class: 'bb-nome' }, nomeCorto(m.c))
    );
    return g;
  }

  // ---------- Fili ----------
  // Ritorna il percorso del filo e, se passa da una linea di alimentazione, quale
  function percorso(a, b, f, ctx) {
    const meta = b.modello.meta;
    const tipo = b.tipo;
    // VCC e GND passano dalla linea di alimentazione della stessa metà, se la tensione è quella giusta
    let linea = null;
    if (tipo === 'gnd' && a.tipo === 'gnd') linea = meta === 'su' ? 'menoSu' : 'menoGiu';
    if (tipo === 'vcc' && a.tipo === 'vcc' && a.tensione === ctx.linee[meta]) linea = meta === 'su' ? 'piuSu' : 'piuGiu';

    const lx = b.x, ly = b.arrivo;
    if (linea) {
      // ponticello dal foro libero della colonna alla linea
      const ry = Y[linea], curva = linea.startsWith('piu') ? 16 : 9;
      return { d: `M${lx},${ly} C${lx + curva},${ly} ${lx + curva},${ry} ${lx},${ry}`, linea };
    }
    const giu = meta === 'su' ? -1 : 1;
    return { d: `M${a.x},${a.y} C${a.x + 140},${a.y} ${lx},${ly + giu * 110} ${lx},${ly}`, linea: null };
  }

  // ---------- Disegno completo ----------
  function disegna() {
    const scelti = getSelectedComponents();
    scelti.forEach((c) => nomi.set(c.id, c.nome));
    selezionato = null;
    svg.replaceChildren();
    tuttiPin = [];

    const vuoto = scelti.length === 0;
    segnaposto.hidden = !vuoto;
    svg.hidden = hint.hidden = sotto.hidden = vuoto;
    area.classList.toggle('attiva', !vuoto);
    messaggio(messaggioBase(scelti));
    if (vuoto) return disegnaElenco();

    const ctx = calcolaLayout(scelti);
    svg.setAttribute('viewBox', `0 0 ${ctx.larghezza} ${ctx.altezza}`);
    svg.style.minWidth = `${Math.round(ctx.larghezza * 0.75)}px`;
    svg.append(disegnaBreadboard(ctx.colonne, ctx.linee));

    // Componenti e coordinate dei pin
    const mappa = new Map();
    ctx.modelli.forEach((m) => {
      svg.append(m.mcu ? disegnaMcu(m) : disegnaComponente(m));
      m.pins.forEach((p) => {
        Object.assign(p, { modello: m, mcu: m.mcu, gid: `${m.c.id}:${p.id}` });
        mappa.set(p.gid, p);
        tuttiPin.push(p);
      });
    });

    // Fili: prima i ponticelli scheda -> linee di alimentazione (uno per linea), poi i fili veri
    const fili = getCollegamenti().map((f) => ({ f, a: mappa.get(f.mcu), b: mappa.get(f.comp) })).filter((x) => x.a && x.b);
    const conPercorso = fili.map((x) => ({ ...x, ...percorso(x.a, x.b, x.f, ctx) }));
    const lineeUsate = new Map();
    conPercorso.filter((x) => x.linea && !lineeUsate.has(x.linea)).forEach((x) => lineeUsate.set(x.linea, x.a));
    lineeUsate.forEach((a, linea) => {
      const ry = Y[linea], rx = colX(0);
      const ponte = s('path', {
        d: `M${a.x},${a.y} C${a.x + 50},${a.y} ${rx - 60},${ry} ${rx},${ry}`,
        class: 'bb-ponte', stroke: linea.startsWith('piu') ? COLORI.vcc : COLORI.gnd,
      });
      ponte.append(s('title', {}, `${a.label} della scheda → linea ${linea.startsWith('piu') ? '+' : '−'}`));
      svg.append(ponte, s('circle', { cx: rx, cy: ry, r: 4, class: 'bb-punta' }));
    });

    const accessori = accessoriDi(scelti, ctx.mcu);
    conPercorso.forEach(({ f, a, b, d, linea }) => {
      const filo = s('path', {
        d, class: 'bb-filo' + (f.livello === 'avviso' ? ' avviso' : ''), stroke: colore(b.tipo),
      });
      filo.append(s('title', {}, `${a.label} → ${b.modello.c.nome} ${b.label}${linea ? ' (tramite la linea di alimentazione)' : ''} — clic per rimuovere`));
      filo.addEventListener('click', () => { rimuoviFilo(f.id); messaggio('Collegamento rimosso.'); });
      svg.append(filo, s('circle', { cx: b.x, cy: b.arrivo, r: 4, class: 'bb-punta' }));
      if (linea) svg.append(s('circle', { cx: b.x, cy: Y[linea], r: 4, class: 'bb-punta' }));
      // Resistenza o partitore sul filo
      const acc = accessori.find((r) => `${r.id_componente}:${r.nome_pin}` === f.comp);
      if (acc && !linea) svg.append(disegnaAccessorio(b, acc.etichetta));
    });

    // Pin (sopra tutto)
    tuttiPin.forEach((p) => {
      const g = s('g', { class: 'bb-pin', tabindex: 0, role: 'button', 'aria-label': `${p.modello.c.nome}, pin ${p.label}` });
      if (p.mcu) {
        g.append(
          s('circle', { cx: p.x, cy: p.y, r: 7 }),
          s('text', { x: p.x - 13, y: p.y + 4, 'text-anchor': 'end' }, p.label)
        );
      } else {
        // etichetta in verticale dentro il corpo del componente
        const su = p.modello.meta === 'su';
        const ty = su ? p.y + 14 : p.y - 14;
        g.append(
          s('circle', { cx: p.x, cy: p.y, r: 6, class: 'bb-gamba' }),
          s('text', { x: p.x, y: ty, class: 'bb-etichetta-pin', transform: `rotate(${su ? 90 : -90} ${p.x} ${ty})`, dy: 3 }, p.label)
        );
      }
      g.addEventListener('click', () => alPin(p));
      g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); alPin(p); } });
      p.el = g;
      svg.append(g);
    });

    disegnaSotto(scelti, accessori);
    disegnaElenco();
  }

  // Piccola resistenza disegnata sul filo, vicino al foro d'arrivo
  function disegnaAccessorio(b, etichetta) {
    const su = b.modello.meta === 'su';
    const cy = su ? b.arrivo - 19 : b.arrivo + 19;
    const g = s('g', { class: 'bb-accessorio' });
    g.append(
      s('rect', { x: b.x - 5, y: cy - 11, width: 10, height: 22, rx: 4 }),
      s('line', { x1: b.x - 5, x2: b.x + 5, y1: cy - 4, y2: cy - 4 }),
      s('line', { x1: b.x - 5, x2: b.x + 5, y1: cy + 3, y2: cy + 3 }),
      s('text', { x: b.x + 9, y: cy + 4 }, etichetta)
    );
    g.append(s('title', {}, etichetta));
    return g;
  }

  // Accessori necessari per i componenti scelti (da accessori.csv)
  function accessoriDi(scelti, mcu) {
    const ids = new Set(scelti.map((c) => c.id));
    return dati.accessori.filter((r) => {
      if (!ids.has(r.id_componente)) return false;
      if (r.quando !== 'logica_alta') return true;
      const comp = scelti.find((c) => c.id === r.id_componente);
      return mcu && comp.logica_v && mcu.logica_v && comp.logica_v > mcu.logica_v;
    });
  }

  // Legenda dei colori e riquadro dei componenti aggiuntivi
  function disegnaSotto(scelti, accessori) {
    sotto.replaceChildren();
    const legenda = document.createElement('ul');
    legenda.className = 'bb-legenda';
    legenda.setAttribute('aria-label', 'Legenda dei colori dei fili');
    [['#d6322b', 'VCC'], ['#1b1f1d', 'GND'], ['#2563b0', 'SDA'], ['#d4a100', 'SCL'], [VERDE, 'Segnali'], [null, 'Tratteggiato: da controllare']]
      .forEach(([c, testo]) => {
        const li = document.createElement('li');
        const campione = document.createElement('span');
        campione.className = 'bb-campione' + (c ? '' : ' tratteggio');
        if (c) campione.style.background = c;
        li.append(campione, testo);
        legenda.append(li);
      });

    const box = document.createElement('div');
    box.className = 'bb-accessori';
    const titolo = document.createElement('h3');
    titolo.textContent = 'Componenti aggiuntivi';
    box.append(titolo);
    if (!accessori.length) {
      const p = document.createElement('p');
      p.textContent = 'Nessuna resistenza o partitore necessario per questi componenti.';
      box.append(p);
    } else {
      const ul = document.createElement('ul');
      accessori.forEach((r) => {
        const li = document.createElement('li');
        const b = document.createElement('strong');
        b.textContent = `${scelti.find((c) => c.id === r.id_componente).nome} · ${r.nome_pin}: `;
        li.append(b, r.spiegazione);
        ul.append(li);
      });
      box.append(ul);
    }
    sotto.append(legenda, box);
  }

  // Elenco testuale dei collegamenti nella barra laterale
  function disegnaElenco() {
    const fili = getCollegamenti();
    elencoVuoto.hidden = fili.length > 0;
    elenco.replaceChildren(...fili.map((f) => {
      const [ca, pa] = f.mcu.split(':'), [cb, pb] = f.comp.split(':');
      const testo = `${nomi.get(ca)} · ${pa} → ${nomi.get(cb)} · ${pb}`;
      const li = document.createElement('li');
      li.dataset.livello = f.livello;
      const t = document.createElement('span');
      t.textContent = testo;
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = '×';
      b.setAttribute('aria-label', `Rimuovi collegamento ${testo}`);
      b.addEventListener('click', () => { rimuoviFilo(f.id); messaggio('Collegamento rimosso.'); });
      li.append(t, b);
      return li;
    }));
  }

  // Esc annulla la selezione
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && selezionato) { deseleziona(); messaggio(messaggioBase(getSelectedComponents())); }
  });

  // A ogni cambio di componenti si tolgono i fili orfani, poi si ridisegna
  perCambio((scelti) => { if (!potaFili(new Set(scelti.map((c) => c.id)))) disegna(); });
  perCambioFili(() => { disegna(); });
  disegna();
}
