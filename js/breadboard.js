// breadboard.js — Disegno SVG della breadboard e collegamento manuale (dentro #breadboard-area).
// L'utente clicca un pin, poi il pin con cui collegarlo. I pin compatibili si evidenziano.
// Clic su un filo (o sulla × nell'elenco) per rimuoverlo. Tastiera: Tab, Invio/Spazio, Esc.
//
// Come è fatto il disegno:
//   - la breadboard: righe a-e e f-j (ogni colonna di 5 fori è collegata), canale centrale,
//     linee di alimentazione (+ e −) sopra e sotto. La linea + in alto porta la tensione logica
//     della scheda; quella in basso l'altra (3.3 V o 5 V) se a qualche componente serve, se no la stessa;
//   - le schede che hanno la disposizione dei pin in pinout_schede.csv (ESP32, Pico) stanno SULLA breadboard,
//     a cavallo del canale, con i pin nell'ordine vero (vista dall'alto, USB/antenna a sinistra);
//     l'Arduino Uno (connettori femmina, nella breadboard non entra) sta a sinistra, disegnato com'è davvero,
//     con i pin nei connettori in alto e in basso (fila alto/basso in pinout_schede.csv);
//   - ogni componente ha una gamba per colonna, nell'ordine vero dell'header. Va nella metà (alta o bassa)
//     meno piena, così le due metà si riempiono in modo uniforme; la metà con la linea + alla tensione giusta
//     ha un piccolo vantaggio. I fili arrivano nel foro libero della stessa colonna;
//   - montaggio "canale" (components.csv): il componente sta a cavallo del canale, come un integrato;
//   - montaggio "fuori": il componente sta sotto la breadboard con la sua forma (servo, tastierino...) e si
//     collega con i cavetti ai pin della sua spina;
//   - i pin di tipo "nc" si disegnano in grigio ma non si possono collegare;
//   - VCC e GND vanno alle linee di alimentazione con un ponticello corto;
//   - con due o più dispositivi I2C si usano due colonne "bus": un filo dalla scheda alla colonna SDA
//     (e uno alla SCL), poi da lì un filo per ogni dispositivo.

import { getSelectedComponents, perCambio, idCatalogo } from './state.js';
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
// Schede con i connettori femmina (Uno): U = un decimo di pollice; misure della scheda in decimi (2.7" x 2.1")
const U = 16;
const UNO = { x: 20 + 3 * U, w: 27, h: 21 }; // a sinistra resta spazio per USB e presa di alimentazione
// I componenti che non entrano nella breadboard stanno sotto di essa, a questa altezza
const Y_FUORI = BB_Y + BB_H + 40;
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
// Colori dei fili dei cavi (servo: marrone, rosso, arancione)
const COLORI_CAVO = { gnd: '#6b3e1f', vcc: '#d6322b' };
const colore = (tipo) => COLORI[tipo] ?? VERDE;

// Crea un elemento SVG
function s(tag, attrs = {}, testo) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (testo !== undefined) e.textContent = testo;
  return e;
}

