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
- `js/state.js`: componenti scelti dall'utente (un solo microcontrollore alla volta). Lo stesso sensore/modulo si può aggiungere più volte: la copia ha `id` = `tcs34725#2`, `catalogo` = `tcs34725`, `numero` = 2 e nome con "#2"; per leggere pin e accessori dal catalogo si usa `idCatalogo(c)` (`c.catalogo ?? c.id`)
- `js/pins.js`: costruisce i pin di un componente dai CSV
- `js/rules.js`: `valuta(pm, pc, mcu, comp)` dice se un pin della scheda e un pin del componente sono compatibili (`ok` / `avviso` / `errore`)
- `js/wires.js`: elenco dei fili (nessuna grafica)
- `js/breadboard.js`: disegno SVG della breadboard (scheda a sinistra, componenti inseriti, linee di alimentazione) e collegamento manuale (clic su un pin, poi sull'altro)
- `js/i2c.js`: `conflittiI2C(scelti)` avvisa se due dispositivi I2C possono avere lo stesso indirizzo
- `js/autoconnect.js`: `calcolaCollegamenti(scelti, dati, problemi)` sceglie da solo i pin (pulsante "Collega automaticamente")
- `tools/`: `valida_csv.py` (controllo dei CSV, da lanciare dopo ogni modifica ai dati) e `importa_fritzing.py` / `importa_kicad.py` (import in `tools/importati/`, da rivedere a mano). Vedi `tools/README.md`
- `tests/`: test end to end con Playwright (`python tests/test_collegamenti.py`, `python tests/test_autoconnect.py`, `python tests/test_disegno.py`)

## Dati (cartella `data/`)
- `components.csv`: id, nome, categoria (microcontrollore, sensore, display, attuatore, input, modulo), alim_min_v, alim_max_v, logica_v, interfaccia, chip, note, indirizzo_i2c (alternative separate da `|`, es. `0x76|0x77`: serve per avvisare se due dispositivi I2C possono avere lo stesso indirizzo), montaggio (vuoto = una fila di pin sulla breadboard; `canale` = a cavallo del canale, prima metà dei pin in alto e seconda metà in basso; `fuori` = sotto la breadboard con la forma vera, collegato coi cavetti: servo, tastierini, striscia WS2812B, 28BYJ-48+ULN2003, nRF24L01, L298N, LCD I2C). Per i microcontrollori la colonna `chip` (esp32, esp32s3, esp32c3, esp8266, uno, nano, nanoevery, leonardo, rp2040, rp2350) lega la scheda ai suoi pin in `mcu_capabilities.csv`.
- `pins.csv`: id_componente, nome_pin, tipo, note. I pin sono nell'ordine vero dell'header del modulo. Tipi: vcc, gnd, sda, scl, gpio_in, gpio_out, gpio_bidir, gpio_pwm, gpio_analog_in, passivo, nc (pin presente ma da lasciare libero: solo disegnato), spi_mosi, spi_miso, spi_sck, spi_cs (MOSI/MISO/SCK sono un bus condiviso sui pin SPI0 della scheda, CS va su un GPIO qualsiasi). I componenti senza pin VCC (LED, pulsanti, tastierini) hanno alim_min_v = alim_max_v = 0.
- `mcu_capabilities.csv`: chip, pin, stato (ok / attenzione / input_only / vietato), funzioni (separate da `;`), note. Funzioni usate: POWER_3V3, POWER_5V, GND, GPIO, GPIO_IN (solo input), PWM, ADC, I2C0_SDA, I2C0_SCL, SPI0_MOSI, UART0_TX...
- `interface_rules.csv`: tipo_pin_componente, funzione_mcu_richiesta (alternative separate da `|`), note. Dice a quale funzione della scheda corrisponde ogni tipo di pin.
- `pinout_schede.csv`: id_scheda, posizione, fila, pin, etichetta. Disposizione vera dei pin delle schede che stanno sulla breadboard (ESP32 DevKit V1 30 pin, Pico), vista dall'alto con USB/antenna a sinistra: `posizione` = colonna (1 = lato USB/antenna), `fila` = riga della breadboard (b-e in alto, f-i in basso), `pin` = id in mcu_capabilities.csv (vuoto per i pin non collegabili come EN, RUN, VSYS). Ci sono tutte le 14 schede: DevKitC ed ESP32-S3-DevKitC-1 (file b/i, nella realtà larghe 1 pollice), Nano, Nano Every e XIAO ESP32C3 (d/h), NodeMCU v2 e D1 mini (b/i), Pico/Pico W/Pico 2/Pico 2 W (c/h). Uno e Leonardo hanno i connettori femmina e stanno accanto alla breadboard: `fila` = `alto`/`basso`, `posizione` = decimi di pollice dal bordo USB. Solo i pin elencati qui esistono sulla scheda (es. niente GPIO0 e GPIO6-11 sul DevKit a 30 pin). Dati scritti a mano: da verificare al passo 7.
- `accessori.csv`: id_componente, nome_pin, etichetta, spiegazione, quando (`sempre` / `logica_alta` = solo se il componente lavora a una tensione più alta della scheda / `scheda_5v` = solo se la scheda lavora a una tensione più alta del componente). Resistenze e partitori mostrati sulla breadboard e nel riquadro "Componenti aggiuntivi".

Verifica sulle fonti ufficiali (passo 7, colonna `fonte` in `mcu_capabilities.csv` e `pinout_schede.csv`):
- **Pico**: funzioni dei GP (SPI/UART/I2C/PWM) identiche alla tab. 280 del datasheet RP2040; disposizione dei pin identica alla fig. 2 del Pico Datasheet.
- **ESP32**: canali ADC1/ADC2, touch, DAC, pin della flash (6-11), UART, VSPI/HSPI, pin solo input (34-39) e pin di strapping (0, 2, 5, 12, 15) verificati sull'ESP32 Series Datasheet v5.3. I pin I2C 21/22 sono quelli predefiniti del core Arduino-ESP32. La disposizione dei pin del DevKit V1 a 30 pin NON è verificabile su una fonte ufficiale (scheda DOIT, non Espressif).
- **Uno**: PWM, SPI, I2C, interrupt e LED verificati su datasheet A000066 e `pins_arduino.h` del core AVR ufficiale. Il limite di ~50 mA del pin 3V3 non è nel datasheet ufficiale.
- **ESP32-S3-DevKitC-1**: connettori J1/J3 verificati sulla User Guide v1.1 di Espressif (GPIO35-37 usati dalla PSRAM ottale: vietati, la scheda è la N8R8); I2C 8/9 e SPI 10-13 da `pins_arduino.h` di arduino-esp32. I pin di strapping (0, 3, 45, 46) sono da verificare sul datasheet ESP32-S3.
- **XIAO ESP32C3**: funzioni dei pin dalla Pin Map del Seeed Wiki; l'ordine fisico dei pin è preso dall'immagine (da verificare).
- **Leonardo** e **Nano Every**: I2C, SPI, PWM e ingressi analogici da `pins_arduino.h` dei core Arduino ufficiali. Sul Leonardo l'SPI è solo sul connettore ICSP (non disegnato), quindi i moduli SPI non si collegano. Sul Nano Every l'I2C sul connettore A4/A5 è da verificare.
- **Pico 2**: stessa disposizione dei pin del Pico (Pico 2 Datasheet cap. 3.1); le funzioni dei GPIO dell'RP2350 sono assunte uguali all'RP2040 (datasheet RP2350 non letto).
- **D1 mini**: disposizione da verificare (sul sito Wemos la tabella è solo un'immagine).
- I CSV dei componenti (sensori, display...) restano scritti a mano: da verificare sul datasheet del modulo usato. Il catalogo ha 124 componenti e 14 schede (ultimo aggiunto: step-down MP1584EN, `fuori`, OUT+ come pin vcc a 5 V con l'avviso di regolarlo prima) (le tabelle di Nano ed ESP8266 hanno fonte "da verificare"). Sensori di colore: TCS34725, TCS3200, APDS-9960. Sensori ToF: VL53L0X, VL53L1X, VL53L4CD, VL6180X (tutti I2C a 0x29: uno solo per bus, se non si usa XSHUT) e i LiDAR seriali TF-Luna e TFmini-S.

## Stato attuale
- Scritti ma mai provati in un browser: collegamento dei CSV (`data.js`, `pins.js`, `rules.js`). Sono stati testati solo in Node.
- **Bug risolto (ricerca disabilitata)**: con il server locale i moduli e i CSV non danno errori. La barra restava disabilitata senza spiegazioni aprendo `index.html` con doppio clic (`file://`): il browser blocca i moduli JS per CORS. Ora `index.html` lo segnala nel riquadro rosso. Se manca Internet, PapaParse (CDN) non si carica e il riquadro rosso lo dice.
- Su Windows il server si avvia anche con `python -m http.server 8000` (o `py -m http.server 8000` se è installato il launcher `py`).
- Da fare: vedi `PIANO.md`.
