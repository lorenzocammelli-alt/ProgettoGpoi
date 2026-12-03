// accessori.js — Resistenze e partitori necessari per i componenti scelti (da accessori.csv).
// Usato dalla breadboard (disegno e riquadro) e dall'esportazione.

// Colonna "quando": "sempre", "logica_alta" (il componente lavora a una tensione più alta della scheda)
// oppure "scheda_5v" (la scheda lavora a una tensione più alta del componente, es. Uno a 5 V con un modulo a 3.3 V)
export function accessoriDi(scelti, dati) {
  const mcu = scelti.find((c) => c.categoria === 'microcontrollore');
  const ids = new Set(scelti.map((c) => c.id));
  return dati.accessori.filter((r) => {
    if (!ids.has(r.id_componente)) return false;
    if (r.quando === 'sempre') return true;
    const comp = scelti.find((c) => c.id === r.id_componente);
    if (!mcu || !comp.logica_v || !mcu.logica_v) return false;
    return r.quando === 'logica_alta' ? comp.logica_v > mcu.logica_v : mcu.logica_v > comp.logica_v;
  });
}
