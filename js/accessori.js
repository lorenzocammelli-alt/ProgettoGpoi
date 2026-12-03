// accessori.js — Resistenze e partitori necessari per i componenti scelti (da accessori.csv).
// Usato dalla breadboard (disegno e riquadro) e dall'esportazione.

// Colonna "quando": "sempre" oppure "logica_alta" (solo se il componente lavora a una tensione più alta della scheda)
export function accessoriDi(scelti, dati) {
  const mcu = scelti.find((c) => c.categoria === 'microcontrollore');
  const ids = new Set(scelti.map((c) => c.id));
  return dati.accessori.filter((r) => {
    if (!ids.has(r.id_componente)) return false;
    if (r.quando !== 'logica_alta') return true;
    const comp = scelti.find((c) => c.id === r.id_componente);
    return Boolean(mcu && comp.logica_v && mcu.logica_v && comp.logica_v > mcu.logica_v);
  });
}
