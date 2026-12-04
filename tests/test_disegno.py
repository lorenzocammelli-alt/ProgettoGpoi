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
    assert sito.p.locator(".bb-pcb").count() == 1, "l'Uno va disegnato con la sua forma"
    assert sito.p.locator(".bb-connettore").count() == 4, "l'Uno ha 4 connettori femmina"
    assert sito.pin(UNO, "D13").count() == 1 and sito.pin(UNO, "A5").count() == 1
    assert sito.pin(UNO, "GND").count() == 3, "l'Uno ha 3 pin GND"
    finti = sito.p.locator(".bb-etichetta-finta").all_text_contents()
    assert "AREF" in finti and "VIN" in finti, f"mancano AREF e VIN (non collegabili): {finti}"
    # D13 sul connettore in alto, A0 su quello in basso
    y = lambda pin: sito.pin(UNO, pin).bounding_box()["y"]
    assert y("D13") < y("A0"), "D13 deve stare in alto e A0 in basso"


def test_altre_schede_sulla_breadboard(sito):
    schede = [("devkitc", "ESP32-DevKitC V4 (38 pin)", "GPIO23", 3),
              ("arduino nano", "Arduino Nano (ATmega328P)", "A7", 2),
              ("nodemcu", "NodeMCU ESP8266 (v2/v3)", "GPIO16", 4),
              ("esp32-s3", "ESP32-S3-DevKitC-1 (44 pin, N8R8)", "GPIO8", 4),
              ("xiao", "Seeed XIAO ESP32C3", "GPIO6", 1),
              ("d1 mini", "Wemos D1 mini (ESP8266)", "GPIO5", 1),
              ("nano every", "Arduino Nano Every (ATmega4809)", "A4", 2),
              ("pico 2 (", "Raspberry Pi Pico 2 (RP2350)", "GP28", 7)]
    for testo, nome, pin, gnd in schede:
        prepara(sito, [(testo, nome)], automatico=False)
        assert sito.p.locator(".bb-scheda").count() == 1, f"{nome} non è sulla breadboard"
        assert sito.pin(nome, pin).count() == 1, f"{nome}: manca {pin}"
        assert sito.pin(nome, "GND").count() == gnd, f"{nome}: attesi {gnd} pin GND"


def test_leonardo_accanto(sito):
    leo = "Arduino Leonardo (ATmega32U4)"
    prepara(sito, [("leonardo", leo)], automatico=False)
    assert sito.p.locator(".bb-pcb").count() == 1, "il Leonardo ha i connettori femmina: sta accanto"
    assert sito.pin(leo, "D2").count() == 1 and sito.pin(leo, "A5").count() == 1


def test_tcs34725_e_vl53l0x_stesso_indirizzo(sito):
    prepara(sito, [("esp32", ESP32), ("tcs34725", "TCS34725 (modulo) sensore di colore RGB"),
                   ("vl53l0x", "VL53L0X (modulo) sensore ToF di distanza laser")], automatico=False)
    testo = sito.p.locator(".bb-conflitti").inner_text()
    assert "TCS34725" in testo and "VL53L0X" in testo, f"manca l'avviso: tutti e due usano 0x29: {testo!r}"


def test_due_sensori_uguali(sito):
    tcs = "TCS34725 (modulo) sensore di colore RGB"
    prepara(sito, [("esp32", ESP32), ("tcs34725", tcs), ("tcs34725", tcs)])
    nomi = sito.p.locator("#selected-list .chip-nome").all_text_contents()
    assert tcs in nomi and f"{tcs} #2" in nomi, f"servono due TCS34725: {nomi}"
    assert sito.pin(f"{tcs} #2", "SDA").count() == 1, "la copia #2 deve avere i suoi pin"
    titoli = sito.p.locator("path.bb-filo title").all_text_contents()
    assert sum(f"{tcs} #2 " in t for t in titoli) == 4, f"la copia #2 deve avere i suoi 4 fili: {titoli}"
    testo = sito.p.locator(".bb-conflitti").inner_text()
    assert "TCA9548A" in testo, f"con due sensori a 0x29 serve il multiplexer: {testo!r}"
    sito.p.click(f'#selected-list button[aria-label="Rimuovi {tcs} #2"]')
    assert sito.pin(f"{tcs} #2", "SDA").count() == 0 and sito.pin(tcs, "SDA").count() == 1


