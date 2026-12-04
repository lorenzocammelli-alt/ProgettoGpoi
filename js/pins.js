// pins.js — Costruisce l'elenco dei pin di un componente a partire dai CSV.
//   - Microcontrollori: pin letti da mcu_capabilities.csv (si collega con components.csv tramite la colonna "chip").
//   - Altri componenti: pin letti da pins.csv (si collega con components.csv tramite "id_componente").
//
// Formato di un pin: { id, label, tipo, tensione, funzioni[], stato, nota }
//   tipo MCU:         'vcc' | 'gnd' | 'gpio'
//   tipo componente:  'vcc' | 'gnd' | 'sda' | 'scl' | 'gpio_in' | 'gpio_out' | 'gpio_bidir' |
//                     'gpio_pwm' | 'gpio_analog_in' | 'passivo' | 'spi_mosi' | 'spi_miso' | 'spi_sck' | 'spi_cs'

// Nome mostrato sulla breadboard: sulle schede i pin numerici diventano GPIO21, D13...
export function etichettaMcu(chip, pin) {
  if (!/^\d+$/.test(pin)) return pin;          // 3V3, GND, A4, GP16...
  return ['uno', 'nano', 'nanoevery', 'leonardo'].includes(chip) ? `D${pin}` : `GPIO${pin}`;
}

function pinMcu(c, dati) {
  // Se la scheda ha la disposizione dei pin (pinout_schede.csv), si usano solo i pin che ci sono davvero
  const presenti = new Set(dati.pinoutSchede.filter((r) => r.id_scheda === c.id && r.pin).map((r) => r.pin));
  const pin = dati.mcuCapabilities
    .filter((r) => r.chip === c.chip && (presenti.size === 0 || presenti.has(r.pin)))
    .map((r) => {
      const funzioni = r.funzioni.split(';').map((f) => f.trim()).filter(Boolean);
      const tensione = funzioni.includes('POWER_3V3') ? 3.3 : funzioni.includes('POWER_5V') ? 5 : null;
      const tipo = tensione !== null ? 'vcc' : funzioni.includes('GND') ? 'gnd' : 'gpio';
      return { id: r.pin, label: etichettaMcu(c.chip, r.pin), tipo, tensione, funzioni, stato: r.stato, nota: r.note };
    });

  // Alimentazione e GND in cima, poi i GPIO nell'ordine del CSV
  const peso = (p) => (p.tipo === 'gpio' ? 1 : 0);
  return pin.sort((a, b) => peso(a) - peso(b));
}

export function pinsDi(c, dati) {
  if (c.categoria === 'microcontrollore') return pinMcu(c, dati);

  return dati.pins
    .filter((r) => r.id_componente === (c.catalogo ?? c.id)) // le copie (es. il secondo TCS34725) usano i pin del catalogo
    .map((r) => ({
      id: r.nome_pin, label: r.nome_pin, tipo: r.tipo,
      tensione: null, funzioni: [], stato: 'ok', nota: r.note,
    }));
}
