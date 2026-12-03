"""Test del pulsante "Collega automaticamente" (Playwright).

Uso, dalla cartella del progetto:
    python tests/test_autoconnect.py
"""

import sys

from playwright.sync_api import sync_playwright

from test_collegamenti import Sito, apri_browser, avvia_server

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

# Pin che più componenti possono condividere sulla scheda
CONDIVISI = {"gnd", "vcc", "sda", "scl", "spi_mosi", "spi_miso", "spi_sck"}

# (descrizione, componenti da cercare, livello atteso dell'esito, fili che devono esserci)
CASI = [
    ("ESP32 + BME280 + OLED + LED",
     [("esp32", "ESP32 DevKit V1 (30 pin)"), ("bme280", "BME280 (modulo)"),
      ("ssd1306 128x64", "Display OLED SSD1306 128x64"), ("led", "LED generico 5 mm")],
     "ok",
     {"bme280:SDA": "esp32_devkit:21", "bme280:SCL": "esp32_devkit:22",
      "ssd1306:SDA": "esp32_devkit:21", "ssd1306:SCL": "esp32_devkit:22", "bme280:VCC": "esp32_devkit:3V3"}),
    ("Uno + HC-SR04 + servo",
     [("uno", "Arduino Uno R3"), ("hc-sr04", "HC-SR04 sensore a ultrasuoni"), ("servo", "Servomotore SG90")],
     "ok",
     {"hcsr04:VCC": "arduino_uno:5V", "servo_sg90:VCC": "arduino_uno:5V"}),
    ("Pico + DHT22 + pulsante",
     [("pico", "Raspberry Pi Pico (RP2040)"), ("dht22", "DHT22 / AM2302 (modulo 3 pin)"),
      ("pulsante tattile", "Pulsante tattile 2 pin")],
     "ok",
     {"dht22:VCC": "pico:3V3"}),
    ("Uno + BME280 (avviso: scheda a 5 V)",
     [("uno", "Arduino Uno R3"), ("bme280", "BME280 (modulo)")],
     "avviso",
     {"bme280:SDA": "arduino_uno:A4", "bme280:SCL": "arduino_uno:A5", "bme280:VCC": "arduino_uno:3V3"}),
    ("Uno + RFID RC522 + microSD (bus SPI condiviso)",
     [("uno", "Arduino Uno R3"), ("rc522", "Lettore RFID RC522"), ("microsd", "Modulo lettore microSD (SPI)")],
     "avviso",  # l'RC522 regge 3.3 V e l'Uno lavora a 5 V
     {"rc522:MOSI": "arduino_uno:11", "rc522:MISO": "arduino_uno:12", "rc522:SCK": "arduino_uno:13",
      "sd_card:MOSI": "arduino_uno:11", "sd_card:MISO": "arduino_uno:12", "sd_card:SCK": "arduino_uno:13",
      "rc522:3.3V": "arduino_uno:3V3", "sd_card:VCC": "arduino_uno:5V"}),
    ("NodeMCU + BH1750 + relè",
     [("nodemcu", "NodeMCU ESP8266 (v2/v3)"), ("bh1750", "BH1750 (modulo GY-302) sensore di luce"), ("relay 1", "Modulo relay 1 canale")],
     "ok",
     {"bh1750:SDA": "nodemcu:4", "bh1750:SCL": "nodemcu:5", "relay_1ch:VCC": "nodemcu:VIN"}),
]


def controlla(sito, componenti, livello_atteso, attesi):
    sito.ricarica()
    for testo, nome in componenti:
        sito.aggiungi(testo, nome)
    sito.p.click("#auto-btn")

    fili = sito.p.evaluate("import('/js/wires.js').then((m) => m.getCollegamenti())")
    pin_comp = sito.p.evaluate("""async () => {
        const { dati } = await import('/js/data.js');
        const { pinsDi } = await import('/js/pins.js');
        const { getSelectedComponents } = await import('/js/state.js');
        return getSelectedComponents().filter((c) => c.categoria !== 'microcontrollore')
          .flatMap((c) => pinsDi(c, dati).map((p) => ({ gid: `${c.id}:${p.id}`, tipo: p.tipo })));
    }""")

    # 1. ogni pin (tranne i passivi) collegato una sola volta
    collegati = [f["comp"] for f in fili]
    for p in pin_comp:
        if p["tipo"] == "passivo":
            continue
        n = collegati.count(p["gid"])
        assert n == 1, f"{p['gid']} collegato {n} volte"

    # 2. nessun filo con errore
    assert all(f["livello"] in ("ok", "avviso") for f in fili), "c'è un filo con errore"

    # 3. un pin della scheda non condiviso tra segnali diversi
    tipo_di = {p["gid"]: p["tipo"] for p in pin_comp}
    uso = {}
    for f in fili:
        t = tipo_di[f["comp"]]
        if t in CONDIVISI:
            uso.setdefault(f["mcu"], set()).add(t)
        else:
            uso.setdefault(f["mcu"], set()).add(f["comp"])
    for pin, usi in uso.items():
        assert len(usi) == 1, f"il pin {pin} è usato per segnali diversi: {usi}"

    # 4. fili attesi e livello dell'esito
    mappa = {f["comp"]: f["mcu"] for f in fili}
    for comp, mcu in attesi.items():
        assert mappa.get(comp) == mcu, f"{comp} collegato a {mappa.get(comp)} invece di {mcu}"
    livello = sito.p.get_attribute("#auto-esito", "data-livello")
    assert livello == livello_atteso, f"esito '{livello}' invece di '{livello_atteso}'"

    # 5. fili disegnati e in elenco
    assert sito.numero_fili() == (len(fili), len(fili)), f"fili disegnati/in elenco: {sito.numero_fili()}"
    return fili


def main():
    server, url = avvia_server()
    falliti = 0
    with sync_playwright() as p:
        browser = apri_browser(p)
        sito = Sito(browser.new_page(), url)
        for descrizione, componenti, livello, attesi in CASI:
            try:
                fili = controlla(sito, componenti, livello, attesi)
                print(f"OK      {descrizione}")
                for f in fili:
                    print(f"          {f['mcu']:<20} -> {f['comp']:<20} {f['livello']}")
            except AssertionError as e:
                falliti += 1
                print(f"FALLITO {descrizione}: {e}")
        browser.close()
    server.shutdown()
    if sito.errori_console:
        falliti += 1
        print("FALLITO errori in console:", *sito.errori_console, sep="\n  ")
    print(f"\n{falliti} falliti.")
    raise SystemExit(1 if falliti else 0)


if __name__ == "__main__":
    main()
