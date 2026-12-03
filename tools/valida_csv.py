"""Controlla i CSV della cartella data/ prima di pubblicarli.

Uso, dalla cartella del progetto:
    python tools/valida_csv.py            (controlla data/)
    python tools/valida_csv.py CARTELLA   (controlla i CSV di un'altra cartella)

Stampa gli ERRORI (dati sbagliati: il sito potrebbe non funzionare) e gli AVVISI (dati sospetti da controllare).
Esce con codice 1 se ci sono errori, così si può usare anche in automatico.
"""

import csv
import pathlib
import sys
from collections import Counter

sys.stdout.reconfigure(encoding="utf-8", errors="replace")
DATA = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else pathlib.Path(__file__).resolve().parent.parent / "data"

CATEGORIE = {"microcontrollore", "sensore", "display", "attuatore", "input"}
STATI_MCU = {"ok", "attenzione", "input_only", "vietato"}
QUANDO_ACCESSORI = {"sempre", "logica_alta"}
# Componenti che non hanno bisogno di un pin VCC (si alimentano dal GPIO o non si alimentano)
SENZA_VCC = {"led", "pushbutton", "buzzer_active"}

errori, avvisi = [], []


def leggi(nome):
    with open(DATA / nome, encoding="utf-8", newline="") as f:
        righe = list(csv.DictReader(f))
    # spazi attorno ai valori, come fa data.js
    return [{k.strip(): (v or "").strip() for k, v in r.items()} for r in righe]


def numero(valore, dove):
    """Converte in float; testo vuoto -> None; altrimenti segnala l'errore."""
    if valore == "":
        return None
    try:
        return float(valore)
    except ValueError:
        errori.append(f"{dove}: '{valore}' non è un numero.")
        return None


def duplicati(chiavi, cosa):
    for chiave, n in Counter(chiavi).items():
        if n > 1:
            errori.append(f"{cosa} duplicato: {chiave} ({n} volte).")


