# BreadboardHelper

Progetto scolastico (GPOI). Sito web statico in cui l'utente sceglie un microcontrollore (ESP32, Arduino Uno, Raspberry Pi Pico) e dei componenti (sensori, display, attuatori) e il sito mostra come collegarli su una breadboard, rispettando le regole elettriche (GND con GND, tensione di alimentazione giusta, pin GPIO adatti alla funzione).

## Regole del progetto
- Rispondi e commenta il codice in **italiano**. Il codice deve restare semplice e leggibile: è un progetto scolastico e chi lo scrive deve capirlo.
- **Niente database, niente backend, niente framework né build.** Solo HTML, CSS e JavaScript puro (moduli ES). Unica libreria esterna: PapaParse da CDN.
- I dati stanno in **file CSV** nella cartella `data/`, caricati una sola volta all'avvio e tenuti in memoria.
- Per provare il sito serve un server locale (il `fetch` dei CSV non funziona aprendo il file con doppio clic): `python3 -m http.server 8000` dalla cartella del progetto, poi http://localhost:8000.
- **Lavora in autonomia.** Non chiedermi conferma per ogni passo: procedi da solo, provando ogni modifica (avvia il sito, controlla la console, esegui i test) e correggendo gli errori che trovi. Fermati e chiedimi solo se: (1) c'è una scelta di progetto con più strade ragionevoli che cambia molto il risultato, (2) manca un'informazione che non puoi ricavare da solo (es. il nome utente GitHub), (3) il push o un comando fallisce e non riesci a risolvere, (4) dovresti cancellare dati o file importanti. Alla fine di ogni passo scrivi un breve riassunto: cosa hai cambiato e come provarlo.
- Non riscrivere moduli che funzionano: modifica il minimo necessario.

