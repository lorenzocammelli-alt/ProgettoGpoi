// accessori.js — Resistenze e partitori necessari per i componenti scelti (da accessori.csv).
// Usato dalla breadboard (disegno e riquadro) e dall'esportazione.

// Colonna "quando": "sempre", "logica_alta" (il componente lavora a una tensione più alta della scheda)
// oppure "scheda_5v" (la scheda lavora a una tensione più alta del componente, es. Uno a 5 V con un modulo a 3.3 V)
// Ogni voce è una riga di accessori.csv più "istanza" = id del componente scelto (es. "tcs34725#2" per una copia).
export function accessoriDi(scelti, dati) {
  const mcu = scelti.find((c) => c.categoria === 'microcontrollore');
  const serve = (r, comp) => {
    if (r.quando === 'sempre') return true;
    if (!mcu || !comp.logica_v || !mcu.logica_v) return false;
    return r.quando === 'logica_alta' ? comp.logica_v > mcu.logica_v : mcu.logica_v > comp.logica_v;
  };
  return scelti.flatMap((comp) => dati.accessori
    .filter((r) => r.id_componente === (comp.catalogo ?? comp.id) && serve(r, comp))
    .map((r) => ({ ...r, istanza: comp.id })));
}
