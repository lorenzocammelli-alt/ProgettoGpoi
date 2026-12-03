// breadboard.js — Disegno SVG della breadboard e collegamento manuale (dentro #breadboard-area).
// L'utente clicca un pin, poi il pin con cui collegarlo. I pin compatibili si evidenziano.
// Clic su un filo (o sulla × nell'elenco) per rimuoverlo. Tastiera: Tab, Invio/Spazio, Esc.
//
// Come è fatto il disegno:
//   - la breadboard: righe a-e e f-j (ogni colonna di 5 fori è collegata), canale centrale,
//     linee di alimentazione (+ e −) sopra e sotto. La linea + in alto porta la tensione logica
//     della scheda, quella in basso l'altra (3.3 V o 5 V);
//   - le schede che hanno la disposizione dei pin in pinout_schede.csv (ESP32, Pico) stanno SULLA breadboard,
//     a cavallo del canale, con i pin nell'ordine vero (vista dall'alto, USB/antenna a sinistra);
//     le altre (Arduino Uno, che nella breadboard non entra) stanno a sinistra, con i pin in colonna;
//   - ogni componente ha una gamba per colonna: in alto se si alimenta con la tensione logica della scheda,
//     in basso se gli serve l'altra. I fili arrivano nel foro libero della stessa colonna;
//   - VCC e GND vanno alle linee di alimentazione con un ponticello corto;
//   - con due o più dispositivi I2C si usano due colonne "bus": un filo dalla scheda alla colonna SDA
//     (e uno alla SCL), poi da lì un filo per ogni dispositivo.

import { getSelectedComponents, perCambio } from './state.js';
import { pinsDi, etichettaMcu } from './pins.js';
import { valuta } from './rules.js';
import { accessoriDi } from './accessori.js';
import { conflittiI2C } from './i2c.js';
import { getCollegamenti, aggiungiFilo, rimuoviFilo, potaFili, perCambioFili } from './wires.js';

const NS = 'http://www.w3.org/2000/svg';

// Misure (unità SVG). P = distanza tra due fori.
const P = 20;
const MCU = { x: 30, y: 30, w: 150, testa: 40, riga: 20 };
const BB_Y = 30, BB_H = 362;
// La breadboard parte più a destra se a sinistra c'è una scheda fuori dalla breadboard (Uno)
let BB_X = 240, COL0 = BB_X + 66;             // COL0 = x del primo foro
const impostaOrigine = (x) => { BB_X = x; COL0 = x + 66; };
const colX = (c) => COL0 + c * P;
// y di ogni riga della breadboard
const Y = { piuSu: BB_Y + 22, menoSu: BB_Y + 42, numeri: BB_Y + 63, menoGiu: BB_Y + 320, piuGiu: BB_Y + 340 };
'abcde'.split('').forEach((r, i) => { Y[r] = BB_Y + 82 + i * P; });
'fghij'.split('').forEach((r, i) => { Y[r] = BB_Y + 202 + i * P; });
const metaDiRiga = (r) => ('abcde'.includes(r) ? 'su' : 'giu');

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

