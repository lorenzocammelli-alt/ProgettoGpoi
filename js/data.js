// data.js — Caricamento dei CSV (una sola volta, all'avvio).
// I dati restano in memoria nell'oggetto `dati`, gli altri moduli li leggono da qui.

// Percorsi dei file: per aggiungere un nuovo CSV basta aggiungere una riga.
const FILE_CSV = {
  components: 'data/components.csv',
  pins: 'data/pins.csv',
  mcuCapabilities: 'data/mcu_capabilities.csv',
  interfaceRules: 'data/interface_rules.csv',
  accessori: 'data/accessori.csv',
  pinoutSchede: 'data/pinout_schede.csv',
};

// Stato condiviso dei dati: tutti i CSV vengono letti da qui.
export const dati = {
  components: [],
  pins: [],
  mcuCapabilities: [],
  interfaceRules: [],
  accessori: [],
  pinoutSchede: [],
};

// Legge un CSV e lo trasforma in un array di oggetti (una riga = un oggetto).
async function leggiCsv(percorso) {
  let risposta;
  try {
    risposta = await fetch(percorso);
  } catch {
    throw new Error(`Impossibile leggere ${percorso}. Hai avviato la pagina da un server locale?`);
  }
  if (!risposta.ok) {
    throw new Error(`Il file ${percorso} non è stato trovato (errore ${risposta.status}).`);
  }
  const testo = await risposta.text();
  const esito = Papa.parse(testo, {
    header: true,
    skipEmptyLines: true,
    transformHeader: (h) => h.trim(),
  });
  // Pulisce gli spazi attorno a ogni valore
  return esito.data.map((riga) =>
    Object.fromEntries(Object.entries(riga).map(([k, v]) => [k, String(v ?? '').trim()]))
  );
}

// Converte "3.3" in 3.3 e il testo vuoto in null.
function numeroOppureNull(valore) {
  const n = parseFloat(valore);
  return Number.isNaN(n) ? null : n;
}

// Controlla che i CSV siano coerenti tra loro. Ritorna la lista dei problemi.
function controllaCoerenza() {
  const problemi = [];
  const idComponenti = new Set(dati.components.map((c) => c.id));
  const chipConPin = new Set(dati.mcuCapabilities.map((r) => r.chip));
  const tipiNelleRegole = new Set(dati.interfaceRules.map((r) => r.tipo_pin_componente));

  // pins.csv: ogni riga deve riferirsi a un componente esistente e a un tipo previsto dalle regole
  dati.pins.forEach((r) => {
    if (!idComponenti.has(r.id_componente)) problemi.push(`pins.csv: il componente "${r.id_componente}" non esiste in components.csv.`);
    if (!tipiNelleRegole.has(r.tipo)) problemi.push(`pins.csv: il tipo "${r.tipo}" (${r.id_componente}.${r.nome_pin}) manca in interface_rules.csv.`);
  });
  // Ogni microcontrollore deve avere i suoi pin; ogni altro componente deve avere dei pin
  const conPin = new Set(dati.pins.map((r) => r.id_componente));
  dati.components.forEach((c) => {
    if (c.categoria === 'microcontrollore') {
      if (!chipConPin.has(c.chip)) problemi.push(`mcu_capabilities.csv: nessun pin per il chip "${c.chip}" (${c.nome}).`);
    } else if (!conPin.has(c.id)) {
      problemi.push(`pins.csv: nessun pin per il componente "${c.id}".`);
    }
  });
  // accessori.csv: ogni riga deve riferirsi a un pin esistente in pins.csv
  const pinEsistenti = new Set(dati.pins.map((r) => `${r.id_componente}:${r.nome_pin}`));
  dati.accessori.forEach((r) => {
    if (!pinEsistenti.has(`${r.id_componente}:${r.nome_pin}`)) problemi.push(`accessori.csv: il pin "${r.id_componente}.${r.nome_pin}" non esiste in pins.csv.`);
    if (!['sempre', 'logica_alta', 'scheda_5v'].includes(r.quando)) problemi.push(`accessori.csv: valore "${r.quando}" non valido nella colonna quando (sempre, logica_alta o scheda_5v).`);
  });
  // pinout_schede.csv: scheda esistente, pin esistente in mcu_capabilities.csv, fila della breadboard valida
  dati.pinoutSchede.forEach((r) => {
    const scheda = dati.components.find((c) => c.id === r.id_scheda);
    if (!scheda) return problemi.push(`pinout_schede.csv: la scheda "${r.id_scheda}" non esiste in components.csv.`);
    if (r.pin && !dati.mcuCapabilities.some((m) => m.chip === scheda.chip && m.pin === r.pin)) {
      problemi.push(`pinout_schede.csv: il pin "${r.pin}" di ${r.id_scheda} non esiste in mcu_capabilities.csv.`);
    }
    // b-i = righe della breadboard; alto/basso = connettori di una scheda che sta accanto (Uno)
    const valida = ['alto', 'basso'].includes(r.fila) || (r.fila.length === 1 && 'bcdefghi'.includes(r.fila));
    if (!valida) problemi.push(`pinout_schede.csv: fila "${r.fila}" non valida (da b a i, oppure alto o basso).`);
  });
  // components.csv: montaggio vuoto (una fila sulla breadboard), canale o fuori
  dati.components.forEach((c) => {
    if (!['', 'canale', 'fuori'].includes(c.montaggio ?? '')) problemi.push(`components.csv: montaggio "${c.montaggio}" non valido per ${c.id} (vuoto, canale o fuori).`);
  });
  return problemi;
}

// Carica tutti i CSV. Ritorna la lista degli errori (vuota se è andato tutto bene).
export async function caricaDati() {
  if (typeof Papa === 'undefined') {
    return ['La libreria PapaParse non è stata caricata (controlla la connessione a Internet).'];
  }

  const errori = [];
  await Promise.all(
    Object.entries(FILE_CSV).map(async ([chiave, percorso]) => {
      try {
        dati[chiave] = await leggiCsv(percorso);
      } catch (e) {
        errori.push(e.message);
      }
    })
  );

  // I campi numerici di components.csv diventano numeri
  dati.components = dati.components.map((c) => ({
    ...c,
    alim_min_v: numeroOppureNull(c.alim_min_v),
    alim_max_v: numeroOppureNull(c.alim_max_v),
    logica_v: numeroOppureNull(c.logica_v),
  }));

  // Se i file si sono letti, verifica anche che siano coerenti tra loro
  if (!errori.length) errori.push(...controllaCoerenza());

  return errori;
}