def test_step_down_mp1584(sito):
    mp = "Modulo step-down MP1584EN (regolabile)"
    prepara(sito, [("esp32", ESP32), ("mp1584", mp)], automatico=False)
    sito.collega((ESP32, "3V3"), (mp, "OUT+"))
    assert sito.messaggio()[0] == "errore", "OUT+ (5 V) non va sul pin 3V3"
    sito.collega((ESP32, "5V"), (mp, "OUT+"))
    assert sito.messaggio()[0] == "ok", f"OUT+ va sul pin 5V: {sito.messaggio()}"
    assert "Regola" in sito.p.locator(".bb-accessori").inner_text() or "regola" in sito.p.locator(".bb-accessori").inner_text()


def test_evidenzia_filo_dall_elenco(sito):
    prepara(sito, [("esp32", ESP32), ("bme280", BME), ("ssd1306 128x64", OLED)])
    voce = sito.p.locator("#wire-list .filo-testo", has_text="SDA").first
    voce.click()
    assert sito.p.locator(".bb-svg.con-evidenza").count() == 1, "gli altri fili devono sbiadire"
    assert sito.p.locator("path.bb-filo.evidenziato").count() == 1, "il filo cliccato deve essere evidenziato"
    assert sito.p.locator("g.bb-pin.evidenziato").count() == 2, "si evidenziano anche i due pin"
    assert voce.get_attribute("aria-pressed") == "true"
    voce.click()
    assert sito.p.locator(".bb-svg .evidenziato").count() == 0, "il secondo clic spegne l'evidenziazione"


def test_servo_fuori_dalla_breadboard(sito):
    prepara(sito, [("esp32", ESP32), ("sg90", "Servomotore SG90")])
    tavola = sito.p.locator(".bb-tavola").bounding_box()
    pin = sito.pin("Servomotore SG90", "SIGNAL").bounding_box()
    assert pin["y"] > tavola["y"] + tavola["height"], "il servo deve stare fuori, sotto la breadboard"
    assert sito.p.locator(".bb-servo").count() >= 1, "il servo va disegnato con la sua forma"
    titoli = sito.p.locator("path.bb-filo title").all_text_contents()
    assert any("SIGNAL" in t for t in titoli), f"manca il filo del segnale: {titoli}"


def test_driver_a_cavallo_del_canale(sito):
    a4988 = "Driver per motori passo-passo A4988"
    prepara(sito, [("esp32", ESP32), ("a4988", a4988)])
    y = lambda pin: sito.pin(a4988, pin).bounding_box()["y"]
    assert y("STEP") < y("VMOT"), "STEP sta nella fila in alto, VMOT in quella in basso"
    assert sito.pin(a4988, "MS1").count() == 0, "MS1 si lascia libero: solo disegnato"
    assert "MS1" in sito.p.locator(".bb-etichetta-finta").all_text_contents()
    canale = sito.p.locator(".bb-canale").bounding_box()
    corpo = sito.p.locator(".bb-corpo-ic").bounding_box()
    assert corpo["y"] < canale["y"] and corpo["y"] + corpo["height"] > canale["y"] + canale["height"], "il driver deve coprire il canale"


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
        test_esp32_sulla_breadboard, test_pico_sulla_breadboard, test_uno_accanto, test_altre_schede_sulla_breadboard,
        test_leonardo_accanto, test_evidenzia_filo_dall_elenco, test_due_sensori_uguali, test_step_down_mp1584, test_tcs34725_e_vl53l0x_stesso_indirizzo, test_servo_fuori_dalla_breadboard, test_driver_a_cavallo_del_canale, test_bus_i2c,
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
