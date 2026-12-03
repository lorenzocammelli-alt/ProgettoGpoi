"""Importa un componente da un file .fzp di Fritzing (https://github.com/fritzing/fritzing-parts).

Licenza dei dati Fritzing: CC BY-SA 3.0 (attribuzione e stessa licenza). Lo script salva
la fonte e la licenza nella colonna "fonte"/"licenza" di tools/importati/components.csv.

Uso:
    python tools/importa_fritzing.py SORGENTE [--id ID] [--categoria CATEGORIA]

SORGENTE è un file .fzp oppure il suo URL, ad esempio:
    https://raw.githubusercontent.com/fritzing/fritzing-parts/develop/core/hc-sr04_bf8299a_002.fzp

Il file .fzp contiene il nome del componente e i nomi dei pin (connettori), ma non il loro tipo
elettrico né le tensioni: il tipo si ricava dal nome del pin, le tensioni dalla descrizione.
"""

import argparse
import html
import re
import xml.etree.ElementTree as ET

from normalizza import normalizza, salva, scarica_o_leggi, slug, stampa_rapporto, tipo_da_nome

LICENZA = "CC BY-SA 3.0 (Fritzing)"


def testo_semplice(valore):
    """La descrizione di Fritzing è HTML: tolgo i tag."""
    testo = html.unescape(valore or "")
    testo = re.sub(r"<style.*?</style>", " ", testo, flags=re.DOTALL | re.IGNORECASE)  # niente CSS
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", testo)).strip()


def leggi_fzp(testo):
    radice = ET.fromstring(testo)
    titolo = (radice.findtext("title") or "").strip()
    descrizione = testo_semplice(radice.findtext("description"))
    proprieta = {p.get("name", "").lower(): (p.text or "").strip() for p in radice.iter("property")}
    pins = []
    for c in radice.iter("connector"):
        nome = (c.get("name") or "").strip()
        nota = (c.findtext("description") or "").strip()
        nota = "" if nota.upper() == nome.upper() else nota
        pins.append((nome, tipo_da_nome(nome), nota))
    # le tensioni a volte sono in una proprietà, altrimenti nella descrizione
    # (o nella descrizione del pin di alimentazione, es. "Supply voltage (3-5V)")
    note_alimentazione = [nota for nome, tipo, nota in pins if tipo == "vcc"]
    testo_tensioni = " ".join([proprieta.get("voltage", ""), *note_alimentazione, descrizione])
    return titolo, descrizione, pins, testo_tensioni


def main():
    ap = argparse.ArgumentParser(description="Importa un componente da un file .fzp di Fritzing.")
    ap.add_argument("sorgente", help="file .fzp o URL")
    ap.add_argument("--id", help="id da usare nei CSV (predefinito: dal titolo)")
    ap.add_argument("--categoria", default="", help="sensore, display, attuatore o input")
    a = ap.parse_args()

    titolo, descrizione, pins, testo_tensioni = leggi_fzp(scarica_o_leggi(a.sorgente))
    id_comp = a.id or slug(titolo)
    componente, pin_norm, motivi = normalizza(
        id_comp, titolo, a.categoria, pins, testo_tensioni,
        fonte=f"Fritzing: {a.sorgente}", licenza=LICENZA, note=descrizione[:200],
    )
    salva(componente, pin_norm)
    stampa_rapporto(componente, pin_norm, motivi)


if __name__ == "__main__":
    main()
