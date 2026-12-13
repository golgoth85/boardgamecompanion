"""Indicazioni locali basate sulle partite, senza inferire voti dai risultati."""
from collections import defaultdict
from math import ceil
from random import choices

from .players import PlayerProfiles
from .plays import PlayLog


def group_history(database, connection, ids, count):
    resolver = PlayerProfiles(database).resolver(connection)
    history = defaultdict(lambda: {"plays": 0, "last": None, "timed": 0, "minutes": 0})
    for play in PlayLog(database)._stat_plays(connection, None, None):
        if count and (play["player_count"] or len(play["players"])) != count:
            continue
        present = {p["id"] for entry in play["players"] if (p := resolver.resolve(entry.get("name")))}
        if not ids.issubset(present):
            continue
        info = history[play["bgg_id"]]
        info["plays"] += 1
        info["last"] = play["played_on"]
        if play["minutes"]:
            info["timed"] += 1
            info["minutes"] += play["minutes"]
    for info in history.values():
        if info["timed"]:
            info["average"] = ceil(info["minutes"] / info["timed"])
    return history


def select_games(games, style, minutes):
    if style == "surprise" and games:
        # Estrazione ponderata sull'intera graduatoria, anche oltre i primi tre.
        return choices(games, weights=[1 / i for i in range(1, len(games) + 1)])
    if style != "pair" or not minutes:
        return games[:3]
    # Per ogni durata basta il primo titolo, salvo se coincide con il primo gioco.
    by_time = {}
    for index, game in enumerate(games):
        duration = game["estimate"]
        if duration and duration < minutes:
            by_time.setdefault(duration, []).append(index)
    best = None
    for duration, indexes in by_time.items():
        for other, partners in by_time.items():
            total = duration + other
            if total > minutes or (duration == other and len(indexes) < 2):
                continue
            first, second = sorted((indexes[0], partners[int(duration == other)]))
            option = (-total, first + second, first, second)
            if best is None or option < best:
                best = option
    return [games[i] for i in best[2:]] if best else []
