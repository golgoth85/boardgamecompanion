"""Statistiche del periodo. Le partite arrivano in ordine di data e id."""
from collections import Counter, defaultdict
import math
import json

from .players import name_key


def insights(connection, plays, facts, resolver, focus, start, won, decided):
    def selected(play):
        return not focus or any(name_key(p.get("name")) in focus for p in play["players"])

    library = {row["bgg_id"] for row in connection.execute("""
        SELECT DISTINCT g.bgg_id FROM board_games g JOIN collection_entries c ON c.board_game_id=g.id
        WHERE c.own=1 AND COALESCE(g.item_type,'standalone') != 'expansion'
    """)}
    earlier = set()
    for row in connection.execute("""
        SELECT DISTINCT g.bgg_id, p.players_json FROM game_plays p JOIN board_games g
        ON g.id=p.board_game_id WHERE p.played_on < ?
    """, (start,)):
        if not focus or selected({"players": metadata_players(row["players_json"])}):
            earlier.add(row["bgg_id"])

    seen = set()
    days = defaultdict(lambda: {"plays": 0, "minutes": 0})
    times = defaultdict(list)
    terms = {"categories": Counter(), "mechanics": Counter()}
    records, streaks = {}, {}
    duels = Counter()
    for play in plays:
        if not selected(play):
            continue
        game = play["bgg_id"]
        seen.add(game)
        metadata = facts[game][2]
        for kind, counts in terms.items():
            values = metadata.get(kind)
            if isinstance(values, list):
                counts.update({v for v in values if isinstance(v, str) and v})
        day = days[play["played_on"]]
        day["plays"] += 1
        day["minutes"] += play["minutes"]
        if play["minutes"]:
            times[game].append(play["minutes"])
        people = {}
        has_result = decided(play) and play["outcome"] != "draw"
        for player in play["players"]:
            if not player.get("name"):
                continue
            profile = resolver.resolve(player["name"])
            name = profile["name"] if profile else player["name"]
            key = name_key(name)
            victory = won(play, player)
            people[key] = (name, victory)
            if focus and name_key(player["name"]) not in focus:
                continue
            run = streaks.setdefault(key, {"name": name, "wins": 0, "losses": 0, "current": 0})
            if has_result:
                previous = run["current"]
                run["current"] = max(0, previous) + 1 if victory else min(0, previous) - 1
                run["wins"] = max(run["wins"], run["current"])
                run["losses"] = max(run["losses"], -run["current"])
            else:
                run["current"] = 0
            try:
                score = float(str(player.get("score")).replace(",", "."))
            except ValueError:
                continue
            if math.isfinite(score):
                result = records.setdefault((game, key), dict(bgg_id=game, name=name, high=score,
                                                               first=score, count=0))
                result.update(high=max(result["high"], score), last=score, count=result["count"] + 1)
        if has_result and play["play_mode"] == "competitive" and len(people) == 2 and play["player_count"] in (None, 2):
            (a, aw), (b, bw) = sorted(people.values(), key=lambda p: name_key(p[0]))
            if aw != bw:
                duels[(a, b, aw)] += 1
    rivals = []
    for a, b in sorted({(a, b) for a, b, _ in duels}):
        left, right = duels[a, b, True], duels[a, b, False]
        if left + right >= 2:
            rivals.append(dict(a=a, b=b, left=left, right=right))
    rivals.sort(key=lambda r: (abs(r["left"]-r["right"])/(r["left"]+r["right"]), -r["left"]-r["right"]))
    for day in days.values():
        day["minutes"] = round(day["minutes"])
    return {
        "days": days, "new": len(seen - earlier),
        "owned": len(library), "played_owned": len(library.intersection(seen)),
        "rivals": rivals[:10], "streaks": list(streaks.values()), "records": list(records.values()),
        "timing": {game: dict(average=round(sum(values)/len(values), 1), samples=len(values),
                              minimum=facts[game][0], maximum=facts[game][1])
                   for game, values in times.items()},
        **{kind: counts.most_common(5) for kind, counts in terms.items()},
    }


def metadata_players(raw):
    try:
        values = json.loads(raw or "[]")
        return [v for v in values if isinstance(v, dict)] if isinstance(values, list) else []
    except ValueError:
        return []
