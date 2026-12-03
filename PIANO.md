# Piano di lavoro per Claude Code

Lavora **un passo alla volta, in ordine, in autonomia**. Alla fine di ogni passo: provalo davvero, fai commit e push (vedi `CLAUDE.md`), scrivi un breve riassunto e passa **direttamente al passo successivo** senza aspettare un mio "ok". Fermati solo nei casi elencati in `CLAUDE.md`. Se un passo non riesce dopo vari tentativi, non saltarlo in silenzio: spiegami il problema e fermati.

Leggi prima `CLAUDE.md` per il contesto e le regole.

## Passo 1 — Far funzionare la ricerca (bug)
Sintomo: la barra di ricerca è disabilitata e non si può scrivere.
- Avvia il sito con `python3 -m http.server 8000` e aprilo con un browser headless (Playwright o simile). Leggi gli errori della console.
- Trova la causa vera (errore JS in un modulo, errore nei CSV, PapaParse non caricato, ecc.). Non indovinare: mostrami l'errore.
- Correggi nel modo più piccolo possibile.
- Verifica: scrivendo "es" compare ESP32 in cima ai suggerimenti; "bme", "led", "servo" funzionano; non compare il riquadro rosso d'errore.

## Passo 2 — Prova end to end nel browser
- Scrivi uno script di test (Playwright) che: sceglie ESP32 + BME280 + LED, collega a mano ESP32 GPIO21 con BME280 SDA e controlla che il filo compaia e il messaggio sia "ok".
- Prova anche i casi sbagliati: GPIO22 → SDA (errore), 5V → BME280 VCC (errore), GPIO6 → LED (errore), GPIO34 → LED (errore), ECHO dell'HC-SR04 → ESP32 (avviso).
- Correggi eventuali bug emersi. Salva lo script in `tests/`.

## Passo 3 — Collegamento automatico
- Nuovo modulo `js/autoconnect.js` con una funzione `calcolaCollegamenti(scelti, dati)` che restituisce l'elenco dei fili nel formato di `wires.js` (`{ mcu: "id:pin", comp: "id:pin", livello, messaggio }`).
- Regole: ogni GND del componente a un GND della scheda; VCC a un pin di alimentazione con tensione compatibile; SDA/SCL ai pin I2C (i dispositivi I2C condividono gli stessi due pin); gli altri segnali al primo pin libero che `valuta()` accetta con livello `ok`, evitando pin `attenzione` se esiste un'alternativa; mai usare lo stesso pin della scheda per due segnali diversi.
- Se per un pin non c'è nessuna soluzione `ok`, usa un `avviso` e dillo all'utente; se non c'è nessuna soluzione, segnalalo senza inventare.
- Aggiungi un pulsante "Collega automaticamente" che chiama `setCollegamenti(calcolaCollegamenti(...))`. I collegamenti manuali restano possibili.
- Test: ESP32 + BME280 + OLED + LED; Uno + HC-SR04 + servo; Pico + DHT22 + pulsante.

## Passo 4 — Breadboard vera
Oggi lo schema è a blocchi con fili curvi. Obiettivo: disegnare una breadboard con fori, righe di alimentazione e componenti inseriti.
- Scegli tu l'approccio più semplice (SVG puro, disegno semplice dei componenti) e descrivilo in poche righe nel riassunto finale del passo. Lo stile grafico lo potrò cambiare dopo.
- La scheda e i componenti stanno sulla breadboard; i fili partono dai fori giusti. Legenda dei colori (rosso VCC, nero GND, blu SDA, giallo SCL, verde segnali).
- Se un componente ha bisogno di una resistenza (LED, pull-up del DS18B20) o di un partitore (ECHO a 5 V), mostrali nello schema o spiegali in un riquadro.

## Passo 5 — Rifinitura
- Messaggi chiari in italiano, accessibilità da tastiera, schermo piccolo (smartphone).
- Pulsante "Esporta" (testo con l'elenco dei collegamenti) e/o "Stampa".
- `README.md` con come avviare il sito e come aggiungere un componente.

## Passo 6 — Dati: validazione e automazione
- Script Python `tools/valida_csv.py`: controlla chiavi, tipi di pin presenti in `interface_rules.csv`, GPIO duplicati, componenti senza VCC/GND (tranne LED, pulsante, buzzer), tensioni incoerenti.
- Script `tools/importa_*.py` per generare nuovi componenti da fonti open source (Fritzing, PlatformIO, KiCad), normalizzati nel nostro schema, con segnalazione dei componenti incompleti. Controllare le licenze.
- Ogni dato importato va rivisto a mano prima di entrare in `data/`.

## Passo 7 — Verifica dei dati con fonti ufficiali
- Controlla `mcu_capabilities.csv` su datasheet e documentazione ufficiale (Espressif, Raspberry Pi, Arduino): strapping pin dell'ESP32, funzioni dei GP del Pico, pin I2C/SPI/UART.
- Per ogni correzione indica la fonte. Aggiungi una colonna `fonte` ai CSV se serve.
