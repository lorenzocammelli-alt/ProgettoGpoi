// wires.js — Elenco dei collegamenti (fili). Nessuna grafica.
// Un filo: { id, mcu: "esp32_devkit:3V3", comp: "bme280:VCC", livello, messaggio }
// Il motore automatico dei collegamenti potrà chiamare setCollegamenti([...]).

let fili = [];
let contatore = 0;
const eventi = new EventTarget();
const notifica = () => eventi.dispatchEvent(new Event('cambio'));

export const getCollegamenti = () => [...fili];

export function aggiungiFilo({ mcu, comp, livello, messaggio }) {
  fili.push({ id: `filo${++contatore}`, mcu, comp, livello, messaggio });
  notifica();
}

export function rimuoviFilo(id) {
  fili = fili.filter((f) => f.id !== id);
  notifica();
}

// Sostituisce tutti i collegamenti (utile per il motore automatico)
export function setCollegamenti(lista) {
  fili = lista.map((f) => ({ id: `filo${++contatore}`, ...f }));
  notifica();
}

// Toglie i fili collegati a componenti non più presenti. Ritorna true se ha cambiato qualcosa.
export function potaFili(idPresenti) {
  const prima = fili.length;
  fili = fili.filter((f) => idPresenti.has(f.mcu.split(':')[0]) && idPresenti.has(f.comp.split(':')[0]));
  if (fili.length === prima) return false;
  notifica();
  return true;
}

export const perCambioFili = (cb) => eventi.addEventListener('cambio', cb);
