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

// Aggiunge un componente. Ritorna { esito: 'aggiunto' | 'sostituito' | 'duplicato', precedente? }
export function aggiungiComponente(componente) {
  if (isSelezionato(componente.id)) return { esito: 'duplicato' };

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
  return { esito: 'aggiunto' };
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