## Git e GitHub (da seguire sempre)
- Il progetto sta nella repository GitHub **pubblica `ProgettoGpoi`**. Dopo **ogni modifica completata** (un passo di `PIANO.md`, una correzione di bug, un cambio ai CSV) fai commit e **push** su quella repository, senza aspettare che te lo chieda.
- All'inizio della sessione controlla con `git status` e `git remote -v`. Se la cartella non è ancora una repository Git o manca il remote `origin`, non inventare l'indirizzo: chiedimi il nome utente GitHub (l'URL sarà `https://github.com/<utente>/ProgettoGpoi`), poi fai `git init`, collega il remote e fai il primo push.
- Messaggi di commit in italiano, brevi e chiari (es. "Correggo la ricerca disabilitata all'avvio"). Un commit per ogni modifica logica, non un unico commit enorme.
- Fai il push solo di codice che funziona: prima prova la modifica (almeno avvia il sito e controlla che non ci siano errori in console). Se qualcosa è a metà, dimmelo invece di pubblicarlo.
- La repository è **pubblica**: non committare mai password, token, chiavi API, file `.env` o dati personali. Se ne trovi uno, fermati e avvisami.
- Se il push fallisce (autenticazione, conflitti), mostrami l'errore e proponi la soluzione. Non usare `git push --force` senza il mio permesso.

## Struttura
- `index.html`, `style.css`
- `js/main.js`: avvio, collega i moduli
- `js/data.js`: carica i CSV in `dati` e controlla che siano coerenti tra loro
- `js/search.js`: ricerca con autocompletamento
- `js/state.js`: componenti scelti dall'utente (un solo microcontrollore alla volta)
- `js/pins.js`: costruisce i pin di un componente dai CSV
- `js/rules.js`: `valuta(pm, pc, mcu, comp)` dice se un pin della scheda e un pin del componente sono compatibili (`ok` / `avviso` / `errore`)
- `js/wires.js`: elenco dei fili (nessuna grafica)
- `js/breadboard.js`: disegno SVG della breadboard (scheda a sinistra, componenti inseriti, linee di alimentazione) e collegamento manuale (clic su un pin, poi sull'altro)
- `js/i2c.js`: `conflittiI2C(scelti)` avvisa se due dispositivi I2C possono avere lo stesso indirizzo
- `js/autoconnect.js`: `calcolaCollegamenti(scelti, dati, problemi)` sceglie da solo i pin (pulsante "Collega automaticamente")
- `tools/`: `valida_csv.py` (controllo dei CSV, da lanciare dopo ogni modifica ai dati) e `importa_fritzing.py` / `importa_kicad.py` (import in `tools/importati/`, da rivedere a mano). Vedi `tools/README.md`
- `tests/`: test end to end con Playwright (`python tests/test_collegamenti.py`, `python tests/test_autoconnect.py`, `python tests/test_disegno.py`)

## Dati (cartella `data/`)
- `components.csv`: id, nome, categoria (microcontrollore, sensore, display, attuatore, input), alim_min_v, alim_max_v, logica_v, interfaccia, chip, note, indirizzo_i2c (alternative separate da `|`, es. `0x76|0x77`: serve per avvisare se due dispositivi I2C possono avere lo stesso indirizzo). Per i microcontrollori la colonna `chip` (esp32, uno, rp2040) lega la scheda ai suoi pin in `mcu_capabilities.csv`.
- `pins.csv`: id_componente, nome_pin, tipo, note. Tipi: vcc, gnd, sda, scl, gpio_in, gpio_out, gpio_bidir, gpio_pwm, gpio_analog_in, passivo.
- `mcu_capabilities.csv`: chip, pin, stato (ok / attenzione / input_only / vietato), funzioni (separate da `;`), note. Funzioni usate: POWER_3V3, POWER_5V, GND, GPIO, GPIO_IN (solo input), PWM, ADC, I2C0_SDA, I2C0_SCL, SPI0_MOSI, UART0_TX...
- `interface_rules.csv`: tipo_pin_componente, funzione_mcu_richiesta (alternative separate da `|`), note. Dice a quale funzione della scheda corrisponde ogni tipo di pin.
- `pinout_schede.csv`: id_scheda, posizione, fila, pin, etichetta. Disposizione vera dei pin delle schede che stanno sulla breadboard (ESP32 DevKit V1 30 pin, Pico), vista dall'alto con USB/antenna a sinistra: `posizione` = colonna (1 = lato USB/antenna), `fila` = riga della breadboard (b-e in alto, f-i in basso), `pin` = id in mcu_capabilities.csv (vuoto per i pin non collegabili come EN, RUN, VSYS). Le schede senza righe qui (Uno) stanno accanto alla breadboard. Solo i pin elencati qui esistono sulla scheda (es. niente GPIO0 e GPIO6-11 sul DevKit a 30 pin). Dati scritti a mano: da verificare al passo 7.
- `accessori.csv`: id_componente, nome_pin, etichetta, spiegazione, quando (`sempre` / `logica_alta` = solo se il componente lavora a una tensione più alta della scheda). Resistenze e partitori mostrati sulla breadboard e nel riquadro "Componenti aggiuntivi".

I dati dei CSV sono stati scritti a mano da conoscenza generale, non da datasheet: vanno verificati prima di considerarli definitivi, soprattutto la tabella delle funzioni del Pico e i pin di strapping dell'ESP32.

## Stato attuale
- Scritti ma mai provati in un browser: collegamento dei CSV (`data.js`, `pins.js`, `rules.js`). Sono stati testati solo in Node.
- **Bug risolto (ricerca disabilitata)**: con il server locale i moduli e i CSV non danno errori. La barra restava disabilitata senza spiegazioni aprendo `index.html` con doppio clic (`file://`): il browser blocca i moduli JS per CORS. Ora `index.html` lo segnala nel riquadro rosso. Se manca Internet, PapaParse (CDN) non si carica e il riquadro rosso lo dice.
- Su Windows il server si avvia anche con `python -m http.server 8000` (o `py -m http.server 8000` se è installato il launcher `py`).
- Da fare: vedi `PIANO.md`.
