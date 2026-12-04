// main.js — Avvio del sito: carica i dati e collega i moduli.

import { dati, caricaDati } from './data.js';
import { indicizza, creaAutocompletamento, nomeCategoria } from './search.js';
import { avviaBreadboard } from './breadboard.js';
import { calcolaCollegamenti } from './autoconnect.js';
import { setCollegamenti, getCollegamenti, perCambioFili } from './wires.js';
import { testoCollegamenti, scaricaTesto } from './export.js';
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
  const { esito, precedente, aggiunto } = aggiungiComponente(componente);
  if (esito === 'duplicato') annuncia(`${componente.nome} è già nell'elenco`);
  else if (esito === 'sostituito') annuncia(`${componente.nome} sostituisce ${precedente.nome}`);
  else annuncia(`${aggiunto.nome} aggiunto`); // per le copie: "... #2 aggiunto"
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

  // Pulsante "Collega automaticamente"
  bottoneAuto.addEventListener('click', collegaAutomaticamente);
  perCambio(aggiornaBottoneAuto);
  aggiornaBottoneAuto(getSelectedComponents());

  // Pulsanti "Esporta" e "Stampa": attivi solo se c'è almeno un collegamento
  const bottoneEsporta = document.getElementById('export-btn');
  const bottoneStampa = document.getElementById('print-btn');
  const aggiornaAzioni = () => {
    bottoneEsporta.disabled = bottoneStampa.disabled = getCollegamenti().length === 0;
  };
  perCambioFili(aggiornaAzioni);
  aggiornaAzioni();
  bottoneEsporta.addEventListener('click', () => {
    scaricaTesto(testoCollegamenti(getSelectedComponents(), getCollegamenti(), dati), 'collegamenti-breadboard.txt');
    annuncia('Elenco dei collegamenti scaricato');
  });
  bottoneStampa.addEventListener('click', () => window.print());
}

// ---------- Collegamento automatico ----------
const bottoneAuto = document.getElementById('auto-btn');
const esitoAuto = document.getElementById('auto-esito');

// Il pulsante serve solo con un microcontrollore e almeno un componente
function aggiornaBottoneAuto(scelti) {
  const haMcu = scelti.some((c) => c.categoria === 'microcontrollore');
  bottoneAuto.disabled = !dati.components.length || !haMcu || scelti.length < 2;
  esitoAuto.hidden = true; // l'esito vecchio non vale più se cambiano i componenti
}

function collegaAutomaticamente() {
  const scelti = getSelectedComponents();
  const problemi = [];
  const fili = calcolaCollegamenti(scelti, dati, problemi);
  setCollegamenti(fili);

  // Riassunto: quanti fili, quali avvisi, quali pin non si possono collegare
  const nome = (gid) => {
    const [id, pin] = gid.split(':');
    return `${scelti.find((c) => c.id === id)?.nome ?? id} · ${pin}`;
  };
  const avvisi = fili.filter((f) => f.livello === 'avviso').map((f) => `${nome(f.comp)}: ${f.messaggio}`);
  const righe = [...problemi, ...avvisi];

  esitoAuto.replaceChildren();
  const titolo = document.createElement('strong');
  titolo.textContent = `${fili.length} collegamenti creati.` +
    (problemi.length ? ' Alcuni pin non si possono collegare:' : avvisi.length ? ' Da controllare:' : '');
  esitoAuto.append(titolo);
  if (righe.length) {
    const ul = document.createElement('ul');
    righe.forEach((r) => {
      const li = document.createElement('li');
      li.textContent = r;
      ul.append(li);
    });
    esitoAuto.append(ul);
  }
  esitoAuto.dataset.livello = problemi.length ? 'errore' : avvisi.length ? 'avviso' : 'ok';
  esitoAuto.hidden = false;
  annuncia(titolo.textContent);
}

avvia();
