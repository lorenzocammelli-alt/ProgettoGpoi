"""Test del disegno: schede sulla breadboard, bus I2C, avviso sugli indirizzi I2C (Playwright).

Uso, dalla cartella del progetto:
    python tests/test_disegno.py
"""

import sys

from playwright.sync_api import sync_playwright

from test_collegamenti import Sito, apri_browser, avvia_server

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

ESP32 = "ESP32 DevKit V1 (30 pin)"
PICO = "Raspberry Pi Pico (RP2040)"
UNO = "Arduino Uno R3"
BME = "BME280 (modulo)"
BMP = "BMP280 (modulo GY-BMP280)"
OLED = "Display OLED SSD1306 128x64"


def prepara(sito, componenti, automatico=True):
    sito.ricarica()
    for testo, nome in componenti:
        sito.aggiungi(testo, nome)
    if automatico:
        sito.p.click("#auto-btn")


def test_esp32_sulla_breadboard(sito):
    prepara(sito, [("esp32", ESP32)], automatico=False)
    assert sito.p.locator(".bb-scheda").count() == 1, "la scheda non è disegnata sulla breadboard"
    assert sito.pin(ESP32, "GPIO21").count() == 1, "manca GPIO21"
    assert sito.pin(ESP32, "GPIO6").count() == 0, "GPIO6 non esiste sulla scheda a 30 pin"
    assert sito.pin(ESP32, "GPIO0").count() == 0, "GPIO0 non esiste sulla scheda a 30 pin"
    assert sito.pin(ESP32, "GND").count() == 2, "la scheda ha due pin GND"
    assert "EN" in sito.p.locator(".bb-etichetta-finta").all_text_contents(), "manca il pin EN (non collegabile)"


def test_pico_sulla_breadboard(sito):
    prepara(sito, [("pico", PICO)], automatico=False)
    assert sito.p.locator(".bb-scheda").count() == 1
    assert sito.pin(PICO, "GND").count() == 7, "il Pico ha 7 pin GND (più AGND, non collegabile)"
    assert sito.pin(PICO, "GP28").count() == 1


def test_uno_accanto(sito):
    prepara(sito, [("uno", UNO)], automatico=False)
    assert sito.p.locator(".bb-scheda").count() == 0, "l'Uno non deve stare sulla breadboard"
    assert sito.p.locator(".bb-blocco").count() == 1


def test_bus_i2c(sito):
    prepara(sito, [("esp32", ESP32), ("bme280", BME), ("ssd1306 128x64", OLED)])
    assert sito.p.locator("path.bb-bus").count() == 2, "servono due fili verso il bus (SDA e SCL)"
    titoli = sito.p.locator("path.bb-filo title").all_text_contents()
    via_bus = [t for t in titoli if "bus I2C" in t]
    assert len(via_bus) == 4, f"4 fili (SDA e SCL dei due dispositivi) devono passare dal bus, sono {len(via_bus)}"


def test_un_solo_i2c_senza_bus(sito):
    prepara(sito, [("esp32", ESP32), ("bme280", BME)])
    assert sito.p.locator("path.bb-bus").count() == 0, "con un solo dispositivo I2C il bus non serve"


def test_indirizzi_uguali(sito):
    prepara(sito, [("pico", PICO), ("bme280", BME), ("bmp280", BMP)], automatico=False)
    testo = sito.p.locator(".bb-conflitti").inner_text()
    assert "0x76" in testo and "BMP280" in testo, f"manca l'avviso sugli indirizzi: {testo!r}"


def test_indirizzi_diversi(sito):
    prepara(sito, [("esp32", ESP32), ("bme280", BME), ("ssd1306 128x64", OLED)], automatico=False)
    assert sito.p.locator(".bb-conflitti").count() == 0, "BME280 e OLED hanno indirizzi diversi"


def test_partitore_hc05_su_uno(sito):
    prepara(sito, [("uno", UNO), ("hc-05", "Bluetooth HC-05")], automatico=False)
    testo = sito.p.locator(".bb-accessori").inner_text()
    assert "partitore" in testo and "RXD" in testo, f"manca il partitore per RXD: {testo!r}"


def test_hc05_su_esp32_senza_partitore(sito):
    prepara(sito, [("esp32", ESP32), ("hc-05", "Bluetooth HC-05")], automatico=False)
    assert "RXD" not in sito.p.locator(".bb-accessori").inner_text(), "con una scheda a 3.3 V il partitore non serve"


def test_pico_w_sulla_breadboard(sito):
    prepara(sito, [("pico w", "Raspberry Pi Pico W (RP2040, WiFi)")], automatico=False)
    assert sito.p.locator(".bb-scheda").count() == 1


TEST = [test_partitore_hc05_su_uno, test_hc05_su_esp32_senza_partitore, test_pico_w_sulla_breadboard,
        test_esp32_sulla_breadboard, test_pico_sulla_breadboard, test_uno_accanto, test_bus_i2c,
        test_un_solo_i2c_senza_bus, test_indirizzi_uguali, test_indirizzi_diversi]


def main():
    server, url = avvia_server()
    falliti = 0
    with sync_playwright() as p:
        browser = apri_browser(p)
        sito = Sito(browser.new_page(), url)
        for t in TEST:
            nome = t.__name__.replace("test_", "").replace("_", " ")
            try:
                t(sito)
                print(f"OK      {nome}")
            except AssertionError as e:
                falliti += 1
                print(f"FALLITO {nome}: {e}")
        browser.close()
    server.shutdown()
    if sito.errori_console:
        falliti += 1
        print("FALLITO errori in console:", *sito.errori_console, sep="\n  ")
    print(f"\n{len(TEST) - min(falliti, len(TEST))} test superati, {falliti} falliti.")
    raise SystemExit(1 if falliti else 0)


if __name__ == "__main__":
    main()
