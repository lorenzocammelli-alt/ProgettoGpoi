"""Funzioni comuni agli script importa_*.py.

Trasformano un componente letto da una fonte esterna (Fritzing, KiCad) nel nostro schema
(le colonne di data/components.csv e data/pins.csv) e lo salvano in tools/importati/,
MAI direttamente in data/: ogni dato importato va rivisto a mano prima di copiarlo lì.

Ogni componente ha una colonna "da_rivedere" con l'elenco di ciò che manca o è incerto.
"""

import csv
import pathlib
import re
import sys
import urllib.request

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

CARTELLA_IMPORTATI = pathlib.Path(__file__).resolve().parent / "importati"
CAMPI_COMPONENTI = ["id", "nome", "categoria", "alim_min_v", "alim_max_v", "logica_v", "interfaccia", "chip", "note",
                    "fonte", "licenza", "da_rivedere"]
CAMPI_PIN = ["id_componente", "nome_pin", "tipo", "note"]
CATEGORIE = {"sensore", "display", "attuatore", "input", "modulo"}

# Nomi di pin riconosciuti con sicurezza
NOMI_GND = {"GND", "VSS", "GROUND", "0V", "-", "V-", "GND1", "GND2", "AGND", "DGND"}
NOMI_VCC = {"VCC", "VDD", "VIN", "V+", "+", "3V3", "3.3V", "5V", "+5V", "+3V3", "VBUS", "POWER", "VDDIO", "VS", "AVDD", "DVDD"}
# Nomi di segnale riconosciuti (dal punto di vista del componente)
NOMI_SEGNALE = {
    "SDA": "sda", "SCL": "scl",
    "OUT": "gpio_in", "DOUT": "gpio_in", "DO": "gpio_in", "ECHO": "gpio_in", "INT": "gpio_in", "IRQ": "gpio_in",
    "IN": "gpio_out", "TRIG": "gpio_out", "EN": "gpio_out",
    "DATA": "gpio_bidir", "DQ": "gpio_bidir", "SIG": "gpio_bidir",
    "AO": "gpio_analog_in", "A0": "gpio_analog_in", "AOUT": "gpio_analog_in",
    "PWM": "gpio_pwm",
}
# Nomi che possono essere I2C o SPI a seconda di come si usa il componente
NOMI_AMBIGUI = {"SDI", "SDO", "SCK", "SCLK", "CS", "CSB", "MOSI", "MISO", "SS", "SDIO"}

# Tipo elettrico di KiCad -> nostro tipo (dal punto di vista del componente)
TIPI_KICAD = {
    "input": "gpio_out",          # il componente riceve: la scheda deve pilotare un'uscita
    "output": "gpio_in",          # il componente manda un segnale alla scheda
    "tri_state": "gpio_in",
    "open_collector": "gpio_in",
    "open_emitter": "gpio_in",
    "bidirectional": "gpio_bidir",
    "passive": "passivo",
}


def scarica_o_leggi(sorgente):
    """Legge un file locale oppure scarica un URL (http/https). Ritorna il testo."""
    if re.match(r"https?://", sorgente):
        richiesta = urllib.request.Request(sorgente, headers={"User-Agent": "BreadboardHelper-importatore"})
        with urllib.request.urlopen(richiesta, timeout=30) as r:
            return r.read().decode("utf-8")
    return pathlib.Path(sorgente).read_text(encoding="utf-8")


def slug(testo):
    """'HC-SR04 Ultrasonic Sensor' -> 'hc_sr04_ultrasonic_sensor'"""
    return re.sub(r"[^a-z0-9]+", "_", testo.lower()).strip("_")[:40]


def tensioni_da_testo(testo):
    """Cerca un intervallo di tensione nel testo: '1.71-3.6V' -> (1.71, 3.6); 'operates at 5V' -> (5, 5)."""
    t = testo.replace(",", ".")
    m = re.search(r"(\d+(?:\.\d+)?)\s*V?\s*(?:-|–|to|~)\s*(\d+(?:\.\d+)?)\s*V\b", t, re.IGNORECASE)
    if m:
        a, b = float(m.group(1)), float(m.group(2))
        if 0 < a <= b <= 24:
            return a, b
    m = re.search(r"\b(\d+(?:\.\d+)?)\s*V(?:DC)?\b", t)
    if m and 0 < float(m.group(1)) <= 24:
        v = float(m.group(1))
        return v, v
    return None, None