def controlla():
    componenti = leggi("components.csv")
    pins = leggi("pins.csv")
    mcu = leggi("mcu_capabilities.csv")
    regole = leggi("interface_rules.csv")
    accessori = leggi("accessori.csv")

    # ---------- Chiavi ----------
    ids = {c["id"] for c in componenti}
    duplicati([c["id"] for c in componenti], "components.csv: id")
    duplicati([(p["id_componente"], p["nome_pin"]) for p in pins], "pins.csv: pin")
    duplicati([(r["chip"], r["pin"]) for r in mcu], "mcu_capabilities.csv: pin")
    duplicati([r["tipo_pin_componente"] for r in regole], "interface_rules.csv: tipo")

    for p in pins:
        if p["id_componente"] not in ids:
            errori.append(f"pins.csv: il componente '{p['id_componente']}' non esiste in components.csv.")
    chip_con_pin = {r["chip"] for r in mcu}
    chip_usati = {c["chip"] for c in componenti if c["categoria"] == "microcontrollore"}
    for c in componenti:
        if c["categoria"] == "microcontrollore" and c["chip"] not in chip_con_pin:
            errori.append(f"components.csv: nessun pin in mcu_capabilities.csv per il chip '{c['chip']}' ({c['id']}).")
    for chip in chip_con_pin - chip_usati:
        avvisi.append(f"mcu_capabilities.csv: il chip '{chip}' non è usato da nessun microcontrollore.")
    pin_esistenti = {(p["id_componente"], p["nome_pin"]) for p in pins}
    for a in accessori:
        if (a["id_componente"], a["nome_pin"]) not in pin_esistenti:
            errori.append(f"accessori.csv: il pin {a['id_componente']}.{a['nome_pin']} non esiste in pins.csv.")
        if a["quando"] not in QUANDO_ACCESSORI:
            errori.append(f"accessori.csv: 'quando' = '{a['quando']}' non valido ({', '.join(sorted(QUANDO_ACCESSORI))}).")

    # ---------- Tipi dei pin e funzioni ----------
    tipi_regole = {r["tipo_pin_componente"] for r in regole}
    for p in pins:
        if p["tipo"] not in tipi_regole:
            errori.append(f"pins.csv: tipo '{p['tipo']}' di {p['id_componente']}.{p['nome_pin']} manca in interface_rules.csv.")
    funzioni_mcu = {f.strip() for r in mcu for f in r["funzioni"].split(";") if f.strip()}
    for r in regole:
        for f in filter(None, (x.strip() for x in r["funzione_mcu_richiesta"].split("|"))):
            if f not in funzioni_mcu:
                avvisi.append(f"interface_rules.csv: la funzione '{f}' (tipo {r['tipo_pin_componente']}) non c'è su nessuna scheda.")
    for r in mcu:
        if r["stato"] not in STATI_MCU:
            errori.append(f"mcu_capabilities.csv: stato '{r['stato']}' non valido per {r['chip']}.{r['pin']}.")

    # ---------- Microcontrollori: GPIO duplicati e funzioni I2C ----------
    for chip in chip_con_pin:
        righe = [r for r in mcu if r["chip"] == chip]
        funz = Counter(f.strip() for r in righe for f in r["funzioni"].split(";"))
        for necessaria in ("GND", "I2C0_SDA", "I2C0_SCL"):
            if funz[necessaria] == 0:
                avvisi.append(f"mcu_capabilities.csv: il chip '{chip}' non ha nessun pin con {necessaria}.")
        if funz["POWER_3V3"] + funz["POWER_5V"] == 0:
            errori.append(f"mcu_capabilities.csv: il chip '{chip}' non ha pin di alimentazione.")
        # Un canale ADC o PWM con lo stesso nome su due pin è sospetto (es. ADC1_CH4 ripetuto)
        for f, n in funz.items():
            if n > 1 and f.startswith(("ADC1_CH", "ADC2_CH", "DAC", "TOUCH")):
                avvisi.append(f"mcu_capabilities.csv: '{f}' compare su {n} pin del chip '{chip}'.")

    # ---------- Componenti: VCC/GND e tensioni ----------
    pin_di = {}
    for p in pins:
        pin_di.setdefault(p["id_componente"], []).append(p)
    for c in componenti:
        dove = f"components.csv: {c['id']}"
        if c["categoria"] not in CATEGORIE:
            errori.append(f"{dove}: categoria '{c['categoria']}' non valida.")
        vmin = numero(c["alim_min_v"], f"{dove} alim_min_v")
        vmax = numero(c["alim_max_v"], f"{dove} alim_max_v")
        logica = numero(c["logica_v"], f"{dove} logica_v")
        if vmin is not None and vmax is not None and vmin > vmax:
            errori.append(f"{dove}: alim_min_v ({vmin}) maggiore di alim_max_v ({vmax}).")
        if any(v is not None and v < 0 for v in (vmin, vmax, logica)):
            errori.append(f"{dove}: tensione negativa.")
        if vmax and logica and logica > vmax:
            avvisi.append(f"{dove}: logica_v ({logica}) maggiore di alim_max_v ({vmax}).")
        if c["categoria"] == "microcontrollore":
            if logica not in (3.3, 5.0):
                avvisi.append(f"{dove}: logica_v ({logica}) diversa da 3.3 o 5 V.")
            continue

        tipi = [p["tipo"] for p in pin_di.get(c["id"], [])]
        if not tipi:
            errori.append(f"{dove}: nessun pin in pins.csv.")
            continue
        if "gnd" not in tipi:
            errori.append(f"{dove}: manca un pin GND.")
        if "vcc" not in tipi and c["id"] not in SENZA_VCC:
            errori.append(f"{dove}: manca un pin VCC (se non serve, aggiungi l'id a SENZA_VCC in questo script).")
        if "vcc" in tipi and (vmin is None or vmax is None or vmax == 0):
            errori.append(f"{dove}: ha un pin VCC ma alim_min_v/alim_max_v sono vuote o zero.")
        if ("sda" in tipi) != ("scl" in tipi):
            errori.append(f"{dove}: ha solo uno tra SDA e SCL.")
        if ("sda" in tipi) and "I2C" not in c["interfaccia"]:
            avvisi.append(f"{dove}: ha pin I2C ma l'interfaccia è '{c['interfaccia']}'.")


def main():
    controlla()
    for e in errori:
        print("ERRORE ", e)
    for a in avvisi:
        print("AVVISO ", a)
    print(f"\n{len(errori)} errori, {len(avvisi)} avvisi.")
    sys.exit(1 if errori else 0)


if __name__ == "__main__":
    main()
