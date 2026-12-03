"""Importa un componente da una libreria di simboli di KiCad (https://gitlab.com/kicad/libraries/kicad-symbols).

Licenza dei dati KiCad: CC BY-SA 4.0, con un'eccezione che permette di usarli liberamente nei
progetti elettronici. Lo script salva fonte e licenza in tools/importati/components.csv.

Uso:
    python tools/importa_kicad.py SORGENTE [--simbolo NOME] [--id ID] [--categoria CATEGORIA]

SORGENTE è un file .kicad_sym oppure il suo URL, ad esempio:
    https://gitlab.com/kicad/libraries/kicad-symbols/-/raw/master/Sensor.kicad_symdir/BME280.kicad_sym

Attenzione: i simboli KiCad descrivono il CHIP, non il modulo che si compra (con regolatore,
resistenze di pull-up, meno pin). Per questo ogni componente importato va rivisto a mano.
Vantaggio rispetto a Fritzing: ogni pin ha un tipo elettrico (input, output, power_in...).
"""

import argparse

from normalizza import TIPI_KICAD, normalizza, salva, scarica_o_leggi, slug, stampa_rapporto, tipo_da_nome

LICENZA = "CC BY-SA 4.0 con eccezione per i progetti (KiCad)"


# ---------- Lettore minimo del formato S-expression di KiCad: (simbolo "testo" (figlio ...)) ----------
def tokenizza(testo):
    i, n = 0, len(testo)
    while i < n:
        ch = testo[i]
        if ch in "()":
            yield ch
            i += 1
        elif ch.isspace():
            i += 1
        elif ch == '"':
            j, parti = i + 1, []
            while testo[j] != '"':
                if testo[j] == "\\":
                    j += 1
                parti.append(testo[j])
                j += 1
            yield ("str", "".join(parti))
            i = j + 1
        else:
            j = i
            while j < n and not testo[j].isspace() and testo[j] not in '()"':
                j += 1
            yield testo[i:j]
            i = j


def analizza(testo):
    pila = [[]]
    for t in tokenizza(testo):
        if t == "(":
            pila.append([])
        elif t == ")":
            fatto = pila.pop()
            pila[-1].append(fatto)
        else:
            pila[-1].append(t[1] if isinstance(t, tuple) else t)
    return pila[0][0]


def figli(nodo, nome):
    return [x for x in nodo if isinstance(x, list) and x and x[0] == nome]


def valore(nodo, nome):
    f = figli(nodo, nome)
    return f[0][1] if f and len(f[0]) > 1 else ""


def pin_di(simbolo):
    """Tutti i pin del simbolo, anche quelli dentro i sotto-simboli (unità)."""
    risultato = []
    for x in simbolo:
        if isinstance(x, list) and x:
            if x[0] == "pin":
                risultato.append((valore(x, "name"), x[1]))
            elif x[0] == "symbol":
                risultato.extend(pin_di(x))
    return risultato


def leggi_simbolo(testo, nome_cercato=None):
    libreria = analizza(testo)
    simboli = {s[1]: s for s in figli(libreria, "symbol")}
    if not simboli:
        raise SystemExit("Nessun simbolo nel file.")
    if nome_cercato is None:
        if len(simboli) > 1:
            raise SystemExit("Il file contiene più simboli, scegline uno con --simbolo: " + ", ".join(simboli))
        nome_cercato = next(iter(simboli))
    if nome_cercato not in simboli:
        raise SystemExit(f"Simbolo '{nome_cercato}' non trovato. Disponibili: " + ", ".join(simboli))
    s = simboli[nome_cercato]
    proprieta = {p[1]: p[2] for p in figli(s, "property") if len(p) > 2}
    pins = pin_di(s)
    genitore = valore(s, "extends")
    if not pins and genitore in simboli:  # simbolo che "estende" un altro: i pin sono nel genitore
        pins = pin_di(simboli[genitore])
    return nome_cercato, proprieta, pins


def tipo_pin(nome, tipo_kicad):
    # prima il nome (GND, VCC, SDA, SCL sono sicuri), poi il tipo elettrico di KiCad
    dal_nome = tipo_da_nome(nome)
    if dal_nome in ("gnd", "vcc", "sda", "scl"):
        return dal_nome
    if tipo_kicad in ("power_in", "power_out"):
        return "gnd" if "GND" in nome.upper() or "VSS" in nome.upper() else "vcc"
    if tipo_kicad == "no_connect":
        return None
    return TIPI_KICAD.get(tipo_kicad) or dal_nome


def main():
    ap = argparse.ArgumentParser(description="Importa un componente da una libreria di simboli KiCad.")
    ap.add_argument("sorgente", help="file .kicad_sym o URL")
    ap.add_argument("--simbolo", help="nome del simbolo, se il file ne contiene più di uno")
    ap.add_argument("--id", help="id da usare nei CSV (predefinito: dal nome del simbolo)")
    ap.add_argument("--categoria", default="", help="sensore, display, attuatore o input")
    a = ap.parse_args()

    nome, proprieta, pins_kicad = leggi_simbolo(scarica_o_leggi(a.sorgente), a.simbolo)
    descrizione = proprieta.get("Description", "")
    pins = [(n, tipo_pin(n, t), f"KiCad: {t}") for n, t in pins_kicad if t != "no_connect"]
    componente, pin_norm, motivi = normalizza(
        a.id or slug(nome), nome, a.categoria, pins, descrizione,
        fonte=f"KiCad: {a.sorgente}", licenza=LICENZA,
        note=f"{descrizione} Datasheet: {proprieta.get('Datasheet', '')}"[:250],
    )
    salva(componente, pin_norm)
    stampa_rapporto(componente, pin_norm, motivi)


if __name__ == "__main__":
    main()
