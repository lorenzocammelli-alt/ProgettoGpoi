# Strumenti per i dati

## Validare i CSV

```
python tools/valida_csv.py
```

Controlla la cartella `data/`: id duplicati, riferimenti tra file (pin di componenti inesistenti, chip senza pin),
tipi di pin che mancano in `interface_rules.csv`, GPIO duplicati, componenti senza VCC/GND
(tranne quelli con alim_min_v e alim_max_v a 0, come LED, pulsanti e tastierini), tensioni incoerenti (minimo > massimo, valori non numerici), disposizione dei pin delle schede e indirizzi I2C.
Stampa ERRORI e AVVISI ed esce con codice 1 se ci sono errori. Va lanciato prima di ogni commit che cambia i CSV.

## Importare componenti da fonti open source

Gli script **non scrivono mai in `data/`**: salvano in `tools/importati/` (cartella non pubblicata su GitHub),
con le stesse colonne dei nostri CSV più `fonte`, `licenza` e `da_rivedere`.
**Ogni componente importato va rivisto a mano** (datasheet del modulo che si usa davvero) e solo dopo
le righe si copiano in `data/components.csv` e `data/pins.csv`, togliendo le colonne in più.
Infine si lancia `python tools/valida_csv.py`.

### Fritzing — `importa_fritzing.py`

```
python tools/importa_fritzing.py https://raw.githubusercontent.com/fritzing/fritzing-parts/develop/core/hc-sr04_bf8299a_002.fzp --categoria sensore
```

- Fonte: https://github.com/fritzing/fritzing-parts (file `.fzp`, cartella `core/`). Descrive spesso il **modulo** che si compra.
- Dà: nome e nomi dei pin. Il tipo del pin si ricava dal nome (VCC, GND, SDA, TRIG, ECHO...),
  le tensioni dalla descrizione se ci sono.
- **Licenza: CC BY-SA 3.0.** Se si usano i dati bisogna citare Fritzing (colonna `fonte`) e
  distribuire il risultato con la stessa licenza.

### KiCad — `importa_kicad.py`

```
python tools/importa_kicad.py https://gitlab.com/kicad/libraries/kicad-symbols/-/raw/master/Sensor.kicad_symdir/BME280.kicad_sym --categoria sensore
```

- Fonte: https://gitlab.com/kicad/libraries/kicad-symbols (file `.kicad_sym`, una cartella `.kicad_symdir` per libreria).
- Dà: nomi dei pin con il **tipo elettrico** (input, output, bidirectional, power_in), e spesso l'intervallo di
  tensione nella descrizione. Ma descrive il **chip**, non il modulo: per esempio il BME280 ha pin SPI e due
  alimentazioni, mentre il modulo ha VCC, GND, SCL, SDA.
- **Licenza: CC BY-SA 4.0** con un'eccezione: i progetti elettronici creati con i simboli non devono avere
  la stessa licenza. Citare comunque la fonte.

### PlatformIO — nessuno script

I file delle schede di PlatformIO (https://github.com/platformio/platform-espressif32 ecc., `boards/*.json`)
contengono microcontrollore, frequenza, memoria e protocolli di caricamento, ma **non la piedinatura**:
non servono per `mcu_capabilities.csv`. Per i pin delle schede bisogna usare la documentazione ufficiale
(vedi il passo 7 di `PIANO.md`).

### Cosa segnala la colonna `da_rivedere`

- pin con tipo sconosciuto o ambiguo (SDI/SCK/CS possono essere I2C o SPI);
- mancano VCC o GND, più pin di alimentazione, solo uno tra SDA e SCL;
- tensioni non trovate, categoria non scelta;
- `logica_v` (sempre da compilare a mano: le fonti non la riportano).
