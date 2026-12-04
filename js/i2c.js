// i2c.js — Controllo degli indirizzi I2C dei componenti scelti.
// Tutti i dispositivi I2C stanno sugli stessi due fili (SDA e SCL): la scheda li distingue dall'indirizzo,
// quindi due dispositivi non possono avere lo stesso indirizzo. Gli indirizzi possibili sono nella colonna
// indirizzo_i2c di components.csv (alternative separate da "|", es. "0x76|0x77").

const indirizzi = (c) => (c.indirizzo_i2c ?? '').split('|').map((a) => a.trim()).filter(Boolean);

// Si può dare un indirizzo diverso a ogni dispositivo? (prova tutte le combinazioni: i dispositivi sono pochi)
function assegnabili(liste, usati = new Set(), i = 0) {
  if (i === liste.length) return true;
  return liste[i].some((a) => !usati.has(a) && assegnabili(liste, new Set([...usati, a]), i + 1));
}

// Ritorna un elenco di messaggi (vuoto se va tutto bene)
export function conflittiI2C(scelti) {
  const dispositivi = scelti.filter((c) => indirizzi(c).length);
  const messaggi = [];

  // 1. Troppi dispositivi uguali (es. due TCS34725, che hanno un solo indirizzo): non bastano gli indirizzi
  const gruppi = new Map(); // indirizzi possibili -> dispositivi che li hanno
  dispositivi.forEach((c) => {
    const chiave = indirizzi(c).join(' o ');
    gruppi.set(chiave, [...(gruppi.get(chiave) ?? []), c]);
  });
  const troppi = new Set();
  gruppi.forEach((gruppo, chiave) => {
    const quanti = chiave.split(' o ').length;
    if (gruppo.length <= quanti) return;
    gruppo.forEach((c) => troppi.add(c));
    messaggi.push(`${gruppo.map((c) => c.nome).join(', ')}: ${quanti === 1 ? "c'è un solo indirizzo possibile" : `ci sono solo ${quanti} indirizzi possibili`} ` +
      `(${chiave}), quindi non possono stare tutti sullo stesso bus I2C. Usa un multiplexer I2C TCA9548A (un canale per ogni dispositivo); ` +
      "per i sensori ToF VL53 puoi anche cambiare indirizzo all'avvio usando il pin XSHUT.");
  });

  // 2. Dispositivi diversi che insieme non trovano indirizzi diversi
  const resto = dispositivi.filter((c) => !troppi.has(c));
  if (!troppi.size && resto.length > 1 && !assegnabili(resto.map(indirizzi))) {
    messaggi.push(`Non ci sono abbastanza indirizzi I2C diversi per ${resto.map((c) => c.nome).join(', ')}: ` +
      'non possono stare tutti sullo stesso bus. Usa un multiplexer I2C TCA9548A.');
    return messaggi;
  }

  // 3. Coppie che possono avere lo stesso indirizzo: bisogna impostarne uno diverso
  for (let i = 0; i < resto.length; i++) {
    for (let j = i + 1; j < resto.length; j++) {
      const a = resto[i], b = resto[j];
      const comuni = indirizzi(a).filter((x) => indirizzi(b).includes(x));
      if (comuni.length) {
        messaggi.push(`${a.nome} e ${b.nome} possono avere lo stesso indirizzo I2C (${comuni.join(' o ')}): ` +
          "imposta indirizzi diversi (di solito con il pin SDO, AD0 o ADDR, oppure A0-A2 sugli espansori) e indicali nel programma.");
      }
    }
  }
  return messaggi;
}