// Curva tra due punti. "uscita" dice da che parte esce il filo: 'su', 'giu' o 'destra' (pin della scheda a sinistra)
function curva(a, b) {
  const k = 40 + Math.abs(b.x - a.x) * 0.12;
  const controllo = (p) => (p.uscita === 'destra' ? [p.x + 140, p.y] : [p.x, p.uscita === 'su' ? p.y - k : p.y + k]);
  const [c1, c2] = [controllo(a), controllo(b)];
  return `M${a.x},${a.y} C${c1} ${c2} ${b.x},${b.y}`;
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
  const svg = s('svg', { class: 'bb-svg', role: 'group', 'aria-label': 'Breadboard con i collegamenti' });
  const sotto = document.createElement('div'); // legenda e componenti aggiuntivi
  sotto.className = 'bb-sotto';
  area.append(hint, svg, sotto);

  let tuttiPin = [];          // tutti i pin cliccabili disegnati
  let selezionato = null;     // pin attualmente selezionato
  const nomi = new Map();     // id componente -> nome
  const chip = new Map();     // id microcontrollore -> chip (per le etichette GPIO21, D13...)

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

  // Scheda sulla breadboard: i pin seguono pinout_schede.csv (posizione = colonna, fila = riga)
  function schedaSullaBreadboard(mcu, righe) {
    const pins = pinsDi(mcu, dati);
    const fisici = righe.map((r) => {
      const meta = metaDiRiga(r.fila);
      const pos = { x: colX(Number(r.posizione)), y: Y[r.fila], meta, arrivo: meta === 'su' ? Y.a : Y.j, inBreadboard: true };
      const base = pins.find((p) => p.id === r.pin);
      return base ? { ...base, ...pos } : { finto: true, label: r.etichetta, ...pos };
    });
    const colonne = Math.max(...righe.map((r) => Number(r.posizione)));
    const ySu = Math.max(...fisici.filter((p) => p.meta === 'su').map((p) => p.y));
    const yGiu = Math.min(...fisici.filter((p) => p.meta === 'giu').map((p) => p.y));
    return {
      c: mcu, mcu: true, inBreadboard: true,
      pins: fisici.filter((p) => !p.finto), finti: fisici.filter((p) => p.finto),
      x: colX(1) - P / 2 + 2, w: colonne * P - 4, y1: ySu + 9, y2: yGiu - 9, colonne,
    };
  }

  // Scheda fuori dalla breadboard (a sinistra), con i pin in colonna
  function schedaAccanto(mcu) {
    const pins = pinsDi(mcu, dati);
    const m = { c: mcu, pins, finti: [], mcu: true, inBreadboard: false, x: MCU.x, y: MCU.y, w: MCU.w, h: MCU.testa + pins.length * MCU.riga + 12 };
    pins.forEach((p, i) => Object.assign(p, { x: m.x + m.w, y: m.y + MCU.testa + MCU.riga * i + MCU.riga / 2 }));
    return m;
  }

  function calcolaLayout(scelti) {
    const mcu = scelti.find((c) => c.categoria === 'microcontrollore');
    const linee = tensioniLinee(mcu);
    const righePinout = mcu ? dati.pinoutSchede.filter((r) => r.id_scheda === mcu.id) : [];
    impostaOrigine(mcu && !righePinout.length ? 240 : 20);

    const modelli = [];
    let libera = 2; // prima colonna libera per i componenti
    let scheda = null;
    if (mcu) {
      scheda = righePinout.length ? schedaSullaBreadboard(mcu, righePinout) : schedaAccanto(mcu);
      if (scheda.inBreadboard) libera = scheda.colonne + 3;
      modelli.push(scheda);
    }

    // Colonne del bus I2C, se ci sono almeno due dispositivi I2C
    const altri = scelti.filter((c) => c !== mcu);
    let bus = null;
    if (altri.filter((c) => pinsDi(c, dati).some((p) => p.tipo === 'sda')).length >= 2) {
      bus = { sda: libera, scl: libera + 1 };
      libera += 3;
    }

    // Componenti: una gamba per colonna, da sinistra a destra, una colonna vuota tra uno e l'altro
    const prossima = { su: libera, giu: libera };
    altri.forEach((c) => {
      const pins = pinsDi(c, dati);
      const meta = metaDi(c, pins, linee);
      const larghezzaNome = nomeCorto(c).length * 6.6 + 12;
      const colonne = Math.max(pins.length, Math.ceil(larghezzaNome / P));
      const inizio = prossima[meta];
      const prima = inizio + Math.floor((colonne - pins.length) / 2);
      pins.forEach((p, i) => {
        const x = colX(prima + i);
        // gamba nella riga b (in alto) o i (in basso); i fili arrivano nella riga a o j
        Object.assign(p, { x, meta, inBreadboard: true }, meta === 'su' ? { y: Y.b, arrivo: Y.a } : { y: Y.i, arrivo: Y.j });
      });
      modelli.push({ c, pins, finti: [], mcu: false, meta, x: colX(inizio) - P / 2 + 2, w: colonne * P - 4 });
      prossima[meta] += colonne + 1;
    });

    const colonne = Math.max(30, prossima.su, prossima.giu) + 1;
    const larghezza = COL0 + (colonne - 1) * P + 30;
    const altezzaMcu = scheda && !scheda.inBreadboard ? MCU.y + scheda.h : 0;
    return { mcu, scheda, linee, modelli, bus, colonne, larghezza, altezza: Math.max(BB_Y + BB_H, altezzaMcu) + 30 };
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
    // i pin con lo stesso id (es. i due GND della scheda) si evidenziano insieme
    tuttiPin.filter((q) => q.gid === p.gid).forEach((q) => q.el.classList.add('selezionato'));
    tuttiPin.filter((q) => q.mcu !== p.mcu).forEach((q) => {
      const [pm, pc] = p.mcu ? [p, q] : [q, p];
      const { livello } = valuta(pm, pc, pm.modello.c, pc.modello.c);
      q.el.classList.add(livello === 'ok' ? 'compatibile' : livello === 'avviso' ? 'avviso' : 'incompatibile');
    });
    messaggio(`Selezionato ${p.label} di ${p.modello.c.nome}. Scegli un pin evidenziato.`);
  }

  function alPin(p) {
    if (!selezionato) return seleziona(p);
    if (selezionato.gid === p.gid) { deseleziona(); return messaggio(messaggioBase(getSelectedComponents())); }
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

  // ---------- Disegno delle schede e dei componenti ----------
  function disegnaScheda(m) {
    const g = s('g', { 'data-cat': m.c.categoria });
    if (!m.inBreadboard) {
      g.append(
        s('rect', { x: m.x, y: m.y, width: m.w, height: m.h, rx: 10, class: 'bb-blocco' }),
        s('rect', { x: m.x, y: m.y, width: m.w, height: 7, rx: 3, class: 'bb-barra' }),
        s('text', { x: m.x + m.w / 2, y: m.y + 27, 'text-anchor': 'middle', class: 'bb-titolo' }, nomeCorto(m.c))
      );
      return g;
    }
    // Scheda sulla breadboard: corpo a cavallo del canale, connettore USB a sinistra
    const ym = (m.y1 + m.y2) / 2;
    g.append(
      s('rect', { x: m.x, y: m.y1, width: m.w, height: m.y2 - m.y1, rx: 6, class: 'bb-scheda' }),
      s('rect', { x: m.x - 12, y: ym - 12, width: 16, height: 24, rx: 3, class: 'bb-usb' }),
      s('text', { x: m.x + m.w / 2, y: ym + 5, 'text-anchor': 'middle', class: 'bb-titolo bb-titolo-scheda' }, nomeCorto(m.c))
    );
    // Pin che non si collegano (EN, RUN, VSYS...): solo disegnati
    m.finti.forEach((p) => g.append(
      s('circle', { cx: p.x, cy: p.y, r: 5, class: 'bb-pin-finto' }),
      etichettaVerticale(p, p.label, 'bb-etichetta-pin bb-etichetta-finta')
    ));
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

  // Etichetta in verticale, dentro il corpo (sotto il pin se è in alto, sopra se è in basso)
  function etichettaVerticale(p, testo, classe) {
    const su = p.meta === 'su';
    const ty = su ? p.y + 14 : p.y - 14;
    return s('text', { x: p.x, y: ty, class: classe, transform: `rotate(${su ? 90 : -90} ${p.x} ${ty})`, dy: 3 }, testo);
  }

  // ---------- Fili ----------
  // Punto da cui parte un filo da un pin: il foro libero della colonna, o il pin stesso se la scheda è fuori
  const partenza = (p) => (p.inBreadboard
    ? { x: p.x, y: p.arrivo, uscita: p.meta }
    : { x: p.x, y: p.y, uscita: 'destra' });

  // Ponticello verticale dal foro libero di una colonna alla linea di alimentazione
  function ponticello(x, y, ry, piu) {
    const curva = piu ? 16 : 9;
    return `M${x},${y} C${x + curva},${y} ${x + curva},${ry} ${x},${ry}`;
  }

  // Linea di alimentazione usata da un filo VCC/GND (null se il filo va diretto)
  function lineaDi(a, b, linee) {
    if (b.tipo === 'gnd' && a.tipo === 'gnd') return b.meta === 'su' ? 'menoSu' : 'menoGiu';
    if (b.tipo === 'vcc' && a.tipo === 'vcc' && a.tensione === linee[b.meta]) return b.meta === 'su' ? 'piuSu' : 'piuGiu';
    return null;
  }

  // Filo dalla scheda a una linea di alimentazione (uno per linea)
  function disegnaPonteLinea(a, linea) {
    const ry = Y[linea];
    const metaLinea = linea.endsWith('Su') ? 'su' : 'giu';
    const tipo = linea.startsWith('piu') ? 'vcc' : 'gnd';
    let d, rx;
    if (a.inBreadboard && a.meta === metaLinea) {
      rx = a.x;
      d = ponticello(a.x, a.arrivo, ry, tipo === 'vcc');
    } else {
      rx = a.inBreadboard ? a.x + P / 2 : colX(0);
      // la linea si raggiunge da dentro la breadboard
      d = curva(partenza(a), { x: rx, y: ry, uscita: metaLinea === 'su' ? 'giu' : 'su' });
    }
    const ponte = s('path', { d, class: 'bb-ponte', stroke: COLORI[tipo] });
    ponte.append(s('title', {}, `${a.label} della scheda → linea ${tipo === 'vcc' ? '+' : '−'}`));
    svg.append(ponte, s('circle', { cx: rx, cy: ry, r: 4, class: 'bb-punta' }));
  }

  // ---------- Disegno completo ----------
  function disegna() {
    const scelti = getSelectedComponents();
    scelti.forEach((c) => { nomi.set(c.id, c.nome); chip.set(c.id, c.chip); });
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

    // Schede, componenti e pin. Un id può avere più pin fisici (i GND della scheda).
    const fisici = new Map(); // gid -> [pin]
    ctx.modelli.forEach((m) => {
      svg.append(m.mcu ? disegnaScheda(m) : disegnaComponente(m));
      m.pins.forEach((p) => {
        Object.assign(p, { modello: m, mcu: m.mcu, gid: `${m.c.id}:${p.id}` });
        if (!fisici.has(p.gid)) fisici.set(p.gid, []);
        fisici.get(p.gid).push(p);
        tuttiPin.push(p);
      });
    });
    // Pin della scheda da usare per un filo: se ce n'è più di uno, quello nella stessa metà
    const pinScheda = (gid, meta) => {
      const lista = fisici.get(gid) ?? [];
      return lista.find((p) => p.meta === meta) ?? lista[0];
    };

    const fili = getCollegamenti()
      .map((f) => {
        const b = fisici.get(f.comp)?.[0];
        return { f, b, a: b && pinScheda(f.mcu, b.meta) };
      })
      .filter((x) => x.a && x.b)
      .map((x) => ({ ...x, linea: lineaDi(x.a, x.b, ctx.linee) }));

    // 1. Fili dalla scheda alle linee di alimentazione (uno per linea)
    const lineeUsate = new Map();
    fili.filter((x) => x.linea && !lineeUsate.has(x.linea))
      .forEach((x) => lineeUsate.set(x.linea, pinScheda(x.f.mcu, x.linea.endsWith('Su') ? 'su' : 'giu')));
    lineeUsate.forEach((a, linea) => disegnaPonteLinea(a, linea));

    // 2. Bus I2C: i fili SDA (o SCL) che vanno allo stesso pin della scheda passano dalla colonna del bus
    const fori = {}; // gid del pin del componente -> foro del bus a cui arriva
    if (ctx.bus) {
      ['sda', 'scl'].forEach((tipo) => {
        const gruppi = new Map();
        fili.filter((x) => x.b.tipo === tipo).forEach((x) => {
          if (!gruppi.has(x.f.mcu)) gruppi.set(x.f.mcu, []);
          gruppi.get(x.f.mcu).push(x);
        });
        const gruppo = [...gruppi.values()].sort((p, q) => q.length - p.length)[0];
        if (!gruppo || gruppo.length < 2) return;
        const x = colX(ctx.bus[tipo]);
        // la scheda arriva nella riga a, i dispositivi nelle righe b, c, d, e
        const ponte = s('path', { d: curva(partenza(gruppo[0].a), { x, y: Y.a, uscita: 'su' }), class: 'bb-ponte bb-bus', stroke: COLORI[tipo] });
        ponte.append(s('title', {}, `${gruppo[0].a.label} della scheda → colonna del bus ${tipo.toUpperCase()}`));
        svg.append(ponte, s('circle', { cx: x, cy: Y.a, r: 4, class: 'bb-punta' }),
          s('text', { x, y: Y.numeri + 3, class: 'bb-numero bb-etichetta-bus' }, tipo.toUpperCase()));
        gruppo.slice(0, 4).forEach((g, i) => { fori[g.f.comp] = { x, y: Y['bcde'[i]], uscita: 'su' }; });
      });
    }

    // 3. I fili veri (uno per collegamento, cliccabili)
    const accessori = accessoriDi(scelti, dati);
    fili.forEach(({ f, a, b, linea }) => {
      const arrivo = { x: b.x, y: b.arrivo, uscita: b.meta };
      let d;
      if (linea) d = ponticello(b.x, b.arrivo, Y[linea], linea.startsWith('piu'));
      else if (fori[f.comp]) d = curva(arrivo, fori[f.comp]);
      else d = curva(partenza(a), arrivo);
      const filo = s('path', { d, class: 'bb-filo' + (f.livello === 'avviso' ? ' avviso' : ''), stroke: colore(b.tipo) });
      const via = linea ? ' (tramite la linea di alimentazione)' : fori[f.comp] ? ' (tramite il bus I2C)' : '';
      filo.append(s('title', {}, `${a.label} → ${b.modello.c.nome} ${b.label}${via} — clic per rimuovere`));
      filo.addEventListener('click', () => { rimuoviFilo(f.id); messaggio('Collegamento rimosso.'); });
      svg.append(filo, s('circle', { cx: b.x, cy: b.arrivo, r: 4, class: 'bb-punta' }));
      if (linea) svg.append(s('circle', { cx: b.x, cy: Y[linea], r: 4, class: 'bb-punta' }));
      if (fori[f.comp]) svg.append(s('circle', { cx: fori[f.comp].x, cy: fori[f.comp].y, r: 4, class: 'bb-punta' }));
      if (!linea && !fori[f.comp] && a.inBreadboard) svg.append(s('circle', { cx: a.x, cy: a.arrivo, r: 4, class: 'bb-punta' }));
      // Resistenza o partitore sul filo
      const acc = accessori.find((r) => `${r.id_componente}:${r.nome_pin}` === f.comp);
      if (acc && !linea) svg.append(disegnaAccessorio(b, acc.etichetta));
    });

    // 4. Pin cliccabili (sopra tutto)
    tuttiPin.forEach((p) => {
      const g = s('g', { class: 'bb-pin', tabindex: 0, role: 'button', 'aria-label': `${p.modello.c.nome}, pin ${p.label}` });
      if (!p.inBreadboard) {
        g.append(
          s('circle', { cx: p.x, cy: p.y, r: 7 }),
          s('text', { x: p.x - 13, y: p.y + 4, 'text-anchor': 'end' }, p.label)
        );
      } else {
        g.append(
          s('circle', { cx: p.x, cy: p.y, r: 6, class: 'bb-gamba' }),
          etichettaVerticale(p, p.label, 'bb-etichetta-pin')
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
    const su = b.meta === 'su';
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

  // Legenda dei colori e riquadro dei componenti aggiuntivi (con gli avvisi sugli indirizzi I2C)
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

    const conflitti = conflittiI2C(scelti);
    if (conflitti.length) {
      const t = document.createElement('h3');
      t.textContent = 'Indirizzi I2C';
      const ul = document.createElement('ul');
      ul.className = 'bb-conflitti';
      conflitti.forEach((m) => {
        const li = document.createElement('li');
        li.textContent = m;
        ul.append(li);
      });
      box.append(t, ul);
    }
    sotto.append(legenda, box);
  }

  // Elenco testuale dei collegamenti nella barra laterale
  function disegnaElenco() {
    const fili = getCollegamenti();
    elencoVuoto.hidden = fili.length > 0;
    elenco.replaceChildren(...fili.map((f) => {
      const [ca, pa] = f.mcu.split(':'), [cb, pb] = f.comp.split(':');
      const testo = `${nomi.get(ca)} · ${etichettaMcu(chip.get(ca), pa)} → ${nomi.get(cb)} · ${pb}`;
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