def tipo_da_nome(nome):
    """Tipo del pin ricavato dal solo nome. None se non si capisce."""
    n = nome.strip().upper()
    if n in NOMI_GND:
        return "gnd"
    if n in NOMI_VCC:
        return "vcc"
    return NOMI_SEGNALE.get(n)


def normalizza(id_comp, nome, categoria, pins_grezzi, testo_tensioni, fonte, licenza, note=""):
    """
    pins_grezzi: lista di (nome_pin, tipo_proposto_o_None, nota).
    Ritorna (componente, pins, motivi_da_rivedere).
    """
    motivi = []
    pins, visti = [], set()
    for nome_pin, tipo, nota in pins_grezzi:
        nome_pin = nome_pin.strip()
        if not nome_pin or nome_pin.upper() in ("NC", "N/C", "~"):
            continue
        if nome_pin.upper() in visti:          # due pin GND -> uno solo, come sui moduli
            continue
        visti.add(nome_pin.upper())
        if nome_pin.upper() in NOMI_AMBIGUI:
            motivi.append(f"{nome_pin}: può essere I2C o SPI, scegli il tipo")
        if not tipo:
            motivi.append(f"{nome_pin}: tipo del pin sconosciuto")
        pins.append({"id_componente": id_comp, "nome_pin": nome_pin, "tipo": tipo or "", "note": nota})

    tipi = [p["tipo"] for p in pins]
    if "gnd" not in tipi:
        motivi.append("manca un pin GND")
    if "vcc" not in tipi:
        motivi.append("manca un pin VCC")
    if tipi.count("vcc") > 1:
        motivi.append("più pin di alimentazione: su un modulo di solito ce n'è uno")
    if ("sda" in tipi) != ("scl" in tipi):
        motivi.append("c'è solo uno tra SDA e SCL")

    vmin, vmax = tensioni_da_testo(testo_tensioni)
    if vmin is None:
        motivi.append("tensioni di alimentazione non trovate")
    if categoria not in CATEGORIE:
        motivi.append("categoria da scegliere (sensore, display, attuatore, input)")
    motivi.append("logica_v da compilare (tensione dei segnali verso la scheda)")
    motivi.append("dati da verificare sul datasheet del modulo che hai in mano")

    interfaccia = "I2C" if "sda" in tipi else "GPIO" if tipi else ""
    componente = {
        "id": id_comp, "nome": nome, "categoria": categoria if categoria in CATEGORIE else "",
        "alim_min_v": fmt(vmin), "alim_max_v": fmt(vmax), "logica_v": "",
        "interfaccia": interfaccia, "chip": "", "note": note,
        "fonte": fonte, "licenza": licenza, "da_rivedere": "; ".join(motivi),
    }
    return componente, pins, motivi


def fmt(v):
    if v is None:
        return ""
    return str(int(v)) if v == int(v) else str(v)


def salva(componente, pins):
    """Aggiunge (o sostituisce, se l'id c'è già) il componente nei CSV di tools/importati/."""
    CARTELLA_IMPORTATI.mkdir(exist_ok=True)
    _riscrivi(CARTELLA_IMPORTATI / "components.csv", CAMPI_COMPONENTI, "id", componente["id"], [componente])
    _riscrivi(CARTELLA_IMPORTATI / "pins.csv", CAMPI_PIN, "id_componente", componente["id"], pins)


def _riscrivi(percorso, campi, chiave, valore, nuove):
    righe = []
    if percorso.exists():
        with open(percorso, encoding="utf-8", newline="") as f:
            righe = [r for r in csv.DictReader(f) if r[chiave] != valore]
    with open(percorso, "w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=campi)
        w.writeheader()
        w.writerows(righe + nuove)


def stampa_rapporto(componente, pins, motivi):
    print(f"\n== {componente['nome']}  (id: {componente['id']})")
    print(f"   fonte: {componente['fonte']}  —  licenza: {componente['licenza']}")
    print(f"   alimentazione: {componente['alim_min_v'] or '?'} - {componente['alim_max_v'] or '?'} V")
    for p in pins:
        print(f"   pin {p['nome_pin']:<8} -> {p['tipo'] or '???'}")
    print("   DA RIVEDERE:")
    for m in motivi:
        print(f"     - {m}")
    print(f"   Salvato in {CARTELLA_IMPORTATI}. Controllalo e poi copia le righe in data/ a mano.")
