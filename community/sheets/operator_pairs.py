"""Reconcile two explicit, current candidates in the same database transaction."""

import re
from copy import deepcopy
from uuid import uuid4

from .editorial import change, FIELDS, now
from .intake import clean, TERMS
from .positions import key

FIELDS_TO_COMPARE = (*FIELDS, "terms", "postal", "province", "country")


def comparable(field, value):
    if isinstance(value, list):
        if field == "phone":
            return sorted(re.sub(r"[ ().-]", "", s) for s in value)
        return sorted(value)
    return value


def conflicts(a, b):
    """Only ask for decisions when two nonempty values disagree."""
    return [
        k
        for k in FIELDS_TO_COMPARE
        if a.get(k) and b.get(k) and comparable(k, a[k]) != comparable(k, b[k])
    ]


def combine(a, b, decisions):
    """Build the result server-side. Never accept arbitrary replacements for agreements."""
    if not isinstance(decisions, dict) or set(decisions) != set(conflicts(a, b)):
        raise ValueError("Scegli un valore per ogni differenza.")
    result = {}
    for k in FIELDS_TO_COMPARE:
        value = a.get(k) or b.get(k) or a.get(k, "")
        if k in decisions:
            choice = decisions[k]
            if choice in ("a", "b"):
                value = (a if choice == "a" else b)[k]
            elif isinstance(choice, dict) and isinstance(choice.get("manual"), str):
                value = clean(choice["manual"])
                if not value or len(value) > 12000:
                    raise ValueError("Completa il valore personalizzato.")
                if isinstance(a[k], list):
                    value = list(dict.fromkeys(x.strip() for x in value.split(";") if x.strip()))
                    if not value or (k == "terms" and any(t not in TERMS for t in value)):
                        raise ValueError("Scegli prestazioni presenti nella tassonomia.")
            else:
                raise ValueError("Controlla i valori scelti.")
        result[k] = deepcopy(value)
    if result["mode"] not in ("onsite", "remote", "mobile", "check"):
        raise ValueError("Modalità non riconosciuta.")
    if result["scope"] not in ("Servizio", "Ente", "Sede", *result["terms"]):
        raise ValueError("Controlla a quale servizio o prestazione si riferiscono i dati.")
    return result


def apply_merge(p, a, b, other, decisions, op):
    result = combine(a, b, decisions)
    previous = key(a)
    # Preserve the meaning of each expression in its own source context.
    from .interpret import label_meanings

    meanings = {}
    for row in (a, b):
        for label in row["labels"]:
            meanings.setdefault(label, []).extend(label_meanings(row, label))
    a["mergedMeanings"] = meanings
    a.update(result)
    from .interpret import prune

    prune(a)
    a["later"] = False
    a["collision"] = False
    a["labels"] = list(dict.fromkeys(a["labels"] + b["labels"]))
    a.setdefault("merged", []).extend(
        [
            *b.get("merged", []),
            dict(key=b["key"], source=other["source"], row=b["row"], operation=op, choices=decisions),
        ]
    )
    b["linked"] = dict(key=a["key"], label=f'{p["source"]} · {a["row"]}', operation=op)
    # Editorial consolidation does not confirm activity, a disputed position or the offer.
    a.pop("operational", None)
    a["caution"] = "\n".join(dict.fromkeys(filter(None, (a.get("caution"), b.get("caution")))))
    a["unconfirmed"] = bool(a.get("unconfirmed") or b.get("unconfirmed"))
    if previous != key(a) or (
        a["mode"] == "onsite" and (a.get("point") != b.get("point") or not b.get("point"))
    ):
        for k in ("point", "manual", "near", "candidates", "gap", "distinct"):
            a.pop(k, None)
        a["addressConflict"] = True
        a["geo"] = "Verifica la posizione dopo l’unione."
        a["awaiting"] = p["pending"] = True


def reconcile(preps, p, body, actor):
    """Keep the first row as the working identity. Keep both immutable originals."""
    lookup = {r["key"]: (prep, r) for prep in preps for r in prep["rows"]}
    ids = body.get("ids", [])
    if len(ids) != 1 or type(ids[0]) is not int or not 1 <= ids[0] <= len(p["rows"]):
        raise ValueError("Seleziona una coppia.")
    a = p["rows"][ids[0] - 1]
    peer = body.get("peer")
    if peer not in a.get("peers", {}):
        raise ValueError("Queste schede non sono più da confrontare. Ricarica il foglio.")
    other, b = lookup[peer]
    if other["rev"] != body.get("peerRev") or a.get("awaiting") or b.get("awaiting"):
        raise ValueError("Il confronto è cambiato. Ricarica il foglio.")
    op = uuid4().hex
    affected = [p] if other is p else [p, other]
    saved = [(t, deepcopy([r for r in [a, b] if lookup[r["key"]][0] is t])) for t in affected]
    if body["action"] == "merge":
        if any(r.get("sharedWith") or r.get("sharedRefs") for r in (a, b)):
            raise ValueError("Prima dell’unione, scollega le fonti condivise dalle schede.")
        apply_merge(p, a, b, other, body.get("choices"), op)
    else:
        a.setdefault("distinct", []).append(peer)
        if not set(a["peers"]) - {peer}:
            a["collision"] = False
        if not set(b["peers"]) - {a["key"]}:
            b["collision"] = False
    for t, before in saved:
        t["undo"].append(dict(pair=op, participants=[x["id"] for x in affected], rows=before))
        t["rev"] += 1
        t["history"].append(
            dict(
                at=now(),
                actor=actor,
                rev=t["rev"],
                action=body["action"],
                rows=[r["row"] for r in before],
                pair=op,
                keys=[a["key"], peer],
                note=f'{p["source"]} · {a["row"]} / {other["source"]} · {b["row"]}',
            )
        )
    return affected


def top_pair(p):
    item = p["undo"][-1] if p["undo"] else None
    return item if isinstance(item, dict) and item.get("pair") else None


def transact(preps, p, body, actor):
    if body["action"] in ("merge", "separate"):
        return reconcile(preps, p, body, actor)
    if body["action"] == "undo" and (entry := top_pair(p)):
        touched = [t for t in preps if t["id"] in entry["participants"]]
        if len(touched) != len(entry["participants"]) or any(
            (top_pair(t) or {}).get("pair") != entry["pair"] for t in touched
        ):
            raise ValueError("Annulla prima le modifiche successive nell’altra preparazione.")
        for t in touched:
            change(t, body, actor)
        return touched
    change(p, body, actor)
    return [p]
