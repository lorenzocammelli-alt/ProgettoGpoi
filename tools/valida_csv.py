"""Controlla i CSV della cartella data/ prima di pubblicarli.

Uso, dalla cartella del progetto:
    python tools/valida_csv.py            (controlla data/)
    python tools/valida_csv.py CARTELLA   (controlla i CSV di un'altra cartella)

Stampa gli ERRORI (dati sbagliati: il sito potrebbe non funzionare) e gli AVVISI (dati sospetti da controllare).
Esce con codice 1 se ci sono errori, così si può usare anche in automatico.
"""

import csv
import pathlib
import re
import sys
from collections import Counter

sys.stdout.reconfigure(encoding="utf-8", errors="replace")
DATA = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else pathlib.Path(__file__).resolve().parent.parent / "data"

CATEGORIE = {"microcontrollore", "sensore", "display", "attuatore", "input", "modulo"}
STATI_MCU = {"ok", "attenzione", "input_only", "vietato"}
QUANDO_ACCESSORI = {"sempre", "logica_alta", "scheda_5v"}
# components.csv, colonna montaggio: vuoto = una fila di pin sulla breadboard,
# canale = a cavallo del canale (prima metà dei pin in alto, seconda metà in basso),
# fuori = accanto alla breadboard (connettore femmina, cavo o pin che non entrano), si collega con i cavetti
MONTAGGI = {"", "canale", "fuori"}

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
    pinout = leggi("pinout_schede.csv")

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

    # ---------- Disposizione dei pin delle schede ----------
    per_id = {c["id"]: c for c in componenti}
    duplicati([(r["id_scheda"], r["posizione"], r["fila"]) for r in pinout], "pinout_schede.csv: posizione")
    for r in pinout:
        dove = f"pinout_schede.csv: {r['id_scheda']} posizione {r['posizione']} fila {r['fila']}"
        scheda = per_id.get(r["id_scheda"])
        if not scheda or scheda["categoria"] != "microcontrollore":
            errori.append(f"{dove}: '{r['id_scheda']}' non è un microcontrollore di components.csv.")
            continue
        if r["pin"] and (scheda["chip"], r["pin"]) not in {(m["chip"], m["pin"]) for m in mcu}:
            errori.append(f"{dove}: il pin '{r['pin']}' non esiste in mcu_capabilities.csv per il chip '{scheda['chip']}'.")
        # fila b-i = scheda sulla breadboard; alto/basso = connettori di una scheda accanto alla breadboard (Uno)
        if r["fila"] in ("alto", "basso"):
            if numero(r["posizione"], f"{dove} posizione") is None:
                errori.append(f"{dove}: posizione vuota (decimi di pollice dal bordo con l'USB).")
        elif r["fila"] not in list("bcdefghi"):
            errori.append(f"{dove}: fila non valida (da b a i sulla breadboard, oppure alto/basso per i connettori).")
        elif not r["posizione"].isdigit() or int(r["posizione"]) < 1:
            errori.append(f"{dove}: posizione non valida (numero da 1 in su).")
    # una scheda o sta sulla breadboard o sta accanto, non tutte e due
    for scheda in {r["id_scheda"] for r in pinout}:
        file = {r["fila"] in ("alto", "basso") for r in pinout if r["id_scheda"] == scheda}
        if len(file) > 1:
            errori.append(f"pinout_schede.csv: {scheda} mescola file della breadboard (b-i) e connettori (alto/basso).")
        if not r["pin"] and not r["etichetta"]:
            avvisi.append(f"{dove}: pin senza id e senza etichetta.")
    # pin di segnale ripetuti sulla stessa scheda (GND e alimentazioni possono ripetersi)
    ripetibili = {"GND", "3V3", "5V", "VBUS"}
    duplicati([(r["id_scheda"], r["pin"]) for r in pinout if r["pin"] and r["pin"] not in ripetibili],
              "pinout_schede.csv: GPIO")

    # ---------- Indirizzi I2C ----------
    for c in componenti:
        indirizzi = [a for a in c.get("indirizzo_i2c", "").split("|") if a]
        for a in indirizzi:
            if not re.fullmatch(r"0x[0-9A-Fa-f]{2}", a):
                errori.append(f"components.csv: {c['id']}: indirizzo I2C '{a}' non valido (es. 0x76).")
        ha_i2c = any(p["id_componente"] == c["id"] and p["tipo"] == "sda" for p in pins)
        if ha_i2c and not indirizzi:
            avvisi.append(f"components.csv: {c['id']}: è un dispositivo I2C ma manca indirizzo_i2c.")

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
        # I componenti senza pin VCC (LED, pulsanti, tastierini...) hanno alim_min_v e alim_max_v = 0
        passivo = not vmax
        if "gnd" not in tipi and not passivo:
            errori.append(f"{dove}: manca un pin GND.")
        if "vcc" not in tipi and not passivo:
            errori.append(f"{dove}: manca un pin VCC (se non serve, metti alim_min_v e alim_max_v a 0).")
        if "vcc" in tipi and (vmin is None or vmax is None or vmax == 0):
            errori.append(f"{dove}: ha un pin VCC ma alim_min_v/alim_max_v sono vuote o zero.")
        if ("sda" in tipi) != ("scl" in tipi):
            errori.append(f"{dove}: ha solo uno tra SDA e SCL.")
        if c.get("montaggio", "") not in MONTAGGI:
            errori.append(f"{dove}: montaggio '{c['montaggio']}' non valido (vuoto, canale o fuori).")
        if c.get("montaggio") == "canale" and len(tipi) % 2:
            errori.append(f"{dove}: va a cavallo del canale ma ha un numero dispari di pin ({len(tipi)}).")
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
