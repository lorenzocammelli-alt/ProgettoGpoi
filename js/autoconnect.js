// autoconnect.js — Collegamento automatico dei componenti alla scheda.
// calcolaCollegamenti(scelti, dati, problemi) restituisce l'elenco dei fili nel formato di wires.js:
//   { mcu: "esp32_devkit:21", comp: "bme280:SDA", livello, messaggio }
// I pin per cui non esiste nessuna soluzione vengono aggiunti a `problemi` (array di testi), senza inventare fili.
//
// Regole:
//   - GND e alimentazione si possono condividere (sulla breadboard passano dalle righe + e -).
//   - SDA e SCL: tutti i dispositivi I2C usano gli stessi due pin della scheda.
//   - Ogni altro segnale usa un pin della scheda tutto suo.
//   - Si sceglie il primo pin che valuta() accetta con livello "ok"; se non c'è, un "avviso"; mai un "errore".
//
// I pin si assegnano in più passate, dai più "difficili" ai più liberi, così i pin rari
// (I2C, PWM, ADC) non vengono occupati da segnali che potrebbero andare ovunque.

import { pinsDi } from './pins.js';
import { valuta } from './rules.js';

const PASSATE = [
  ['gnd', 'vcc'],
  ['sda', 'scl', 'spi_mosi', 'spi_miso', 'spi_sck'],
  ['gpio_pwm', 'gpio_analog_in'],
  ['spi_cs', 'gpio_out', 'gpio_bidir', 'gpio_in'],
];

// Pin che più componenti possono usare insieme
const CONDIVISI = ['gnd', 'vcc', 'sda', 'scl', 'spi_mosi', 'spi_miso', 'spi_sck'];
// Bus (I2C e SPI): tutti i dispositivi devono usare gli stessi pin della scheda
const BUS = ['sda', 'scl', 'spi_mosi', 'spi_miso', 'spi_sck'];

// A parità di livello si preferiscono i pin "ok", poi quelli solo input, per ultimi quelli "attenzione"
const PESO_STATO = { ok: 0, input_only: 1, attenzione: 2 };

export function calcolaCollegamenti(scelti, dati, problemi = []) {
  const mcu = scelti.find((c) => c.categoria === 'microcontrollore');
  if (!mcu) {
    problemi.push('Aggiungi un microcontrollore prima di collegare.');
    return [];
  }
  const pinScheda = pinsDi(mcu, dati);
  const componenti = scelti.filter((c) => c !== mcu);
  const occupati = new Map(); // id pin della scheda -> tipo di segnale (per i pin non condivisibili: "componente:pin")
  const fili = [];

  for (const tipi of PASSATE) {
    for (const comp of componenti) {
      for (const pc of pinsDi(comp, dati).filter((p) => tipi.includes(p.tipo))) {
        const filo = scegliPin(pc, comp, mcu, pinScheda, occupati);
        if (filo) fili.push(filo);
        else problemi.push(`${comp.nome}: nessun pin della scheda adatto per ${pc.label}.`);
      }
    }
  }
  return fili;
}

function scegliPin(pc, comp, mcu, pinScheda, occupati) {
  const condiviso = CONDIVISI.includes(pc.tipo);
  const candidati = pinScheda
    // un pin già occupato si può riusare solo per lo stesso tipo di segnale condivisibile (GND, VCC, SDA, SCL)
    .filter((pm) => !occupati.has(pm.id) || (condiviso && occupati.get(pm.id) === pc.tipo))
    .map((pm) => ({ pm, esito: valuta(pm, pc, mcu, comp) }))
    .filter(({ esito }) => esito.livello !== 'errore');

  if (!candidati.length) return null;

  const punteggio = ({ pm, esito }) =>
    (esito.livello === 'ok' ? 0 : 100) +
    (BUS.includes(pc.tipo) && !occupati.has(pm.id) ? 10 : 0) + // I2C e SPI: meglio riusare i pin già scelti
    preferenzaTensione(pc, pm, mcu) +
    (PESO_STATO[pm.stato] ?? 3);
  // sort è stabile: a parità di punteggio vale l'ordine del CSV
  const { pm, esito } = [...candidati].sort((a, b) => punteggio(a) - punteggio(b))[0];

  occupati.set(pm.id, condiviso ? pc.tipo : `${comp.id}:${pc.id}`);
  return { mcu: `${mcu.id}:${pm.id}`, comp: `${comp.id}:${pc.id}`, livello: esito.livello, messaggio: esito.messaggio };
}

// Alimentazione: se il componente accetta più tensioni, meglio quella logica della scheda
function preferenzaTensione(pc, pm, mcu) {
  if (pc.tipo !== 'vcc') return 0;
  return pm.tensione === mcu.logica_v ? 0 : 5;
}
