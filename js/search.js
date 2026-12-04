// search.js — Ricerca con autocompletamento.
// Due parti: (1) funzioni pure di ricerca, (2) gestione del menu dei suggerimenti.

// ---------- 1. Ricerca ----------

// Minuscolo, senza accenti, senza spazi ai lati: "Relè " -> "rele"
export function normalizza(testo) {
  return String(testo ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

// Prepara una volta sola le versioni normalizzate dei campi, per essere veloci a ogni tasto.
export function indicizza(componenti) {
  return componenti.map((c) => ({
    componente: c,
    nome: normalizza(c.nome),
    id: normalizza(c.id),
    categoria: normalizza(c.categoria),
    chip: normalizza(c.chip),
  }));
}

// Livello di corrispondenza (0 = migliore). null = nessuna corrispondenza.
function livello(q, v) {
  if (v.nome.startsWith(q)) return 0;                                         // il nome inizia così
  if (v.nome.split(/[^a-z0-9]+/).some((parola) => parola.startsWith(q))) return 1; // una parola inizia così
  if (v.id.includes(q) || v.categoria.includes(q) || v.chip.includes(q)) return 2; // id, categoria o chip
  if (v.nome.includes(q)) return 3;                                           // il nome lo contiene
  return null;
}

// Restituisce al massimo `max` componenti, ordinati per rilevanza.
export function cerca(testo, indice, max = 8) {
  const q = normalizza(testo);
  if (!q) return [];
  const trovati = [];
  for (const voce of indice) {
    const l = livello(q, voce);
    if (l !== null) trovati.push({ l, voce });
  }
  trovati.sort((a, b) => a.l - b.l || a.voce.nome.localeCompare(b.voce.nome, 'it'));
  return trovati.slice(0, max).map((t) => t.voce.componente);
}

// ---------- 2. Menu dei suggerimenti ----------

const NOMI_CATEGORIA = {
  microcontrollore: 'Microcontrollore',
  sensore: 'Sensore',
  display: 'Display',
  attuatore: 'Attuatore',
  input: 'Input',
  modulo: 'Modulo',
};
export const nomeCategoria = (cat) => NOMI_CATEGORIA[cat] ?? cat;

// Collega input e lista. `alScegliere(componente)` viene chiamata alla scelta.
// `giaScelto(id)` serve solo a segnare i componenti già nell'elenco.
export function creaAutocompletamento({ input, lista, indice, alScegliere, giaScelto = () => false }) {
  let risultati = [];
  let attivo = -1;

  function apri() {
    lista.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  }

  function chiudi() {
    lista.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    attivo = -1;
  }

  // Evidenzia la voce attiva (per tastiera) e lo comunica agli screen reader
  function impostaAttivo(i) {
    attivo = i;
    [...lista.children].forEach((li, k) => li.setAttribute('aria-selected', String(k === i)));
    if (i >= 0) {
      input.setAttribute('aria-activedescendant', `sugg-${i}`);
      lista.children[i].scrollIntoView({ block: 'nearest' });
    } else {
      input.removeAttribute('aria-activedescendant');
    }
  }

  function disegna() {
    lista.replaceChildren();
    risultati.forEach((c, i) => {
      const li = document.createElement('li');
      li.id = `sugg-${i}`;
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', 'false');

      const nome = document.createElement('span');
      nome.className = 'sugg-nome';
      nome.textContent = c.nome;

      const extra = document.createElement('span');
      extra.className = 'sugg-extra cat';
      extra.dataset.cat = c.categoria;
      // un sensore già scelto si può aggiungere di nuovo (diventa "#2"); il microcontrollore no
      const gia = giaScelto(c.id) ? (c.categoria === 'microcontrollore' ? ' · già aggiunto' : ' · già aggiunto: invio per aggiungerne un altro') : '';
      extra.textContent = nomeCategoria(c.categoria) + gia;

      li.append(nome, extra);
      // mousedown (non click) evita che l'input perda il focus prima della scelta
      li.addEventListener('mousedown', (e) => { e.preventDefault(); scegli(i); });
      li.addEventListener('mousemove', () => { if (attivo !== i) impostaAttivo(i); });
      lista.append(li);
    });
  }

  function aggiorna() {
    risultati = cerca(input.value, indice, 8);
    if (risultati.length === 0) { chiudi(); return; }
    disegna();
    apri();
    impostaAttivo(0); // il primo risultato è già pronto per Invio
  }

  function scegli(i) {
    const c = risultati[i];
    if (!c) return;
    alScegliere(c);
    input.value = '';
    chiudi();
    input.focus();
  }

  input.addEventListener('input', aggiorna);
  input.addEventListener('focus', () => { if (input.value.trim()) aggiorna(); });
  input.addEventListener('blur', chiudi);

  input.addEventListener('keydown', (e) => {
    const aperto = !lista.hidden;
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        if (!aperto) aggiorna();
        else impostaAttivo((attivo + 1) % risultati.length);
        break;
      case 'ArrowUp':
        e.preventDefault();
        if (aperto) impostaAttivo((attivo - 1 + risultati.length) % risultati.length);
        break;
      case 'Enter':
        if (aperto && attivo >= 0) { e.preventDefault(); scegli(attivo); }
        break;
      case 'Escape':
        if (aperto) { e.preventDefault(); chiudi(); }
        break;
    }
  });
}
