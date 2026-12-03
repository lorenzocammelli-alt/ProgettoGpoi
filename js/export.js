// export.js — Testo con l'elenco dei collegamenti, da scaricare come file .txt.

import { accessoriDi } from './accessori.js';
import { etichettaMcu } from './pins.js';
import { conflittiI2C } from './i2c.js';

const SEGNO = { ok: '✓', avviso: '!', errore: '✗' };

export function testoCollegamenti(scelti, fili, dati) {
  const nomeDi = (id) => scelti.find((c) => c.id === id)?.nome ?? id;
  const mcu = scelti.find((c) => c.categoria === 'microcontrollore');
  const righe = ['BreadboardHelper - elenco dei collegamenti', ''];

  righe.push('Componenti:');
  scelti.forEach((c) => righe.push(`  - ${c.nome} (${c.categoria})`));
  righe.push('');

  righe.push('Collegamenti (scheda -> componente):');
  if (!fili.length) righe.push('  nessuno');
  fili.forEach((f) => {
    const [, pinScheda] = f.mcu.split(':');
    const [idComp, pinComp] = f.comp.split(':');
    righe.push(`  ${SEGNO[f.livello] ?? ' '} ${etichettaMcu(mcu?.chip, pinScheda)} -> ${nomeDi(idComp)} ${pinComp}`);
    if (f.livello === 'avviso') righe.push(`      Attenzione: ${f.messaggio}`);
  });
  righe.push('');

  const accessori = accessoriDi(scelti, dati);
  if (accessori.length) {
    righe.push('Componenti aggiuntivi:');
    accessori.forEach((r) => righe.push(`  - ${nomeDi(r.id_componente)} ${r.nome_pin}: ${r.spiegazione}`));
    righe.push('');
  }
  const conflitti = conflittiI2C(scelti);
  if (conflitti.length) {
    righe.push('Indirizzi I2C:');
    conflitti.forEach((m) => righe.push(`  - ${m}`));
    righe.push('');
  }
  righe.push('Legenda: ✓ corretto, ! da controllare.');
  return righe.join('\n');
}

// Fa scaricare il testo come file
export function scaricaTesto(testo, nomeFile) {
  const url = URL.createObjectURL(new Blob([testo], { type: 'text/plain;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = nomeFile;
  a.click();
  URL.revokeObjectURL(url);
}
