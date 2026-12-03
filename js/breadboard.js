// breadboard.js — Interfaccia grafica dei collegamenti (SVG dentro #breadboard-area).
// L'utente clicca un pin, poi il pin con cui collegarlo. I pin compatibili si evidenziano.
// Clic su un filo (o sulla × nell'elenco) per rimuoverlo. Tastiera: Tab, Invio/Spazio, Esc.

import { getSelectedComponents, perCambio } from './state.js';
import { pinsDi } from './pins.js';
import { valuta } from './rules.js';
import { getCollegamenti, aggiungiFilo, rimuoviFilo, potaFili, perCambioFili } from './wires.js';

const NS = 'http://www.w3.org/2000/svg';
const LARG = 190, TESTA = 40, RIGA = 26, PAD = 18, MARGINE = 40;
const COL_X = [420, 740]; // colonne dei componenti (il microcontrollore sta a sinistra)
const COLORI = {
  gnd: '#1b1f1d', vcc: '#d6322b', sda: '#2563b0', scl: '#c79300', passivo: '#7a8480',
  gpio_in: '#0a7d4f', gpio_out: '#0a7d4f', gpio_bidir: '#0a7d4f', gpio_pwm: '#8a4fb8', gpio_analog_in: '#c2570c',
};

// Crea un elemento SVG
function s(tag, attrs = {}, testo) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (testo !== undefined) e.textContent = testo;
  return e;
}

export function avviaBreadboard({ dati }) {
  const area = document.getElementById('breadboard-area');
  const segnaposto = area.querySelector('.placeholder');
  const stato = document.getElementById('status');
  const elenco = document.getElementById('wire-list');
  const elencoVuoto = document.getElementById('wires-empty');

  const hint = document.createElement('p');
  hint.className = 'bb-hint';
  hint.setAttribute('role', 'status');
  const svg = s('svg', { class: 'bb-svg', role: 'group', 'aria-label': 'Schema dei collegamenti' });
  area.append(hint, svg);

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
    return 'Clicca un pin, poi il pin con cui collegarlo. Clicca un filo per rimuoverlo.';
  }

  // Posiziona i blocchi: microcontrollore a sinistra, componenti su due colonne
  function calcolaLayout(scelti) {
    const modelli = scelti.map((c) => ({ c, pins: pinsDi(c, dati) }));
    const mcu = modelli.find((m) => m.c.categoria === 'microcontrollore');
    const altezza = (m) => TESTA + m.pins.length * RIGA + PAD;
    let fondo = 0;
    if (mcu) { Object.assign(mcu, { x: MARGINE, y: MARGINE, w: LARG, h: altezza(mcu) }); fondo = mcu.y + mcu.h; }
    const y = [MARGINE, MARGINE];
    modelli.filter((m) => m !== mcu).forEach((m) => {
      const col = y[0] <= y[1] ? 0 : 1;
      Object.assign(m, { x: COL_X[col], y: y[col], w: LARG, h: altezza(m) });
      y[col] += m.h + 24;
    });
    fondo = Math.max(fondo, y[0] - 24, y[1] - 24);
    return { modelli, altezza: Math.max(480, fondo + MARGINE) };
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

  // ---------- Disegno ----------
  function disegna() {
    const scelti = getSelectedComponents();
    scelti.forEach((c) => nomi.set(c.id, c.nome));
    selezionato = null;
    svg.replaceChildren();
    tuttiPin = [];

    const vuoto = scelti.length === 0;
    segnaposto.hidden = !vuoto;
    svg.hidden = hint.hidden = vuoto;
    area.classList.toggle('attiva', !vuoto);
    messaggio(messaggioBase(scelti));
    if (vuoto) return disegnaElenco();

    const { modelli, altezza } = calcolaLayout(scelti);
    svg.setAttribute('viewBox', `0 0 1000 ${altezza}`);

    // Sfondo: breadboard con fori e linee di alimentazione
    const defs = s('defs');
    const fori = s('pattern', { id: 'fori', width: 16, height: 16, patternUnits: 'userSpaceOnUse' });
    fori.append(s('rect', { x: 5.5, y: 5.5, width: 5, height: 5, rx: 1, fill: '#c6d1ca' }));
    defs.append(fori);
    svg.append(defs, s('rect', { width: 1000, height: altezza, fill: '#f8faf8' }),
      s('rect', { width: 1000, height: altezza, fill: 'url(#fori)' }));
    [[8, '#d6322b'], [15, '#2563b0'], [altezza - 15, '#d6322b'], [altezza - 8, '#2563b0']]
      .forEach(([y, fill]) => svg.append(s('rect', { x: 0, y, width: 1000, height: 3, fill, opacity: 0.55 })));

    // Blocchi dei componenti e coordinate dei pin
    const mappa = new Map();
    modelli.forEach((m) => {
      const dx = m.c.categoria === 'microcontrollore';
      const blocco = s('g', { 'data-cat': m.c.categoria });
      blocco.append(
        s('rect', { x: m.x, y: m.y, width: m.w, height: m.h, rx: 10, class: 'bb-blocco' }),
        s('rect', { x: m.x, y: m.y, width: m.w, height: 7, rx: 3, class: 'bb-barra' }),
        s('text', { x: m.x + m.w / 2, y: m.y + 28, 'text-anchor': 'middle', class: 'bb-titolo' }, m.c.nome)
      );
      svg.append(blocco);
      m.pins.forEach((p, i) => {
        Object.assign(p, { modello: m, mcu: dx, gid: `${m.c.id}:${p.id}`, x: dx ? m.x + m.w : m.x, y: m.y + TESTA + RIGA * i + RIGA / 2 });
        mappa.set(p.gid, p);
        tuttiPin.push(p);
      });
    });

    // Fili (sotto i pin)
    getCollegamenti().forEach((f) => {
      const a = mappa.get(f.mcu), b = mappa.get(f.comp);
      if (!a || !b) return;
      const d = Math.max(50, (b.x - a.x) / 2);
      const filo = s('path', {
        d: `M${a.x},${a.y} C${a.x + d},${a.y} ${b.x - d},${b.y} ${b.x},${b.y}`,
        class: 'bb-filo' + (f.livello === 'avviso' ? ' avviso' : ''), stroke: COLORI[b.tipo] ?? '#444',
      });
      filo.append(s('title', {}, `${a.label} → ${b.label} (clic per rimuovere)`));
      filo.addEventListener('click', () => { rimuoviFilo(f.id); messaggio('Collegamento rimosso.'); });
      svg.append(filo);
    });

    // Pin (sopra tutto)
    tuttiPin.forEach((p) => {
      const g = s('g', { class: 'bb-pin', tabindex: 0, role: 'button', 'aria-label': `${p.modello.c.nome}, pin ${p.label}` });
      g.append(
        s('circle', { cx: p.x, cy: p.y, r: 8 }),
        s('text', { x: p.mcu ? p.x - 14 : p.x + 14, y: p.y + 4, 'text-anchor': p.mcu ? 'end' : 'start' }, p.label)
      );
      g.addEventListener('click', () => alPin(p));
      g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); alPin(p); } });
      p.el = g;
      svg.append(g);
    });

    disegnaElenco();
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