// Nome corto per il disegno: "BME280 (modulo)" -> "BME280"; le copie hanno il numero: "TCS34725 #2"
const nomeCorto = (c) => c.nome.split(' (')[0].replace(/ #\d+$/, '') + (c.numero ? ` #${c.numero}` : '');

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
  let evidenziato = null;     // id del filo evidenziato dall'elenco dei collegamenti
  let partiDeiFili = new Map(); // id del filo -> { elementi: [path e punte], pin: [pin della scheda, pin del componente] }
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
  // Il componente si può alimentare con la tensione v?
  function accettaTensione(c, v) {
    const { alim_min_v: min, alim_max_v: max } = c;
    return !((min != null && v < min) || (max > 0 && v > max));
  }
  const haVcc = (c) => pinsDi(c, dati).some((p) => p.tipo === 'vcc');

  // Tensione delle due linee +: in alto quella logica della scheda. In basso l'altra tensione (3.3 o 5 V)
  // se a qualche componente serve; altrimenti anche in basso la tensione logica, così i componenti
  // si possono mettere in tutte e due le metà della breadboard.
  function tensioniLinee(mcu, componenti) {
    const su = mcu?.logica_v ?? 3.3;
    const altra = su === 5 ? 3.3 : 5;
    const serveAltra = componenti.some((c) => haVcc(c) && !accettaTensione(c, su));
    return { su, giu: serveAltra ? altra : su };
  }

  // Metà preferita per un componente: quella con la linea + alla tensione giusta (null = vanno bene tutte e due)
  function metaPreferita(c, pins, linee) {
    if (!pins.some((p) => p.tipo === 'vcc') || linee.su === linee.giu) return null;
    return accettaTensione(c, linee.su) ? 'su' : 'giu';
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

  // Scheda accanto alla breadboard con i connettori femmina (Arduino Uno), vista dall'alto con l'USB a sinistra.
  // In pinout_schede.csv: fila alto/basso = connettore sul bordo in alto/in basso,
  // posizione = distanza dal bordo con l'USB in decimi di pollice (1 decimo = U unità SVG).
  function schedaConConnettori(mcu, righe) {
    const pins = pinsDi(mcu, dati);
    const x = UNO.x, y = BB_Y + (BB_H - UNO.h * U) / 2;
    const fisici = righe.map((r) => {
      const alto = r.fila === 'alto';
      const pos = {
        x: x + Number(r.posizione) * U, y: alto ? y + U : y + (UNO.h - 1) * U,
        lato: alto ? 'su' : 'giu', uscita: alto ? 'su' : 'giu', femmina: true,
      };
      const base = pins.find((p) => p.id === r.pin);
      return base ? { ...base, ...pos } : { finto: true, label: r.etichetta, ...pos };
    });
    return {
      c: mcu, mcu: true, inBreadboard: false, connettori: true,
      pins: fisici.filter((p) => !p.finto), finti: fisici.filter((p) => p.finto), tutti: fisici,
      x, y, w: UNO.w * U, h: UNO.h * U,
    };
  }

  // Scheda fuori dalla breadboard (a sinistra), con i pin in colonna (se manca in pinout_schede.csv)
  function schedaAccanto(mcu) {
    const pins = pinsDi(mcu, dati);
    const m = { c: mcu, pins, finti: [], mcu: true, inBreadboard: false, x: MCU.x, y: MCU.y, w: MCU.w, h: MCU.testa + pins.length * MCU.riga + 12 };
    pins.forEach((p, i) => Object.assign(p, { x: m.x + m.w, y: m.y + MCU.testa + MCU.riga * i + MCU.riga / 2 }));
    return m;
  }

  // Pin di un componente: quelli "nc" (da lasciare liberi) si disegnano ma non si possono collegare
  const separaNc = (pins) => ({ pins: pins.filter((p) => p.tipo !== 'nc'), finti: pins.filter((p) => p.tipo === 'nc') });

  function calcolaLayout(scelti) {
    const mcu = scelti.find((c) => c.categoria === 'microcontrollore');
    const linee = tensioniLinee(mcu, scelti.filter((c) => c !== mcu));
    const righePinout = mcu ? dati.pinoutSchede.filter((r) => r.id_scheda === mcu.id) : [];
    const conConnettori = righePinout.some((r) => r.fila === 'alto' || r.fila === 'basso');
    // la breadboard parte più a destra se a sinistra c'è una scheda che non ci entra
    impostaOrigine(!mcu || (righePinout.length && !conConnettori) ? 20 : conConnettori ? UNO.x + UNO.w * U + 40 : 240);

    const modelli = [];
    let libera = 2; // prima colonna libera per i componenti
    let scheda = null;
    if (mcu) {
      if (conConnettori) scheda = schedaConConnettori(mcu, righePinout);
      else if (righePinout.length) scheda = schedaSullaBreadboard(mcu, righePinout);
      else scheda = schedaAccanto(mcu);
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

    // Componenti sulla breadboard: una gamba per colonna, da sinistra a destra, una colonna vuota tra uno e l'altro.
    // montaggio (components.csv): vuoto = una fila di pin, canale = a cavallo del canale, fuori = sotto la breadboard
    const prossima = { su: libera, giu: libera };
    let xFuori = COL0 - P / 2; // i componenti fuori dalla breadboard si mettono in fila sotto di essa
    let altezzaFuori = 0;
    altri.forEach((c) => {
      const tutti = pinsDi(c, dati);
      const larghezzaNome = nomeCorto(c).length * 6.6 + 12;

      if (c.montaggio === 'fuori') {
        const m = componenteFuori(c, tutti, xFuori, larghezzaNome);
        modelli.push(m);
        xFuori += m.w + P * 1.5;
        altezzaFuori = Math.max(altezzaFuori, m.h);
        return;
      }

      if (c.montaggio === 'canale') {
        // prima metà dei pin nella riga e (in alto), seconda metà nella riga f (in basso)
        const meta = tutti.length / 2;
        const colonne = Math.max(meta, Math.ceil(larghezzaNome / P));
        const inizio = Math.max(prossima.su, prossima.giu);
        const prima = inizio + Math.floor((colonne - meta) / 2);
        tutti.forEach((p, i) => {
          const su = i < meta;
          Object.assign(p, { x: colX(prima + (su ? i : i - meta)), inBreadboard: true, etichettaFuori: true },
            su ? { meta: 'su', y: Y.e, arrivo: Y.a } : { meta: 'giu', y: Y.f, arrivo: Y.j });
        });
        modelli.push({ c, ...separaNc(tutti), mcu: false, canale: true, x: colX(inizio) - P / 2 + 2, w: colonne * P - 4 });
        prossima.su = prossima.giu = inizio + colonne + 1;
        return;
      }

      // Metà della breadboard: quella meno piena, così le due metà si riempiono in modo uniforme.
      // La metà con la linea + alla tensione giusta vale 3 colonne di vantaggio (altrimenti VCC arriva con un filo lungo).
      const preferita = metaPreferita(c, tutti, linee);
      const costo = (m) => prossima[m] + (preferita && m !== preferita ? 3 : 0);
      const meta = costo('su') <= costo('giu') ? 'su' : 'giu';
      const colonne = Math.max(tutti.length, Math.ceil(larghezzaNome / P));
      const inizio = prossima[meta];
      const prima = inizio + Math.floor((colonne - tutti.length) / 2);
      tutti.forEach((p, i) => {
        const x = colX(prima + i);
        // gamba nella riga b (in alto) o i (in basso); i fili arrivano nella riga a o j
        Object.assign(p, { x, meta, inBreadboard: true }, meta === 'su' ? { y: Y.b, arrivo: Y.a } : { y: Y.i, arrivo: Y.j });
      });
      modelli.push({ c, ...separaNc(tutti), mcu: false, meta, x: colX(inizio) - P / 2 + 2, w: colonne * P - 4 });
      prossima[meta] += colonne + 1;
    });

    const colonne = Math.max(30, prossima.su, prossima.giu) + 1;
    const larghezza = Math.max(COL0 + (colonne - 1) * P + 30, xFuori + 20);
    const altezzaMcu = scheda && !scheda.inBreadboard ? scheda.y + scheda.h : 0;
    const altezzaBb = altezzaFuori ? Y_FUORI + altezzaFuori : BB_Y + BB_H;
    return { mcu, scheda, linee, modelli, bus, colonne, larghezza, altezza: Math.max(altezzaBb, altezzaMcu) + 30 };
  }

  // Componente fuori dalla breadboard (connettore femmina, cavo o pin che non entrano): si mette sotto
  // la breadboard e si collega con i cavetti. I pin sono in fila sul connettore, in alto.
  // forma: servo, tastierino, striscia LED, display o scheda generica.
  function componenteFuori(c, tutti, x, larghezzaNome) {
    const id = idCatalogo(c);
    const forma = id.startsWith('servo') ? 'servo'
      : id.startsWith('keypad') ? 'tastierino'
      : id === 'ws2812b' ? 'striscia'
      : id.startsWith('lcd') ? 'display'
      : 'scheda';
    const minimi = { servo: 120, tastierino: id === 'keypad_4x4' ? 150 : 116, striscia: 170, display: 230, scheda: 120 };
    const altezze = { servo: 190, tastierino: 190, striscia: 110, display: 120, scheda: 100 };
    const w = Math.max(tutti.length * P + 16, larghezzaNome + 16, minimi[forma]);
    const prima = x + (w - tutti.length * P) / 2 + P / 2;
    tutti.forEach((p, i) => Object.assign(p, {
      x: prima + i * P, y: Y_FUORI + 10, arrivo: Y_FUORI + 10,
      meta: 'giu', lato: 'su', uscita: 'su', femmina: true, inBreadboard: false,
    }));
    return { c, ...separaNc(tutti), mcu: false, fuori: true, forma, x, y: Y_FUORI, w, h: altezze[forma] };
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
    if (m.connettori) return disegnaUno(m, g);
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

  // Scheda con i connettori femmina (Uno), vista dall'alto: USB e presa di alimentazione a sinistra,
  // connettori neri sui bordi in alto e in basso, chip ATmega328P al centro
  function disegnaUno(m, g) {
    const { x, y, w, h } = m;
    g.append(
      s('rect', { x, y, width: w, height: h, rx: 8, class: 'bb-pcb' }),
      s('rect', { x: x - 2.5 * U, y: y + 3 * U, width: 3.2 * U, height: 4.6 * U, rx: 2, class: 'bb-usb' }),
      s('rect', { x: x - 1.8 * U, y: y + 14 * U, width: 3.6 * U, height: 4.4 * U, rx: 3, class: 'bb-jack' }),
      s('rect', { x: x + 13 * U, y: y + 13 * U, width: 14 * U - U * 2.4, height: 2.6 * U, rx: 2, class: 'bb-chip' }),
      s('text', { x: x + w / 2 + 2 * U, y: y + 9 * U, 'text-anchor': 'middle', class: 'bb-titolo bb-titolo-pcb' }, nomeCorto(m.c)),
    );
    // Strisce nere dei connettori: una per ogni gruppo di pin vicini sulla stessa fila
    ['su', 'giu'].forEach((lato) => {
      const xs = m.tutti.filter((p) => p.lato === lato).map((p) => p.x).sort((a, b) => a - b);
      let inizio = xs[0];
      xs.forEach((px, i) => {
        if (i === xs.length - 1 || xs[i + 1] - px > U * 1.2) {
          const py = xs.length && m.tutti.find((p) => p.lato === lato).y;
          g.append(s('rect', { x: inizio - U / 2, y: py - U / 2, width: px - inizio + U, height: U, rx: 1, class: 'bb-connettore' }));
          inizio = xs[i + 1];
        }
      });
    });
    m.finti.forEach((p) => g.append(
      s('rect', { x: p.x - 3, y: p.y - 3, width: 6, height: 6, class: 'bb-foro-femmina' }),
      etichettaVerticale(p, p.label, 'bb-etichetta-pin bb-etichetta-finta bb-etichetta-pcb')
    ));
    return g;
  }

  function disegnaComponente(m) {
    const g = s('g', { 'data-cat': m.c.categoria, class: 'bb-comp' });
    if (m.fuori) disegnaFuori(m, g);
    else if (m.canale) {
      // a cavallo del canale: il corpo copre le righe e ed f
      const y1 = Y.e - 9, y2 = Y.f + 9;
      g.append(
        s('rect', { x: m.x, y: y1, width: m.w, height: y2 - y1, rx: 3, class: 'bb-corpo bb-corpo-ic' }),
        s('text', { x: m.x + m.w / 2, y: (y1 + y2) / 2 + 4, 'text-anchor': 'middle', class: 'bb-nome' }, nomeCorto(m.c))
      );
    } else {
      const su = m.meta === 'su';
      const y1 = su ? Y.b + 9 : Y.f - 13, y2 = su ? Y.e + 13 : Y.i - 9;
      g.append(
        s('rect', { x: m.x, y: y1, width: m.w, height: y2 - y1, rx: 4, class: 'bb-corpo' }),
        s('text', { x: m.x + m.w / 2, y: su ? y2 - 6 : y1 + 14, 'text-anchor': 'middle', class: 'bb-nome' }, nomeCorto(m.c))
      );
    }
    // Pin da lasciare liberi: disegnati in grigio, non si possono collegare
    m.finti.forEach((p) => g.append(
      p.femmina
        ? s('rect', { x: p.x - 4, y: p.y - 4, width: 8, height: 8, class: 'bb-foro-femmina' })
        : s('circle', { cx: p.x, cy: p.y, r: 5, class: 'bb-pin-finto' }),
      etichettaVerticale(p, p.label, 'bb-etichetta-pin bb-etichetta-finta')
    ));
    return g;
  }

  // Componente fuori dalla breadboard: connettore nero in alto (dove arrivano i cavetti) e forma realistica sotto
  function disegnaFuori(m, g) {
    const { x, y, w, h } = m;
    const n = m.pins.length + m.finti.length;
    const xc = x + w / 2;
    const conn = { x: xc - (n * P) / 2, w: n * P };
    const nome = (ty) => s('text', { x: xc, y: ty, 'text-anchor': 'middle', class: 'bb-nome' }, nomeCorto(m.c));

    if (m.forma === 'servo' || m.forma === 'striscia') {
      // spina femmina a 3 (o più) fili, poi il cavo, poi il corpo
      const yCorpo = y + 70;
      g.append(s('rect', { x: conn.x, y: y - 2, width: conn.w, height: 26, rx: 3, class: 'bb-spina' }));
      [...m.pins, ...m.finti].forEach((p, i) => {
        const xf = xc - (n - 1) * 3 + i * 6; // i fili si avvicinano entrando nel corpo
        g.append(s('path', { d: `M${p.x},${y + 24} C${p.x},${y + 50} ${xf},${y + 40} ${xf},${yCorpo}`, class: 'bb-cavo', stroke: COLORI_CAVO[p.tipo] ?? '#e07b1a' }));
      });
      if (m.forma === 'servo') {
        g.append(
          s('rect', { x: x + 4, y: yCorpo + 18, width: w - 8, height: 12, rx: 3, class: 'bb-servo' }), // alette
          s('rect', { x: x + 18, y: yCorpo, width: w - 36, height: h - 90, rx: 5, class: 'bb-servo' }),
          s('circle', { cx: xc + (w - 36) / 4, cy: yCorpo + 34, r: 14, class: 'bb-perno' }),
          s('rect', { x: xc + (w - 36) / 4 - 5, y: yCorpo + 8, width: 10, height: 52, rx: 5, class: 'bb-perno' }), // squadretta
          nome(yCorpo + h - 72)
        );
      } else {
        g.append(s('rect', { x, y: yCorpo, width: w, height: 22, rx: 3, class: 'bb-striscia' }));
        for (let i = 0; i < 5; i++) {
          const lx = x + 14 + i * ((w - 28) / 4);
          g.append(s('rect', { x: lx - 7, y: yCorpo + 4, width: 14, height: 14, rx: 2, class: 'bb-ws' }));
        }
        g.append(nome(yCorpo + 38));
      }
      return;
    }

    if (m.forma === 'tastierino') {
      // connettore femmina, piattina e tastiera a membrana
      const yTasti = y + 56;
      const colonne = idCatalogo(m.c) === 'keypad_4x4' ? 4 : 3;
      const tasti = colonne === 4 ? '123A456B789C*0#D' : '123456789*0#';
      g.append(
        s('rect', { x: conn.x, y: y - 2, width: conn.w, height: 20, rx: 2, class: 'bb-spina' }),
        s('rect', { x: conn.x + 4, y: y + 18, width: conn.w - 8, height: yTasti - y - 18, class: 'bb-piattina' }),
        s('rect', { x, y: yTasti, width: w, height: h - 56, rx: 6, class: 'bb-membrana' })
      );
      const lato = (w - 16) / colonne;
      [...tasti].forEach((t, i) => {
        const tx = x + 8 + (i % colonne) * lato, ty = yTasti + 8 + Math.floor(i / colonne) * 30;
        g.append(
          s('rect', { x: tx + 2, y: ty, width: lato - 4, height: 26, rx: 4, class: 'bb-tasto' }),
          s('text', { x: tx + lato / 2, y: ty + 17, 'text-anchor': 'middle', class: 'bb-nome bb-nome-chiaro' }, t)
        );
      });
      return;
    }

    // Schede (driver, moduli radio, LCD con modulo I2C): circuito stampato con i pin sul bordo in alto
    g.append(
      s('rect', { x, y: y - 10, width: w, height: h, rx: 5, class: m.forma === 'display' ? 'bb-pcb-verde' : 'bb-pcb-blu' }),
      s('rect', { x: conn.x, y: y - 2, width: conn.w, height: 24, rx: 2, class: 'bb-spina bb-spina-maschio' })
    );
    if (m.forma === 'display') {
      g.append(
        s('rect', { x: x + 12, y: y + 34, width: w - 24, height: h - 58, rx: 3, class: 'bb-schermo' }),
        s('text', { x: xc, y: y + 34 + (h - 58) / 2 + 4, 'text-anchor': 'middle', class: 'bb-nome bb-nome-schermo' }, nomeCorto(m.c))
      );
    } else {
      g.append(nome(y + h - 24));
    }
  }

  // Etichetta in verticale. Di solito sta dentro il corpo (sotto il pin se è in alto, sopra se è in basso);
  // per i componenti a cavallo del canale sta fuori, verso i fori liberi.
  function etichettaVerticale(p, testo, classe) {
    const giu = ((p.lato ?? p.meta) === 'su') !== Boolean(p.etichettaFuori);
    const ty = giu ? p.y + 14 : p.y - 14;
    // fuori dal corpo l'etichetta passa sopra i fori: un alone chiaro la rende leggibile
    if (p.etichettaFuori) classe += ' bb-alone';
    return s('text', { x: p.x, y: ty, class: classe, transform: `rotate(${giu ? 90 : -90} ${p.x} ${ty})`, dy: 3 }, testo);
  }

  // ---------- Fili ----------
  // Punto da cui parte un filo da un pin: il foro libero della colonna, o il pin stesso se la scheda è fuori
  // (uscita: da che parte esce il filo; per i connettori dell'Uno è 'su' o 'giu')
  const partenza = (p) => (p.inBreadboard
    ? { x: p.x, y: p.arrivo, uscita: p.meta }
    : { x: p.x, y: p.y, uscita: p.uscita ?? 'destra' });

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
    return ponte;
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
    const pontiLinee = new Map(); // linea -> filo dalla scheda alla linea (si evidenzia insieme ai fili che la usano)
    lineeUsate.forEach((a, linea) => pontiLinee.set(linea, disegnaPonteLinea(a, linea)));

    // 2. Bus I2C: i fili SDA (o SCL) che vanno allo stesso pin della scheda passano dalla colonna del bus
    const fori = {}; // gid del pin del componente -> foro del bus a cui arriva
    const pontiBus = {}; // gid del pin del componente -> filo dalla scheda alla colonna del bus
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
        gruppo.slice(0, 4).forEach((g, i) => { fori[g.f.comp] = { x, y: Y['bcde'[i]], uscita: 'su' }; pontiBus[g.f.comp] = ponte; });
      });
    }

    // 3. I fili veri (uno per collegamento, cliccabili)
    const accessori = accessoriDi(scelti, dati);
    partiDeiFili = new Map();
    fili.forEach(({ f, a, b, linea }) => {
      const n = svg.childNodes.length; // tutto quello che si disegna da qui fa parte di questo filo
      const arrivo = { x: b.x, y: b.arrivo, uscita: b.uscita ?? b.meta };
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
      const acc = accessori.find((r) => `${r.istanza}:${r.nome_pin}` === f.comp);
      if (acc && !linea) svg.append(disegnaAccessorio(b, acc.etichetta));
      const elementi = [...svg.childNodes].slice(n);
      const ponte = linea ? pontiLinee.get(linea) : pontiBus[f.comp];
      if (ponte) elementi.unshift(ponte);
      partiDeiFili.set(f.id, { elementi, pin: [a, b], filo });
    });

    // 4. Pin cliccabili (sopra tutto)
    tuttiPin.forEach((p) => {
      const g = s('g', { class: 'bb-pin', tabindex: 0, role: 'button', 'aria-label': `${p.modello.c.nome}, pin ${p.label}` });
      if (p.femmina) {
        // foro di un connettore femmina (Uno, spine dei componenti fuori dalla breadboard)
        g.append(
          s('rect', { x: p.x - 4, y: p.y - 4, width: 8, height: 8, class: 'bb-foro-femmina' }),
          s('circle', { cx: p.x, cy: p.y, r: 5, class: 'bb-gamba' }),
          etichettaVerticale(p, p.label, 'bb-etichetta-pin bb-etichetta-pcb')
        );
      } else if (!p.inBreadboard) {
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
    applicaEvidenza();
  }

  // ---------- Evidenziazione di un filo (clic su un collegamento nell'elenco) ----------
  // Il filo diventa spesso, con un alone arancione che pulsa; gli altri fili si sbiadiscono.
  function evidenzia(id) {
    evidenziato = evidenziato === id ? null : id; // secondo clic sullo stesso collegamento = spegne
    applicaEvidenza();
    const parti = partiDeiFili.get(evidenziato);
    if (!parti) return messaggio(messaggioBase(getSelectedComponents()));
    mostraFilo(parti.filo);
    const f = getCollegamenti().find((x) => x.id === evidenziato);
    messaggio(`${parti.pin[0].label} della scheda → ${parti.pin[1].modello.c.nome} ${parti.pin[1].label}. ${f?.messaggio ?? ''}`, f?.livello);
  }

  // Porta il filo in vista: la breadboard scorre in orizzontale; la pagina si sposta solo se il filo è fuori schermo
  function mostraFilo(filo) {
    const r = filo.getBoundingClientRect(), ra = area.getBoundingClientRect();
    area.scrollBy({ left: r.left + r.width / 2 - (ra.left + ra.width / 2), behavior: 'smooth' });
    if (r.bottom < 0 || r.top > window.innerHeight) filo.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function applicaEvidenza() {
    svg.querySelectorAll('.evidenziato').forEach((e) => e.classList.remove('evidenziato'));
    if (evidenziato && !partiDeiFili.has(evidenziato)) evidenziato = null; // il filo è stato rimosso
    svg.classList.toggle('con-evidenza', Boolean(evidenziato));
    elenco.querySelectorAll('li').forEach((li) => {
      const attivo = li.dataset.filo === evidenziato;
      li.classList.toggle('attivo', attivo);
      li.querySelector('.filo-testo')?.setAttribute('aria-pressed', String(attivo));
    });
    if (!evidenziato) return;
    const { elementi, pin } = partiDeiFili.get(evidenziato);
    // in primo piano: prima i tratti del filo, poi i suoi due pin (che restano cliccabili)
    elementi.forEach((e) => { e.classList.add('evidenziato'); svg.append(e); });
    pin.forEach((p) => { p.el.classList.add('evidenziato'); svg.append(p.el); });
  }

  // Piccola resistenza disegnata sul filo, vicino al foro d'arrivo
  function disegnaAccessorio(b, etichetta) {
    const su = (b.uscita ?? b.meta) === 'su';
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
        b.textContent = `${scelti.find((c) => c.id === r.istanza).nome} · ${r.nome_pin}: `;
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
      li.dataset.filo = f.id;
      const t = document.createElement('button'); // clic = evidenzia il filo sulla breadboard
      t.type = 'button';
      t.className = 'filo-testo';
      t.textContent = testo;
      t.title = 'Clicca per evidenziare il filo sulla breadboard';
      t.setAttribute('aria-pressed', 'false');
      t.addEventListener('click', () => evidenzia(f.id));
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
    else if (e.key === 'Escape' && evidenziato) evidenzia(evidenziato);
  });

  // A ogni cambio di componenti si tolgono i fili orfani, poi si ridisegna
  perCambio((scelti) => { if (!potaFili(new Set(scelti.map((c) => c.id)))) disegna(); });
  perCambioFili(() => { disegna(); });
  disegna();
}
