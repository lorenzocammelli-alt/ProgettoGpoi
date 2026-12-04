// state.js — Componenti scelti dall'utente.
// Qui NON c'è grafica: gli altri moduli (elenco, motore dei collegamenti,
// breadboard) leggono lo stato con getSelectedComponents() e ascoltano perCambio().

const selezionati = [];
const eventi = new EventTarget();

function notifica() {
  eventi.dispatchEvent(new CustomEvent('cambio', { detail: getSelectedComponents() }));
}

// Elenco dei componenti scelti (copia: modificarla non altera lo stato).
export function getSelectedComponents() {
  return [...selezionati];
}

// Il microcontrollore scelto, oppure undefined.
export function getMicrocontrollore() {
  return selezionati.find((c) => c.categoria === 'microcontrollore');
}

export function isSelezionato(id) {
  return selezionati.some((c) => c.id === id);
}

// Id del componente nel catalogo (components.csv). Per le copie (es. il secondo TCS34725) è diverso da c.id.
export const idCatalogo = (c) => c.catalogo ?? c.id;

// Copia numerata di un componente già scelto: il secondo TCS34725 diventa
// { id: "tcs34725#2", catalogo: "tcs34725", numero: 2, nome: "... #2" }. I suoi pin si leggono dal catalogo.
function nuovaCopia(componente) {
  const copie = selezionati.filter((c) => idCatalogo(c) === componente.id);
  const numero = Math.max(...copie.map((c) => c.numero ?? 1)) + 1;
  return { ...componente, id: `${componente.id}#${numero}`, catalogo: componente.id, numero, nome: `${componente.nome} #${numero}` };
}

// Aggiunge un componente. Ritorna { esito: 'aggiunto' | 'sostituito' | 'duplicato', precedente?, aggiunto }
// Lo stesso sensore (o modulo) si può aggiungere più volte; il microcontrollore no.
export function aggiungiComponente(componente) {
  if (isSelezionato(componente.id)) {
    if (componente.categoria === 'microcontrollore') return { esito: 'duplicato' };
    componente = nuovaCopia(componente);
  }

  // Un solo microcontrollore alla volta: il nuovo sostituisce il vecchio
  if (componente.categoria === 'microcontrollore') {
    const i = selezionati.findIndex((c) => c.categoria === 'microcontrollore');
    if (i >= 0) {
      const precedente = selezionati[i];
      selezionati[i] = componente;
      notifica();
      return { esito: 'sostituito', precedente };
    }
  }

  selezionati.push(componente);
  notifica();
  return { esito: 'aggiunto', aggiunto: componente };
}

export function rimuoviComponente(id) {
  const i = selezionati.findIndex((c) => c.id === id);
  if (i < 0) return;
  selezionati.splice(i, 1);
  notifica();
}

// Registra una funzione chiamata a ogni cambiamento, con l'elenco aggiornato.
export function perCambio(callback) {
  eventi.addEventListener('cambio', (e) => callback(e.detail));
}
