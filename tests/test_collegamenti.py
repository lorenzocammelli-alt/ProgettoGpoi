"""Test end to end di BreadboardHelper nel browser (Playwright).

Uso, dalla cartella del progetto:
    python -m pip install playwright
    python tests/test_collegamenti.py

Il test avvia da solo un server locale su una porta libera.
Usa Microsoft Edge o Google Chrome già installati; in alternativa esegui
"python -m playwright install chromium" per scaricare Chromium.
"""

import functools
import http.server
import pathlib
import threading

import sys

from playwright.sync_api import sync_playwright

# Il terminale di Windows non sempre stampa le lettere accentate
sys.stdout.reconfigure(encoding="utf-8", errors="replace")

CARTELLA = pathlib.Path(__file__).resolve().parent.parent


# ---------- Server locale in un thread ----------
class GestoreSilenzioso(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):  # niente log a ogni richiesta
        pass


def avvia_server():
    gestore = functools.partial(GestoreSilenzioso, directory=str(CARTELLA))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), gestore)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server, f"http://127.0.0.1:{server.server_address[1]}/"


def apri_browser(p):
    for canale in ("msedge", "chrome", None):
        try:
            return p.chromium.launch(channel=canale, headless=True) if canale else p.chromium.launch(headless=True)
        except Exception:
            continue
    raise RuntimeError("Nessun browser disponibile: esegui 'python -m playwright install chromium'.")


# ---------- Azioni sulla pagina ----------
class Sito:
    def __init__(self, pagina, url):
        self.p = pagina
        self.url = url
        self.errori_console = []
        pagina.on("console", lambda m: m.type == "error" and self.errori_console.append(m.text))
        pagina.on("pageerror", lambda e: self.errori_console.append(str(e)))

    def ricarica(self):
        self.p.goto(self.url)
        self.p.wait_for_selector("#search-input:not([disabled])")

    def aggiungi(self, testo, nome_atteso):
        self.p.fill("#search-input", testo)
        primo = self.p.locator("#suggestions .sugg-nome").first
        assert primo.inner_text() == nome_atteso, f"cercando '{testo}' il primo è '{primo.inner_text()}'"
        self.p.press("#search-input", "Enter")

    def pin(self, componente, pin):
        # si clicca il cerchio del pin, come farebbe una persona
        return self.p.locator(f'g.bb-pin[aria-label="{componente}, pin {pin}"] circle')

    def collega(self, pin_a, pin_b):
        self.pin(*pin_a).click()
        self.pin(*pin_b).click()

    def messaggio(self):
        h = self.p.locator(".bb-hint")
        return h.get_attribute("data-livello"), h.inner_text()

    def numero_fili(self):
        return self.p.locator("path.bb-filo").count(), self.p.locator("#wire-list li").count()


ESP32 = "ESP32 DevKit V1 (30 pin)"
BME = "BME280 (modulo)"
LED = "LED generico 5 mm"
HCSR04 = "HC-SR04 sensore a ultrasuoni"

# (descrizione, componenti da cercare, pin scheda, pin componente, livello atteso)
CASI = [
    ("GPIO21 -> SDA del BME280", [("esp32", ESP32), ("bme280", BME), ("led", LED)], (ESP32, "GPIO21"), (BME, "SDA"), "ok"),
    ("GPIO22 -> SDA del BME280", [("esp32", ESP32), ("bme280", BME)], (ESP32, "GPIO22"), (BME, "SDA"), "errore"),
    ("5V -> VCC del BME280", [("esp32", ESP32), ("bme280", BME)], (ESP32, "5V"), (BME, "VCC"), "errore"),
    # GPIO6-11 (flash) non esistono sulla scheda a 30 pin: si prova GPIO1, che è solo TX della seriale
    ("GPIO1 (TX0) -> anodo del LED", [("esp32", ESP32), ("led", LED)], (ESP32, "GPIO1"), (LED, "ANODE"), "errore"),
    ("GPIO34 -> anodo del LED", [("esp32", ESP32), ("led", LED)], (ESP32, "GPIO34"), (LED, "ANODE"), "errore"),
    ("ECHO dell'HC-SR04 -> GPIO4", [("esp32", ESP32), ("hc-sr04", HCSR04)], (ESP32, "GPIO4"), (HCSR04, "ECHO"), "avviso"),
]


def main():
    server, url = avvia_server()
    falliti = 0
    with sync_playwright() as p:
        browser = apri_browser(p)
        sito = Sito(browser.new_page(), url)
        # Collegamento solo da tastiera: focus sul pin e Invio
        try:
            sito.ricarica()
            sito.aggiungi("esp32", ESP32)
            sito.aggiungi("bme280", BME)
            for pin in [(ESP32, "GPIO21"), (BME, "SDA")]:
                sito.p.locator(f'g.bb-pin[aria-label="{pin[0]}, pin {pin[1]}"]').focus()
                sito.p.keyboard.press("Enter")
            assert sito.messaggio()[0] == "ok" and sito.numero_fili() == (1, 1), f"esito {sito.messaggio()}"
            print("OK      collegamento da tastiera (focus + Invio)")
        except AssertionError as e:
            falliti += 1
            print(f"FALLITO collegamento da tastiera: {e}")

        for descrizione, componenti, pin_mcu, pin_comp, atteso in CASI:
            try:
                sito.ricarica()
                for testo, nome in componenti:
                    sito.aggiungi(testo, nome)
                sito.collega(pin_mcu, pin_comp)
                livello, testo = sito.messaggio()
                fili_svg, fili_elenco = sito.numero_fili()
                assert livello == atteso, f"livello '{livello}' invece di '{atteso}' ({testo})"
                attesi = 0 if atteso == "errore" else 1
                assert fili_svg == attesi and fili_elenco == attesi, \
                    f"fili disegnati {fili_svg}, in elenco {fili_elenco}, attesi {attesi}"
                print(f"OK      {descrizione}: {livello} - {testo}")
            except AssertionError as e:
                falliti += 1
                print(f"FALLITO {descrizione}: {e}")
        browser.close()
    server.shutdown()

    if sito.errori_console:
        falliti += 1
        print("FALLITO errori in console:", *sito.errori_console, sep="\n  ")
    print(f"\n{len(CASI) + 1 - falliti} test superati, {falliti} falliti.")
    raise SystemExit(1 if falliti else 0)


if __name__ == "__main__":
    main()
