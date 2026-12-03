// main.js — Avvio del sito: carica i dati e collega i moduli.

import { dati, caricaDati } from './data.js';
import { indicizza, creaAutocompletamento, nomeCategoria } from './search.js';
import { avviaBreadboard } from './breadboard.js';
import {
  aggiungiComponente, rimuoviComponente, isSelezionato,
  getSelectedComponents, perCambio,
} from './state.js';

const input = document.getElementById('search-input');
const lista = document.getElementById('suggestions');
const elencoScelti = document.getElementById('selected-list');
const messaggioVuoto = document.getElementById('selected-empty');
const boxErrore = document.getElementById('data-error');
const stato = document.getElementById('status');

// Messaggio per gli screen reader
function annuncia(testo) {
  stato.textContent = testo;
}

// Disegna i "chip" dei componenti scelti (il microcontrollore va sempre per primo)
function disegnaScelti(scelti) {
  messaggioVuoto.hidden = scelti.length > 0;
  const ordinati = [...scelti].sort(
    (a, b) => (b.categoria === 'microcontrollore') - (a.categoria === 'microcontrollore')
  );

  elencoScelti.replaceChildren(
    ...ordinati.map((c) => {
      const li = document.createElement('li');
      li.className = 'chip cat';
      li.dataset.cat = c.categoria;

      const nome = document.createElement('span');
      nome.className = 'chip-nome';
      nome.textContent = c.nome;

      const cat = document.createElement('span');
      cat.className = 'chip-cat';
      cat.textContent = nomeCategoria(c.categoria);

      const rimuovi = document.createElement('button');
      rimuovi.type = 'button';
      rimuovi.textContent = '×';
      rimuovi.setAttribute('aria-label', `Rimuovi ${c.nome}`);
      rimuovi.addEventListener('click', () => {
        rimuoviComponente(c.id);
        annuncia(`${c.nome} rimosso`);
        input.focus();
      });

      li.append(nome, cat, rimuovi);
      return li;
    })
  );
}

// Cosa succede quando l'utente sceglie un suggerimento
function alScegliere(componente) {
  const { esito, precedente } = aggiungiComponente(componente);
  if (esito === 'duplicato') annuncia(`${componente.nome} è già nell'elenco`);
  else if (esito === 'sostituito') annuncia(`${componente.nome} sostituisce ${precedente.nome}`);
  else annuncia(`${componente.nome} aggiunto`);
}

function mostraErrori(errori) {
  boxErrore.replaceChildren();
  const titolo = document.createElement('strong');
  titolo.textContent = 'Non è stato possibile caricare tutti i dati.';
  const ul = document.createElement('ul');
  errori.forEach((e) => {
    const li = document.createElement('li');
    li.textContent = e;
    ul.append(li);
  });
  boxErrore.append(titolo, ul);
  boxErrore.hidden = false;
}

async function avvia() {
  perCambio(disegnaScelti);   // ridisegna l'elenco a ogni cambiamento
  disegnaScelti(getSelectedComponents());

  const errori = await caricaDati();
  if (errori.length) mostraErrori(errori);

  // La ricerca funziona se almeno components.csv è stato letto
  if (dati.components.length) {
    creaAutocompletamento({
      input,
      lista,
      indice: indicizza(dati.components),
      alScegliere,
      giaScelto: isSelezionato,
    });
    input.disabled = false;
    input.focus();
  }

  // Interfaccia grafica dei collegamenti (SVG in #breadboard-area)
  avviaBreadboard({ dati });

  // PUNTO DI ESTENSIONE: il motore automatico dei collegamenti potrà scrivere i fili con
  // setCollegamenti(calcolaCollegamenti(getSelectedComponents(), dati)); // da wires.js
  // I dati di pins, mcuCapabilities e interfaceRules sono già in `dati`.
}

avvia();
