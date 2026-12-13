from boardgamecompanion.bgg_csv import BggCsvImporter
from boardgamecompanion.catalog import Catalog
from boardgamecompanion.database import Database
from boardgamecompanion.players import PlayerProfiles
from boardgamecompanion.plays import PlayLog


def sample(path):
    db = Database(path)
    db.initialize()
    BggCsvImporter(db).import_bytes(b"""objectid,objectname,own,itemtype,minplayers,maxplayers,minplaytime,maxplaytime,avgweight,bggbestplayers
1,Le isole del vento,1,standalone,2,4,45,60,2.2,2
2,La torre di vetro,1,standalone,2,4,15,20,2.2,2
3,Sentieri,1,standalone,2,4,25,29,3,2
4,Le isole extra,1,expansion,2,4,10,20,2,2
""", "library.csv")
    anna = PlayerProfiles(db).create({"name": "Anna", "aliases": ["Anny"]})
    PlayerProfiles(db).create({"name": "Luca"})
    log = PlayLog(db)
    log.create_session(1, {
        "request_id": "b"*32, "played_on": "2026-03-04", "play_mode": "competitive",
        "duration_minutes": 60, "players": [{"name": "Anny"}, {"name": "Luca"}],
        "rounds": [{"winner_indices": [0], "scores": ["12", "8"]},
                   {"winner_indices": [1], "scores": ["5", "16"]}],
    })
    log.create(2, {"played_on": "2025-01-02", "players": [{"name": "Luca"}]})
    return db, anna["id"]


def test_evening(tmp_path):
    db, anna = sample(tmp_path/"data.sqlite3")
    query = Catalog(db).tonight
    filters = dict(players=2, minutes=50, language=None, weight=None, profiles=(anna,))
    result = query(**filters, style="pair")
    assert {g["bgg_id"] for g in result["items"]} == {1, 2}
    assert sum(g["estimate"] for g in result["items"]) == 50
    assert {g["bgg_id"] for g in query(**filters, mood="new")["items"]} == {2, 3}
    assert query(**filters, exclude=(2, 3), style="surprise")["items"][0]["history"]["average"] == 30
    assert query(**filters, exclude=(2,), style="pair")["items"] == []


def test_insights(tmp_path):
    db, anna = sample(tmp_path/"data.sqlite3")
    stats = PlayLog(db).stats(period="year", anchor="2026-04-04", player_id=anna)
    data = stats["advanced"]
    assert data["days"] == {"2026-03-04": {"plays": 2, "minutes": 60}}
    assert data["timing"][1]["average"] == 30
    assert data["owned"] == 3 and data["played_owned"] == data["new"] == 1
    assert data["rivals"] == [dict(a="Anna", b="Luca", left=1, right=1)]
    assert data["records"][0]["high"] == 12 and data["records"][0]["last"] == 5
    assert len(data["records"]) == 1
    assert PlayLog(db).stats(period="year", anchor="2025-04-04", player_id=anna)["advanced"]["days"] == {}


def test_modes_and_draw_breaks_streak(tmp_path):
    db, anna = sample(tmp_path/"data.sqlite3")
    with db.transaction() as connection:
        connection.execute("""
            INSERT INTO board_game_enrichments(board_game_id, source, external_id, metadata_json,
                next_refresh_at, created_at, updated_at)
            SELECT id,'bgg','1','{"mechanics":["Cooperative Game"],"categories":["Puzzle"]}',
                '2099-01-01','now','now' FROM board_games WHERE bgg_id=1
        """)
    result = Catalog(db).tonight(players=2, minutes=None, weight=None, language=None, mood="cooperative")
    assert [g["bgg_id"] for g in result["items"]] == [1]
    log = PlayLog(db)
    for outcome in ("won", "draw", "won"):
        log.create(1, dict(played_on="2026-04-04", players=[{"name": "Anna"}],
                           play_mode="cooperative", outcome=outcome))
    data = log.stats(period="day", anchor="2026-04-04", player_id=anna)["advanced"]
    assert data["streaks"][0]["wins"] == 1
    assert data["categories"] == [("Puzzle", 3)]
    assert data["new"] == 0
