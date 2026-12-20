"""Indirizzi leggibili delle schede di patrimonio.postilva.it (Antonio, 20/12/2026).

Ogni scheda ha un indirizzo fatto di quartiere e nome, per esempio
    /tamburi/ex-istituto-fs-nitti        (prima: /#edificio-202-220)

Gli indirizzi stanno in dati/indirizzi.csv e, una volta dati, **non cambiano più**: girano già
nei messaggi e nei post. Questo modulo aggiunge solo quelli delle schede nuove. Se un indirizzo va
cambiato a mano, si scrive il nuovo in `indirizzo` e si sposta il vecchio in `vecchi` (separati da
spazi): il sito porta i vecchi sul nuovo. I link con il codice catastale (#edificio-…) funzionano
sempre.

Uso: lo chiama scripts/build_sito.py; da solo
    python3 scripts/indirizzi.py       stampa gli indirizzi
"""
import csv, os, re, unicodedata

RADICE = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
FILE = os.path.join(RADICE, "dati/indirizzi.csv")
CAMPI = ["id", "indirizzo", "vecchi"]

# pagine del sito: un quartiere non può chiamarsi così
RISERVATI = {"mappa", "come-lavoriamo", "privacy", "scheda-di-esempio", "assets", "dati", "img", "_vercel"}
QUARTIERI = {"Quartiere Paolo VI": "Paolo VI"}  # nomi di OpenStreetMap da ricondurre al quartiere
TIPO = {"negozi": "negozio", "laboratori": "laboratorio", "magazzini": "magazzino", "uffici": "ufficio", "scuole": "scuola",
        "industriali": "capannone", "sport": "impianto-sportivo", "ruderi": "rudere", "altro": "locale"}
VUOTE = {"di", "del", "della", "dei", "delle", "e", "il", "la", "lo", "le", "i", "gli", "in", "a", "al", "alla", "sul", "sulla",
         "nel", "nella", "con", "per", "un", "una", "da", "dal", "dalla"}
MAX_PAROLE = 6  # parole piene (le parole vuote non contano)
STRADE = {"via", "viale", "piazza", "piazzale", "corso", "vico", "largo", "strada", "contrada"}


def pulisci(t):
    """«Ex istituto «F.S. Nitti»» -> ex-istituto-fs-nitti"""
    t = t.replace("°", " ").replace("’", "'")
    t = unicodedata.normalize("NFKD", t).encode("ascii", "ignore").decode().lower()
    t = re.sub(r"\b([a-z])\.(?=[a-z]\.)", r"\1", t)  # sigle puntate: f.s. -> fs
    t = re.sub(r"\b([a-z])\.", r"\1", t)
    t = t.replace("'", "-")
    return re.sub(r"[^a-z0-9]+", "-", t).strip("-")


def corto(parole):
    """al massimo MAX_PAROLE parole piene; se il nome è più lungo si taglia e non si lascia in fondo
    una parola vuota o un «via» senza nome"""
    piene, p = 0, []
    for w in parole:
        if w not in VUOTE:
            piene += 1
        if piene > MAX_PAROLE:
            break
        p.append(w)
    tagliato = len(p) < len(parole)
    while p and (p[-1] in VUOTE or (tagliato and p[-1] in STRADE)):
        p.pop()
    return p


def proposta(p):
    """indirizzo proposto per una scheda (proprietà della feature): quartiere/nome"""
    z = p.get("quartiere") or (p.get("zona") or {}).get("nome") or ""
    z = pulisci(QUARTIERI.get(z, z)) or "taranto"
    if z in RISERVATI:
        z = z + "-quartiere"
    nome = p.get("nome") or (p.get("online") or {}).get("nome_probabile") or ""
    nome = re.split(r" – | - | \(| · |\?", nome)[0].strip()
    if nome:
        base = "-".join(corto(pulisci(nome).split("-")))
    else:  # senza nome: tipo di locale e via vicina («negozio-via-duomo»)
        via = pulisci((p.get("via_vicina") or {}).get("nome") or "")
        base = TIPO.get(p.get("tipo_bene"), "locale") + ("-" + "-".join(corto(via.split("-"))) if via else "-" + pulisci(p["id"]))
    return z + "/" + base


def leggi():
    if not os.path.exists(FILE):
        return []
    with open(FILE, encoding="utf-8") as f:
        return list(csv.DictReader(f))


def assegna(feats):
    """Mette `indirizzo` (e `vecchi`, se ci sono) nelle proprietà delle feature. Le schede senza indirizzo
    ne ricevono uno nuovo, unico, che si scrive in dati/indirizzi.csv. Restituisce quante sono nuove."""
    righe = leggi()
    per_id = {r["id"]: r for r in righe}
    usati = set()
    for r in righe:
        usati.add(r["indirizzo"])
        usati.update((r.get("vecchi") or "").split())
    nuovi = 0
    for f in feats:  # stesso ordine del sito (zona, via, foglio, particella): «-2», «-3» vanno lungo la via
        p = f["properties"]
        r = per_id.get(p["id"])
        if not r:
            base = proposta(p)
            ind, n = base, 2
            while ind in usati:
                ind, n = f"{base}-{n}", n + 1
            r = {"id": p["id"], "indirizzo": ind, "vecchi": ""}
            righe.append(r)
            per_id[p["id"]] = r
            usati.add(ind)
            nuovi += 1
        p["indirizzo_web"] = r["indirizzo"]
        if (r.get("vecchi") or "").split():
            p["indirizzi_vecchi"] = r["vecchi"].split()
    if nuovi:
        righe.sort(key=lambda r: (r["indirizzo"]))
        with open(FILE, "w", encoding="utf-8", newline="") as f:
            w = csv.DictWriter(f, fieldnames=CAMPI, lineterminator="\n")
            w.writeheader()
            for r in righe:
                w.writerow({k: r.get(k, "") for k in CAMPI})
    return nuovi


if __name__ == "__main__":
    for r in leggi():
        print(f'{r["id"]:12} /{r["indirizzo"]}' + (f'   (vecchi: {r["vecchi"]})' if r.get("vecchi") else ""))
