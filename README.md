# BreadboardHelper

Progetto scolastico (GPOI). Scegli un microcontrollore (ESP32, Arduino Uno, Raspberry Pi Pico) e dei componenti
(sensori, display, attuatori): il sito disegna la breadboard e ti dice come collegarli, controllando le regole
elettriche (GND con GND, tensione di alimentazione giusta, pin adatti alla funzione).

Sito statico: solo HTML, CSS e JavaScript (moduli ES). Unica libreria esterna: PapaParse da CDN.
I dati stanno in file CSV nella cartella `data/`.

## Come avviare il sito

Serve un server locale: aprendo `index.html` con doppio clic il browser blocca i file JavaScript.

```
cd ProgettoGpoi
python -m http.server 8000
```

(su Windows va bene anche `py -m http.server 8000`, su Linux/Mac `python3 -m http.server 8000`)

Poi apri http://localhost:8000 nel browser. Serve la connessione a Internet per scaricare PapaParse.

## Come si usa

1. Cerca un microcontrollore (es. "esp32") e premi Invio, poi aggiungi i componenti (es. "bme280", "led").
2. Premi **Collega automaticamente**, oppure collega a mano: clicca un pin della scheda e poi il pin del componente
   (i pin compatibili diventano verdi, quelli da controllare gialli). Da tastiera: Tab per spostarsi, Invio per scegliere, Esc per annullare.
3. Clicca un filo (o la × nell'elenco) per rimuoverlo.
4. **Esporta (.txt)** scarica l'elenco dei collegamenti, **Stampa** stampa schema ed elenco.

Colori dei fili: rosso VCC, nero GND, blu SDA, giallo SCL, verde segnali; tratteggiato = da controllare.

## Come aggiungere un componente

1. **`data/components.csv`**: aggiungi una riga con
   `id,nome,categoria,alim_min_v,alim_max_v,logica_v,interfaccia,chip,note,indirizzo_i2c,montaggio`.
   Esempio: `bh1750,BH1750 sensore di luce,sensore,3.3,5,3.3,I2C,,Sensore di luce,0x23|0x5C,`
   - `categoria`: microcontrollore, sensore, display, attuatore, input, modulo
   - `alim_min_v` / `alim_max_v`: tensioni di alimentazione accettate (decidono se va sulla linea 3.3 V o 5 V);
     0 e 0 per i componenti senza pin VCC (LED, pulsanti, tastierini)
   - `logica_v`: tensione dei segnali che il componente manda alla scheda (vuoto se non manda segnali)
   - `chip`: solo per i microcontrollori
   - `indirizzo_i2c`: solo per i dispositivi I2C, indirizzi possibili separati da `|`
     (il sito avvisa se due dispositivi possono avere lo stesso indirizzo)
   - `montaggio`: come sta sulla breadboard. Vuoto = una fila di pin (la maggior parte dei moduli);
     `canale` = a cavallo del canale centrale come un integrato (driver A4988, DFPlayer, display a 7 segmenti);
     `fuori` = accanto alla breadboard, collegato con i cavetti (spina femmina o cavo come il servo e il tastierino,
     pin che non entrano come il nRF24L01, moduli grandi come l'LCD con modulo I2C)
2. **`data/pins.csv`**: una riga per ogni pin, `id_componente,nome_pin,tipo,note`, **nell'ordine vero
   dell'header del modulo** (da sinistra, guardando il modulo dal lato dei componenti). Per i componenti
   `canale` la prima metà dei pin è la fila in alto e la seconda metà quella in basso, entrambe da sinistra.
   Tipi: `vcc`, `gnd`, `sda`, `scl`, `gpio_in` (il componente manda un segnale), `gpio_out` (la scheda comanda),
   `gpio_bidir`, `gpio_pwm`, `gpio_analog_in`, `passivo` (pin opzionale),
   `nc` (pin che c'è sul modulo ma va lasciato libero: viene solo disegnato),
   `spi_mosi`, `spi_miso`, `spi_sck` (bus SPI condiviso), `spi_cs` (un GPIO diverso per ogni dispositivo SPI).
3. Se serve una resistenza o un partitore, aggiungi una riga in **`data/accessori.csv`**
   (`quando` = `sempre`, `logica_alta` se serve solo quando il componente lavora a una tensione più alta della scheda,
   `scheda_5v` se serve solo quando la scheda lavora a una tensione più alta del componente).
4. Ricarica la pagina. Se qualcosa non torna (pin di un componente inesistente, tipo sconosciuto...) compare un
   riquadro rosso che spiega l'errore. Puoi controllare i CSV anche con `python tools/valida_csv.py`.

Per un nuovo **microcontrollore** aggiungi la riga in `components.csv` con un `chip` nuovo e i suoi pin in
`data/mcu_capabilities.csv` (`chip,pin,stato,funzioni,note`; stato: ok, attenzione, input_only, vietato).
Se la scheda si inserisce nella breadboard (come ESP32 e Pico), aggiungi la disposizione dei pin in
`data/pinout_schede.csv` (`id_scheda,posizione,fila,pin,etichetta`): vista dall'alto con l'USB a sinistra,
`posizione` = colonna, `fila` = riga della breadboard. Le schede con i connettori femmina (Arduino Uno) non
entrano nella breadboard: per loro `fila` = `alto` o `basso` (il connettore) e `posizione` = distanza dal bordo
con l'USB in decimi di pollice; vengono disegnate accanto con la loro forma vera.

## Test

I test aprono il sito in un browser senza finestra (Playwright) e avviano da soli un server locale.

```
python -m pip install playwright
python tests/test_collegamenti.py   # collegamenti a mano: casi giusti e sbagliati
python tests/test_autoconnect.py    # pulsante "Collega automaticamente"
python tests/test_disegno.py        # schede e componenti sulla breadboard, bus I2C, indirizzi I2C
```

Usano Microsoft Edge o Google Chrome già installati; altrimenti esegui `python -m playwright install chromium`.

## Struttura

| File | Cosa fa |
|---|---|
| `index.html`, `style.css` | pagina e stile |
| `js/main.js` | avvio, collega i moduli e i pulsanti |
| `js/data.js` | carica i CSV e controlla che siano coerenti |
| `js/search.js` | ricerca con autocompletamento |
| `js/state.js` | componenti scelti (un solo microcontrollore) |
| `js/pins.js` | pin di un componente a partire dai CSV |
| `js/rules.js` | compatibilità tra un pin della scheda e uno del componente |
| `js/autoconnect.js` | collegamento automatico |
| `js/wires.js` | elenco dei fili |
| `js/breadboard.js` | disegno SVG della breadboard e collegamento a mano |
| `js/i2c.js` | avviso sugli indirizzi I2C uguali |
| `js/accessori.js`, `js/export.js` | resistenze/partitori ed esportazione in testo |

I dati dei CSV sono stati scritti a mano e vanno verificati sui datasheet prima di considerarli definitivi.
