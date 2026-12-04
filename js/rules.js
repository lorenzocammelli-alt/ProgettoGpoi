// rules.js — Compatibilità tra un pin del microcontrollore (pm) e un pin di un componente (pc).
// Le regole di base arrivano da interface_rules.csv (tipo di pin del componente -> funzione richiesta
// al microcontrollore). Qui si aggiungono i controlli su stato del pin, tensioni e livelli logici.
// Restituisce { livello, messaggio }: 'ok' = corretto, 'avviso' = possibile ma da verificare, 'errore' = non ammesso.

import { dati } from './data.js';

const ok = (messaggio) => ({ livello: 'ok', messaggio });
const avviso = (messaggio) => ({ livello: 'avviso', messaggio });
const errore = (messaggio) => ({ livello: 'errore', messaggio });

// Funzioni richieste per un tipo di pin, lette da interface_rules.csv
// (es. "POWER_3V3|POWER_5V" -> ['POWER_3V3','POWER_5V']). null = tipo non presente nel CSV.
function funzioniRichieste(tipoPin) {
  const riga = dati.interfaceRules.find((r) => r.tipo_pin_componente === tipoPin);
  if (!riga) return null;
  return riga.funzione_mcu_richiesta.split('|').map((f) => f.trim()).filter(Boolean);
}

const aggiungiNota = (testo, nota) => (nota ? `${testo} Nota: ${nota}.` : testo);

export function valuta(pm, pc, mcu, comp) {
  const richieste = funzioniRichieste(pc.tipo);
  if (richieste === null) return avviso(`Il tipo di pin "${pc.tipo}" non è descritto in interface_rules.csv.`);

  // Pin del modulo da lasciare liberi (es. XDA dell'MPU6050): solo disegnati, mai collegati
  if (pc.tipo === 'nc') return errore(aggiungiNota(`${pc.label} va lasciato scollegato.`, pc.nota));

  // Pin vietati (es. flash dell'ESP32): mai collegabili
  if (pm.stato === 'vietato') {
    return errore(aggiungiNota(`${pm.label} non è utilizzabile.`, pm.nota));
  }

  // Pin passivi (es. AD0 dell'MPU6050): opzionali, di solito a VCC o GND
  if (pc.tipo === 'passivo') {
    return pm.tipo === 'gpio'
      ? avviso(`${pc.label} è un pin opzionale: di solito va a VCC o a GND. ${pc.nota ?? ''}`.trim())
      : ok(`${pc.label} collegato: ${pc.nota ?? 'pin opzionale'}.`);
  }

  // La scheda ha la funzione richiesta?
  const trovata = richieste.some((f) => pm.funzioni.includes(f));
  if (!trovata) return errore(messaggioMancante(pm, pc, richieste));

  // Alimentazione: tensione compatibile con il componente
  if (pc.tipo === 'vcc') {
    const v = pm.tensione;
    if ((comp.alim_min_v != null && v < comp.alim_min_v) || (comp.alim_max_v != null && v > comp.alim_max_v)) {
      const richiesta = comp.alim_min_v === comp.alim_max_v
        ? `${comp.alim_min_v} V`
        : `da ${comp.alim_min_v} a ${comp.alim_max_v} V`;
      return errore(`${comp.nome} richiede ${richiesta}, ma questo pin dà ${v} V.`);
    }
    return ok(`Alimentazione a ${v} V: compatibile.`);
  }
  if (pc.tipo === 'gnd') return ok('GND con GND: corretto.');

  // Da qui: pin di segnale. Si raccolgono gli avvisi.
  const avvisi = [];
  if (pm.stato === 'attenzione') avvisi.push(aggiungiNota(`${pm.label} va usato con cautela.`, pm.nota));
  if (pc.tipo === 'gpio_analog_in' && mcu.chip.startsWith('esp32') && pm.funzioni.some((f) => f.startsWith('ADC2_'))) {
    avvisi.push(`${pm.label} usa l'ADC2, che non funziona con il WiFi attivo: meglio un pin ADC1.`);
  }

  // Livelli logici: il segnale del componente non deve superare quello della scheda...
  const segnaleDelComponente = ['gpio_in', 'gpio_bidir', 'sda', 'scl', 'spi_miso'].includes(pc.tipo);
  if (segnaleDelComponente && comp.logica_v && mcu.logica_v && comp.logica_v > mcu.logica_v) {
    avvisi.push(`${pc.label} esce a ${comp.logica_v} V ma ${mcu.nome} lavora a ${mcu.logica_v} V: serve un partitore o un convertitore di livello.`);
  }
  // ...e la scheda non deve superare la tensione massima che il componente sopporta
  if (comp.alim_max_v > 0 && mcu.logica_v && mcu.logica_v > comp.alim_max_v) {
    avvisi.push(`${mcu.nome} lavora a ${mcu.logica_v} V ma ${comp.nome} regge al massimo ${comp.alim_max_v} V: serve un convertitore di livello.`);
  }

  if (avvisi.length) return avviso(avvisi.join(' '));
  return ok(`${pm.label} adatto a ${pc.label}.`);
}

// Messaggio d'errore chiaro quando il pin della scheda non ha la funzione richiesta
function messaggioMancante(pm, pc, richieste) {
  if (pc.tipo === 'gnd') return 'GND va collegato solo a un pin GND.';
  if (pc.tipo === 'vcc') return 'VCC va collegato a un pin di alimentazione.';
  if (pm.tipo !== 'gpio') return `${pc.label} va collegato a un pin dati, non a un pin di alimentazione.`;
  if (pm.funzioni.includes('GPIO_IN') && !richieste.includes('GPIO_IN')) {
    return `${pm.label} è solo input: ${pc.label} deve pilotare un'uscita.`;
  }
  return `${pc.label} richiede un pin con funzione ${richieste.join(' o ').replace(/_/g, ' ').replace(/(I2C|SPI|UART)\d /g, '$1 ')}.`;
}
