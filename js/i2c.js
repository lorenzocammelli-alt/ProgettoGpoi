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
  if (dispositivi.length > 1 && !assegnabili(dispositivi.map(indirizzi))) {
    messaggi.push(`Non ci sono abbastanza indirizzi I2C diversi per ${dispositivi.map((c) => c.nome).join(', ')}: ` +
      'non possono stare tutti sullo stesso bus.');
    return messaggi;
  }
  // Coppie che possono avere lo stesso indirizzo: bisogna impostarne uno diverso
  for (let i = 0; i < dispositivi.length; i++) {
    for (let j = i + 1; j < dispositivi.length; j++) {
      const a = dispositivi[i], b = dispositivi[j];
      const comuni = indirizzi(a).filter((x) => indirizzi(b).includes(x));
      if (comuni.length) {
        messaggi.push(`${a.nome} e ${b.nome} possono avere lo stesso indirizzo I2C (${comuni.join(' o ')}): ` +
          "imposta indirizzi diversi (di solito con il pin SDO, AD0 o ADDR di uno dei due) e indicali nel programma.");
      }
    }
  }
  return messaggi;
}
