from __future__ import annotations

import csv
import json
import os
import re
import socket
import subprocess
import sys
import time
import urllib.request
from urllib.parse import parse_qs, urlsplit
from pathlib import Path

import pytest

playwright = pytest.importorskip("playwright.sync_api")
from playwright.sync_api import expect, sync_playwright  # noqa: E402

SAMPLE = Path(__file__).parents[1] / "fixtures" / "bgg_collection_sample.csv"


@pytest.fixture(scope="module")
def browser():
    with sync_playwright() as p:
        launch_kwargs = {}
        candidates = [
            os.environ.get("BGC_CHROMIUM_EXECUTABLE"),
            os.environ.get("CHROMIUM_EXECUTABLE"),
            "/root/bin/chromium",
            "/mnt/user/appdata/claude-code-home/bin/chromium",
        ]
        def usable_browser_executable(candidate: str | None) -> bool:
            if not candidate:
                return False
            try:
                return Path(candidate).is_file() and os.access(candidate, os.X_OK)
            except OSError:
                return False

        executable = next(
            (
                candidate
                for candidate in candidates
                if usable_browser_executable(candidate)
            ),
            None,
        )
        if executable:
            launch_kwargs["executable_path"] = executable
        browser = p.chromium.launch(**launch_kwargs)
        yield browser
        browser.close()


@pytest.fixture()
def live_server(tmp_path: Path):
    config = tmp_path / "config"
    imports = tmp_path / "import"
    manuals = tmp_path / "manuals"
    for path in (config, imports, manuals):
        path.mkdir(parents=True, exist_ok=True)

    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]

    env = os.environ.copy()
    env.update(
        {
            "BGC_CONFIG_DIR": str(config),
            "BGC_IMPORT_DIR": str(imports),
            "BGC_MANUALS_DIR": str(manuals),
        }
    )

    log_path = tmp_path / "uvicorn.log"
    log = log_path.open("w+", encoding="utf-8")
    process = subprocess.Popen(
        [
            sys.executable,
            "-m",
            "uvicorn",
            "boardgamecompanion.main:app",
            "--host",
            "127.0.0.1",
            "--port",
            str(port),
            "--log-level",
            "warning",
        ],
        env=env,
        stdout=log,
        stderr=subprocess.STDOUT,
    )
    base_url = f"http://127.0.0.1:{port}"

    try:
        deadline = time.time() + 20
        while time.time() < deadline:
            try:
                with urllib.request.urlopen(f"{base_url}/health", timeout=1) as response:
                    if response.status == 200:
                        break
            except Exception:
                if process.poll() is not None:
                    break
                time.sleep(0.1)
        else:
            log.flush()
            raise RuntimeError(f"server did not become ready:\n{log_path.read_text()}")

        if process.poll() is not None:
            log.flush()
            raise RuntimeError(f"server exited early:\n{log_path.read_text()}")

        yield base_url
    finally:
        process.terminate()
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait(timeout=5)
        log.close()


def new_page(browser, *, mobile: bool = False, ui: str | None = "classica"):
    """Pagina nuova; `ui` fissa l'interfaccia (None = quella predefinita dell'app)."""
    viewport = {"width": 390, "height": 844} if mobile else {"width": 1440, "height": 1000}
    context = browser.new_context(viewport=viewport)
    if ui:
        context.add_init_script(
            "try { localStorage.getItem('bgc.ui') ?? localStorage.setItem('bgc.ui', '%s') } catch (_) {}" % ui
        )
    return context, context.new_page()


def open_import_dialog(page) -> None:
    settings_button = page.locator("#settingsButton")
    if not settings_button.is_visible():
        page.get_by_role("button", name="Apri navigazione").click()
    settings_button.click()
    expect(page.locator("#settingsDialog")).to_be_visible()
    page.locator("#settingsDialog").get_by_role("button", name="Importa CSV BGG").click()
    expect(page.locator("#importDialog")).to_be_visible()


def import_csv(page, base_url: str, path: Path = SAMPLE) -> None:
    page.goto(base_url)
    open_import_dialog(page)
    page.locator("#csvFile").set_input_files(str(path))
    page.get_by_role("button", name="Importa", exact=True).click()
    expect(page.locator("#importResult")).to_contain_text("Import completato.")
    expect(page.locator("#importResult")).to_contain_text("2 righe")
    page.get_by_role("button", name="Chiudi").click()
    expect(page.locator("#importDialog")).not_to_be_visible()


def open_barcode_scanner(page) -> None:
    scanner_button = page.locator("#scannerButton")
    expect(scanner_button).to_be_visible()
    scanner_button.click()
    page.locator("#startLibraryScan").click()


def make_many_games_csv(path: Path, count: int = 30) -> Path:
    with SAMPLE.open("r", encoding="utf-8", newline="") as source:
        reader = csv.DictReader(source)
        template = next(reader)
        fieldnames = reader.fieldnames

    rows = []
    for index in range(count):
        row = template.copy()
        row["objectname"] = f"Pagination Game {index:02d}"
        row["originalname"] = row["objectname"]
        row["objectid"] = str(910000 + index)
        row["collid"] = str(810000 + index)
        row["yearpublished"] = str(2000 + (index % 25))
        row["average"] = str(5 + index / 20)
        rows.append(row)

    with path.open("w", encoding="utf-8", newline="") as destination:
        writer = csv.DictWriter(destination, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(rows)
    return path


def make_xss_csv(path: Path) -> Path:
    with SAMPLE.open("r", encoding="utf-8", newline="") as source:
        reader = csv.DictReader(source)
        row = next(reader)
        fieldnames = reader.fieldnames

    row["objectid"] = "920001"
    row["collid"] = "820001"
    row["objectname"] = '<img src=x onerror="window.__bgc_xss=1">'
    row["originalname"] = row["objectname"]

    with path.open("w", encoding="utf-8", newline="") as destination:
        writer = csv.DictWriter(destination, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerow(row)
    return path


def test_close_x_never_submits_and_dialog_resets(browser, live_server):
    context, page = new_page(browser)
    import_requests: list[str] = []
    page.on(
        "request",
        lambda request: import_requests.append(request.url)
        if "/api/imports/bgg-csv" in request.url
        else None,
    )

    try:
        page.goto(live_server)
        open_import_dialog(page)
        page.locator("#csvFile").set_input_files(str(SAMPLE))
        expect(page.locator("#fileName")).to_have_text(SAMPLE.name)

        page.get_by_role("button", name="Chiudi").click()
        expect(page.locator("#importDialog")).not_to_be_visible()
        page.wait_for_timeout(250)
        assert import_requests == []

        open_import_dialog(page)
        expect(page.locator("#fileName")).to_have_text("Nessun file selezionato")
        assert page.locator("#csvFile").input_value() == ""

        page.keyboard.press("Escape")
        expect(page.locator("#importDialog")).not_to_be_visible()
        assert import_requests == []

        stats = page.request.get(f"{live_server}/api/catalog/stats").json()
        assert stats["total"] == 0
    finally:
        context.close()


def test_desktop_import_search_filter_navigation_and_repeat_import(browser, live_server):
    context, page = new_page(browser)
    try:
        import_csv(page, live_server)

        expect(page.locator("#statsPanel .stat strong")).to_have_text(["1", "1", "1", "0"])
        expect(page.locator(".game-card")).to_have_count(2)

        page.locator("#searchInput").fill("Beta")
        expect(page.locator(".game-card")).to_have_count(1)
        expect(page.locator(".card-title")).to_have_text("Synthetic Beta Expansion")

        page.locator("#searchInput").fill("")
        expect(page.locator(".game-card")).to_have_count(2)

        page.locator("#typeFilter").select_option("expansion")
        expect(page.locator(".game-card")).to_have_count(1)
        expect(page.locator(".card-title")).to_have_text("Synthetic Beta Expansion")

        page.locator("#typeFilter").select_option("")
        expect(page.locator(".game-card")).to_have_count(2)

        page.locator("#sortField").select_option("rating")
        expect(page.locator(".card-title").first).to_have_text("Synthetic Alpha")

        page.get_by_role("link", name="Apri Synthetic Beta Expansion").click()
        expect(page).to_have_url(f"{live_server}/games/900002")
        expect(page.locator(".detail-main h1")).to_have_text("Synthetic Beta Expansion")
        expect(page.get_by_text("Espansione", exact=True)).to_be_visible()

        open_import_dialog(page)
        page.locator("#csvFile").set_input_files(str(SAMPLE))
        page.get_by_role("button", name="Importa", exact=True).click()
        expect(page.locator("#importResult")).to_contain_text("0 nuovi")
        expect(page.locator("#importResult")).to_contain_text("2 invariati")
        expect(page.locator(".detail-main h1")).to_have_text("Synthetic Beta Expansion")

        page.get_by_role("button", name="Chiudi").click()
        expect(page.locator("#importDialog")).not_to_be_visible()

        page.get_by_role("link", name="Torna alla ludoteca").click()
        expect(page).to_have_url(f"{live_server}/")
        expect(page.locator(".game-card")).to_have_count(2)
    finally:
        context.close()



def test_catalog_card_list_switch_persists_and_mobile_stays_bounded(browser, live_server):
    context, page = new_page(browser)
    try:
        import_csv(page, live_server)
        expect(page.locator(".catalog-results-cards")).to_be_visible()
        expect(page.locator(".game-card")).to_have_count(2)
        expect(page.locator("#ownedFilter")).to_have_count(0)
        expect(page.locator(".catalog-density-field")).to_have_count(2)
        assert page.evaluate(
            "document.documentElement.scrollWidth <= window.innerWidth + 1"
        )

        catalog_requests = []
        page.on(
            "request",
            lambda request: (
                catalog_requests.append(request.url)
                if "/api/games?" in request.url
                else None
            ),
        )

        page.get_by_role("button", name="Lista").click()
        expect(page.locator(".catalog-results-list")).to_be_visible()
        expect(page.locator(".catalog-list-row")).to_have_count(2)
        expect(page.locator("#listViewButton")).to_have_attribute("aria-pressed", "true")
        expect(page.locator("#cardsPerRowField")).to_be_hidden()
        page.get_by_role("button", name="Card").click()
        expect(page.locator(".catalog-results-cards")).to_be_visible()
        expect(page.locator("#cardsPerRowField")).to_be_visible()
        page.locator("#cardsPerRowFilter").select_option("3")
        expect(page.locator(".catalog-results-cards")).to_have_class(
            re.compile(r"\bcatalog-columns-3\b")
        )
        assert page.evaluate("localStorage.getItem('bgc.catalogColumns')") == "3"
        assert catalog_requests == []

        page.get_by_role("button", name="Lista").click()
        page.reload()
        expect(page.locator(".catalog-results-list")).to_be_visible()
        expect(page.locator("#listViewButton")).to_have_attribute("aria-pressed", "true")
    finally:
        context.close()

    mobile_context, mobile_page = new_page(browser, mobile=True)
    try:
        import_csv(mobile_page, live_server)
        mobile_page.get_by_role("button", name="Lista").click()
        expect(mobile_page.locator(".catalog-results-list")).to_be_visible()
        assert mobile_page.evaluate(
            "document.documentElement.scrollWidth <= window.innerWidth + 1"
        )
        mobile_page.get_by_role("button", name="Card").click()
        expect(mobile_page.locator(".catalog-results-cards")).to_be_visible()
        assert mobile_page.evaluate(
            "document.documentElement.scrollWidth <= window.innerWidth + 1"
        )
    finally:
        mobile_context.close()


def test_catalog_list_headers_sort_and_toggle_direction(browser, live_server):
    context, page = new_page(browser)
    try:
        import_csv(page, live_server)
        page.get_by_role("button", name="Lista").click()

        titles = page.locator(".catalog-list-title strong")
        expect(titles.nth(0)).to_have_text("Synthetic Alpha")

        page.locator('[data-catalog-sort="title"]').click()
        expect(titles.nth(0)).to_have_text("Synthetic Beta Expansion")
        expect(page.locator("#sortField")).to_have_value("title")
        expect(page.locator("#sortDirection")).to_have_attribute("data-direction", "desc")
        expect(page.locator('[data-catalog-sort="title"]')).to_contain_text("↓")

        page.locator('[data-catalog-sort="rating"]').click()
        expect(titles.nth(0)).to_have_text("Synthetic Alpha")
        expect(page.locator("#sortField")).to_have_value("rating")
        expect(page.locator("#sortDirection")).to_have_attribute("data-direction", "desc")

        page.locator('[data-catalog-sort="rating"]').click()
        expect(titles.nth(0)).to_have_text("Synthetic Beta Expansion")
        expect(page.locator("#sortField")).to_have_value("rating")
        expect(page.locator("#sortDirection")).to_have_attribute("data-direction", "asc")

        page.locator('[data-catalog-sort="duration"]').click()
        expect(titles.nth(0)).to_have_text("Synthetic Beta Expansion")
        expect(page.locator("#sortField")).to_have_value("duration")
        expect(page.locator("#sortDirection")).to_have_attribute("data-direction", "asc")
    finally:
        context.close()


def test_advanced_catalog_search_filters_by_play_context(browser, live_server):
    context, page = new_page(browser)
    try:
        import_csv(page, live_server)
        details = page.locator("#advancedSearch")
        expect(details).not_to_have_attribute("open", "")
        page.locator("#advancedSearchToggle").click()
        expect(details).to_have_attribute("open", "")

        details.locator('[data-advanced-key="idealPlayers"]').fill("2")
        details.locator('[data-advanced-key="idealPlayers"]').blur()
        details.locator('[data-advanced-key="playerAge"]').fill("12")
        details.locator('[data-advanced-key="playerAge"]').blur()
        details.locator('[data-advanced-key="weight"]').select_option("light")
        details.locator('[data-advanced-key="maxMinutes"]').fill("60")
        details.locator('[data-advanced-key="maxMinutes"]').blur()
        details.locator('[data-advanced-key="minRating"]').fill("7")
        details.locator('[data-advanced-key="minRating"]').blur()

        expect(page.locator(".game-card")).to_have_count(1)
        expect(page.locator(".card-title")).to_have_text("Synthetic Beta Expansion")
        expect(details.locator('[data-advanced-key="played"]')).to_be_visible()

        details.locator("#resetAdvancedSearch").click()
        expect(page.locator(".game-card")).to_have_count(2)
    finally:
        context.close()


def test_catalog_collapses_inferred_expansions_under_base_game(browser, live_server):
    context, page = new_page(browser)
    base_game = {
        "bgg_id": 100,
        "title": "Root",
        "original_title": "Root",
        "year_published": 2018,
        "item_type": "standalone",
        "players": {"min": 2, "max": 4},
        "play_time": {"playing": 90, "min": 60, "max": 90},
        "bgg": {
            "average": 8.1,
            "average_weight": 3.8,
            "recommended_age": "10",
        },
        "collection": {"own": True, "num_plays": 12},
        "bgg_metadata": {"cover_url": None},
    }
    expansion = {
        "bgg_id": 101,
        "title": "Root: The Riverfolk Expansion",
        "original_title": "Root: The Riverfolk Expansion",
        "year_published": 2018,
        "item_type": "expansion",
        "players": {"min": 1, "max": 6},
        "play_time": {"playing": 90, "min": 60, "max": 90},
        "bgg": {
            "average": 8.4,
            "average_weight": 3.7,
            "recommended_age": "10",
        },
        "collection": {"own": True, "num_plays": 3},
        "bgg_metadata": {"cover_url": None},
    }

    catalog_urls = []

    def games_route(route):
        catalog_urls.append(route.request.url)
        route.fulfill(
            status=200,
            content_type="application/json",
            body=json.dumps(
                {
                    "items": [base_game, expansion],
                    "total": 2,
                    "limit": 250,
                    "offset": 0,
                    "sort": "title",
                }
            ),
        )

    try:
        page.route(re.compile(r".*/api/games\?.*"), games_route)
        page.route(
            "**/api/catalog/stats",
            lambda route: route.fulfill(
                status=200,
                content_type="application/json",
                body=json.dumps(
                    {"total": 2, "standalone": 1, "expansions": 1, "owned": 2}
                ),
            ),
        )
        page.goto(live_server)

        assert any("limit=5000" in url and "offset=0" in url for url in catalog_urls)
        expect(page.locator(".game-card")).to_have_count(1)
        badge = page.locator(".expansion-count-badge")
        expect(badge).to_have_count(1)
        expect(badge).to_contain_text("1")
        expect(page.locator(".expansion-mini-card")).to_be_hidden()

        badge.click()
        expect(page.locator(".expansion-mini-card")).to_be_visible()
        expect(page.locator(".expansion-mini-card")).to_contain_text(
            "Root: The Riverfolk Expansion"
        )

        page.locator("#settingsButton").click()
        expect(page.locator("#settingsDialog")).to_be_visible()
        page.locator("#settingsCollapseExpansions").uncheck()
        page.locator("#closeSettings").click()
        expect(page.locator(".game-card")).to_have_count(2)
        assert any("limit=50" in url and "offset=0" in url for url in catalog_urls)
    finally:
        context.close()


def test_import_error_is_visible_and_recoverable(browser, live_server):
    context, page = new_page(browser)
    try:
        page.goto(live_server)
        open_import_dialog(page)
        page.locator("#csvFile").set_input_files(
            {
                "name": "not-a-csv.txt",
                "mimeType": "text/plain",
                "buffer": b"not a csv",
            }
        )
        page.get_by_role("button", name="Importa", exact=True).click()
        expect(page.locator("#importResult")).to_contain_text("Expected a .csv file")

        page.get_by_role("button", name="Chiudi").click()
        expect(page.locator("#importDialog")).not_to_be_visible()

        open_import_dialog(page)
        expect(page.locator("#importResult")).to_be_hidden()
        expect(page.locator("#fileName")).to_have_text("Nessun file selezionato")
    finally:
        context.close()


def test_pagination(browser, live_server, tmp_path: Path):
    many = make_many_games_csv(tmp_path / "many.csv")
    context, page = new_page(browser)
    try:
        page.goto(live_server)
        open_import_dialog(page)
        page.locator("#csvFile").set_input_files(str(many))
        page.get_by_role("button", name="Importa", exact=True).click()
        expect(page.locator("#importResult")).to_contain_text("30 righe")
        page.get_by_role("button", name="Chiudi").click()

        expect(page.locator(".game-card")).to_have_count(30)
        expect(page.locator("#pageSizeFilter")).to_have_value("50")
        expect(page.locator("#pagination")).to_be_hidden()
        expect(page.locator("#ownedFilter")).to_have_count(0)
        expect(page.locator(".catalog-density-label")).to_have_text(["Carte per riga", "Pagina"])

        page.locator("#pageSizeFilter").select_option("20")
        expect(page.locator(".game-card")).to_have_count(20)
        expect(page.locator("#pagination")).to_be_visible()
        expect(page.locator("#pagination")).to_contain_text("20 per pagina")

        page.get_by_role("button", name="Successiva →").click()
        expect(page.locator(".game-card")).to_have_count(10)

        page.locator("#pageSizeFilter").select_option("all")
        expect(page.locator(".game-card")).to_have_count(30)
        expect(page.locator("#pagination")).to_be_hidden()
        assert page.evaluate("localStorage.getItem('bgc.catalogPageSize')") == "all"
    finally:
        context.close()


def test_mobile_layout_has_no_horizontal_overflow(browser, live_server):
    context, page = new_page(browser, mobile=True)
    try:
        import_csv(page, live_server)
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")
        expect(page.get_by_role("button", name="Apri navigazione")).to_be_visible()
        expect(page.locator(".game-card")).to_have_count(2)

        page.get_by_role("link", name="Apri Synthetic Alpha").click()
        expect(page.locator(".detail-main h1")).to_have_text("Synthetic Alpha")
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")

        page.get_by_role("button", name="Apri navigazione").click()
        page.get_by_role("button", name="Impostazioni").click()
        expect(page.locator("#settingsDialog")).to_be_visible()
        page.locator("#settingsDialog").get_by_role("button", name="Importa CSV BGG").click()
        expect(page.locator("#importDialog")).to_be_visible()
        box = page.locator("#importDialog").bounding_box()
        assert box is not None
        assert box["x"] >= 0
        assert box["x"] + box["width"] <= 391
        page.locator("#closeImport").click()
    finally:
        context.close()


def test_sidebar_is_game_centric_and_settings_hold_admin(browser, live_server):
    context, page = new_page(browser)
    try:
        page.goto(live_server)
        sidebar = page.locator("#appSidebar")
        expect(sidebar).to_be_visible()
        expect(sidebar.get_by_text("Strumenti", exact=True)).to_have_count(0)
        expect(sidebar.get_by_text("La tua ludoteca, in locale.")).to_have_count(0)
        expect(sidebar.locator(".sidebar-brand img.brand-mark")).to_be_visible()
        expect(sidebar.get_by_role("link", name="Ludoteca")).to_have_attribute(
            "aria-current", "page"
        )
        expect(sidebar.get_by_role("link", name="Catalogo")).to_have_attribute(
            "href", "/bgg"
        )
        expect(sidebar.get_by_role("link", name="Classifiche")).to_be_visible()
        expect(sidebar.get_by_role("link", name="Esplora")).to_be_visible()
        expect(sidebar.get_by_role("link", name="Partite")).to_be_visible()
        expect(sidebar.get_by_role("link", name="Da giocare")).to_have_count(0)
        expect(sidebar.get_by_role("link", name="Novità")).to_have_count(0)
        expect(sidebar.get_by_role("link", name="Generi")).to_have_count(0)
        expect(sidebar.get_by_role("link", name="Meccaniche")).to_have_count(0)
        expect(sidebar.get_by_role("link", name="Assistente AI")).to_have_attribute(
            "href", "/assistant"
        )
        expect(sidebar.get_by_role("button", name="Scansiona barcode")).to_have_count(0)
        expect(page.locator("#scannerButton")).to_be_visible()
        expect(sidebar.get_by_role("button", name="Impostazioni")).to_be_visible()
        expect(sidebar.get_by_text("Amministrazione", exact=True)).to_have_count(0)
        expect(sidebar.get_by_role("link", name="Fonti da verificare")).to_have_count(0)
    finally:
        context.close()


def _ranking_payload(query, *, items=None):
    mode = query.get("mode", ["overall"])[0]
    source = query.get("source", ["library"])[0]
    groups = query.get("category_group", [])
    category = query.get("category", [""])[0]
    if items is None:
        game = {
            "source": "library",
            "bgg_id": 900001,
            "parent_bgg_id": None,
            "title": "Synthetic Alpha",
            "year_published": 2020,
            "item_type": "standalone",
            "players": {"min": 2, "max": 4},
            "play_time": {"playing": 60, "min": 45, "max": 90},
            "bgg": {"average": 7.8, "average_weight": 2.2, "rank": 42, "best_players": "3",
                    "recommended_age": "10+", "min_age": "10+"},
            "collection": {"own": True, "num_plays": 3},
            "bgg_metadata": {"cover_url": None},
            "gameplay_summary": "A turno si selezionano carte azione per costruire una squadra efficace.",
        }
        items = [{"game": game, "score": 88.4, "reason": "Motivo deterministico",
                  "factors": ["ideale in 3", "peso 2.2", "età 10+"]}]
        if source != "library":
            items += [
                {
                    "game": {
                        "source": "catalog", "bgg_id": 910000 + index, "name": f"Catalog {index + 1}",
                        "rank": 100 + index, "average": 7.5, "users_rated": 900,
                        "players": {"min": 1, "max": 4}, "play_time": {"playing": 45}, "owned": False,
                    },
                    "score": 80.0 - index, "reason": "Catalogo", "factors": ["peso 2.0"],
                }
                for index in range(4)
            ]
    return {
        "mode": mode,
        "source": source,
        "title": mode,
        "description": f"Descrizione {mode}",
        "items": items,
        "total": len(items),
        "category_groups": [
            {"key": "fantastic", "label": "Fantasy e fantascienza", "count": 1, "selected": "fantastic" in groups},
            {"key": "history", "label": "Storia ed epoche", "count": 0, "selected": False},
        ],
        "mechanic_groups": [{"key": "cards", "label": "Carte e draft", "count": 1, "selected": False}],
        "categories": [
            {"name": "Fantasy", "group": "fantastic", "count": 1, "selected": category == "Fantasy"},
            {"name": "Science Fiction", "group": "fantastic", "count": 1, "selected": False},
        ],
        "mechanics": [{"name": "Deck Building", "group": "cards", "count": 1, "selected": False}],
        "options": {
            "ideal_players": [{"value": 2, "label": "2", "count": 1,
                               "selected": query.get("ideal_players") == ["2"]}],
            "max_minutes": [{"value": 60, "label": "≤60", "count": 1, "selected": False}],
            "weight": [{"value": "light", "label": "Semplice", "count": 1, "selected": False}],
            "language": [{"value": 1, "label": "Nessuna", "count": 1,
                              "selected": query.get("language") == ["1"]}],
        },
        "filters": {},
    }


def test_rankings_have_mode_tiles_sources_group_filters_and_mobile_layout(browser, live_server):
    context, page = new_page(browser)
    ranking_requests = []

    def ranking_route(route):
        query = parse_qs(urlsplit(route.request.url).query)
        ranking_requests.append(query)
        route.fulfill(status=200, content_type="application/json",
                      body=json.dumps(_ranking_payload(query)))

    page.route("**/api/catalog/rankings?**", ranking_route)
    try:
        page.goto(f"{live_server}/rankings")
        expect(page.get_by_role("heading", name="Classifiche")).to_be_visible()
        expect(page.locator("#rankingCurrentDescription")).to_have_text("Descrizione overall")
        expect(page.locator(".ranking-podium-card")).to_have_count(1)
        expect(page.locator(".ranking-podium-card .ranking-score")).to_have_count(0)
        expect(page.locator(".ranking-rating").first).to_have_css("color", "rgb(251, 191, 36)")
        expect(page.locator(".ranking-podium-summary").first).to_have_css("display", "block")
        assert ranking_requests[-1]["source"] == ["library"]
        assert ranking_requests[-1]["limit"] == ["20"]
        expect(page.get_by_role("heading", name="Dipendenza dalla lingua")).to_be_visible()

        page.locator('[data-ranking-mode="outside_top"]').click()
        expect(page.locator('[data-ranking-mode="outside_top"]')).to_have_attribute("aria-checked", "true")
        expect(page.locator("#rankingCurrentDescription")).to_have_text("Descrizione outside_top")

        page.locator('[data-ranking-filter="idealPlayers"][data-ranking-value="2"]').click()
        expect(page.locator('[data-ranking-filter="idealPlayers"][data-ranking-value="2"]')).to_have_attribute(
            "aria-pressed", "true"
        )
        assert ranking_requests[-1]["ideal_players"] == ["2"]

        # A genre group filters on any of its entries and reveals them to narrow to one.
        expect(page.locator('[data-ranking-group-key="history"]')).to_have_count(0)
        page.locator('[data-ranking-group-key="fantastic"]').click()
        expect(page.locator('[data-ranking-facet="Fantasy"]')).to_be_visible()
        assert ranking_requests[-1]["category_group"] == ["fantastic"]
        page.locator('[data-ranking-facet="Fantasy"]').click()
        expect(page.locator('[data-ranking-facet="Fantasy"]')).to_have_attribute("aria-pressed", "true")
        assert ranking_requests[-1]["category"] == ["Fantasy"]
        page.locator('[data-ranking-group-key="fantastic"]').click()
        expect(page.locator('[data-ranking-facet="Fantasy"]')).to_have_count(0)
        assert "category" not in ranking_requests[-1]

        # Catalog titles join the list; personal favorites need the library.
        page.locator('[data-ranking-source="catalog"]').click()
        expect(page.locator(".ranking-result-row")).to_have_count(2)
        expect(page.locator(".ranking-source-tag").first).to_have_text("Catalogo")
        assert ranking_requests[-1]["source"] == ["both"]
        page.locator('[data-ranking-source="library"]').click()
        expect(page.locator('[data-ranking-mode="personal_favorites"]')).to_be_disabled()
        assert ranking_requests[-1]["source"] == ["catalog"]
    finally:
        context.close()

    mobile_context, mobile_page = new_page(browser, mobile=True)
    mobile_page.route("**/api/catalog/rankings?**", ranking_route)
    try:
        mobile_page.goto(f"{live_server}/rankings")
        expect(mobile_page.locator(".ranking-podium-card").first).to_be_visible()
        expect(mobile_page.locator("#rankingFilterPanel")).to_be_hidden()
        mobile_page.locator("#rankingFilterToggle").click()
        expect(mobile_page.locator("#rankingFilterPanel")).to_be_visible()
        assert mobile_page.evaluate(
            "document.documentElement.scrollWidth <= window.innerWidth + 1"
        )
    finally:
        mobile_context.close()


def test_ranking_podium_and_list_covers_stay_uniform(browser, live_server):
    context, page = new_page(browser)
    items = []
    for index in range(6):
        items.append({
            "game": {
                "source": "library",
                "bgg_id": 910100 + index,
                "parent_bgg_id": None,
                "title": f"Ranked Game {index + 1}",
                "item_type": "standalone",
                "players": {"min": 1, "max": 4},
                "play_time": {"playing": 60},
                "bgg": {"average": 8.0, "rank": index + 1},
                "collection": {"own": True},
                "bgg_metadata": {"cover_url": None},
            },
            "score": 90.0 - index,
            "reason": "Synthetic",
            "factors": ["peso 2.5"],
        })
    page.route(
        "**/api/catalog/rankings?**",
        lambda route: route.fulfill(
            status=200, content_type="application/json",
            body=json.dumps(_ranking_payload({}, items=items)),
        ),
    )
    try:
        page.goto(f"{live_server}/rankings")
        expect(page.locator(".ranking-podium-card")).to_have_count(3)
        expect(page.locator(".ranking-result-row")).to_have_count(3)
        expect(page.locator(".ranking-result-row .ranking-position").first).to_have_text("4")
        first = page.locator(".ranking-result-cover").nth(0).bounding_box()
        last = page.locator(".ranking-result-cover").nth(2).bounding_box()
        assert first is not None and last is not None
        assert abs(first["width"] - last["width"]) < 0.5
        assert abs(first["height"] - last["height"]) < 0.5
        expect(page.locator("#rankingMore")).to_be_hidden()
    finally:
        context.close()


def test_completed_trophy_room_and_home_showcase(browser, live_server):
    context, page = new_page(browser)
    try:
        import_csv(page, live_server)

        page.goto(f"{live_server}/games/900001")
        completed_button = page.get_by_role("button", name="Segna come completato")
        expect(completed_button).to_be_visible()
        completed_button.click()
        expect(page.get_by_role("button", name="Rimuovi completamento")).to_be_visible()

        completion_date = page.locator("#completionDate")
        expect(completion_date).to_be_visible()
        completion_date.fill("2025-12-24")
        page.get_by_role("button", name="Salva data").click()
        expect(page.locator("#completionDate")).to_have_value("2025-12-24")

        page.get_by_role("link", name="Partite", exact=True).click()
        expect(page).to_have_url(f"{live_server}/plays")
        expect(page.get_by_role("heading", name="Partite", exact=True)).to_be_visible()
        expect(page.locator("#playsStatCompleted")).to_have_text("1")
        page.locator('[data-plays-view="games"]').click()
        expect(page.locator(".plays-games .trophy-card")).to_have_count(1)
        expect(page.locator(".trophy-achievement")).to_contain_text("Completato")
        expect(page.locator(".trophy-card")).to_contain_text("24 dic 2025")

        page.goto(live_server)
        expect(page.locator("#statsPanel")).to_contain_text("Giocati")
        expect(page.locator("#statsPanel")).not_to_contain_text("Posseduti")
        expect(page.locator("#achievementShowcase")).to_be_visible()
        expect(page.locator("#achievementShowcase .trophy-card")).to_have_count(1)
    finally:
        context.close()

    mobile_context, mobile_page = new_page(browser, mobile=True)
    try:
        # The old address still works and opens the games played.
        mobile_page.goto(f"{live_server}/completed")
        expect(mobile_page).to_have_url(f"{live_server}/plays")
        expect(mobile_page.get_by_role("heading", name="Partite", exact=True)).to_be_visible()
        expect(mobile_page.locator(".trophy-wall")).to_be_visible()
        assert mobile_page.evaluate(
            "document.documentElement.scrollWidth <= window.innerWidth + 1"
        )
    finally:
        mobile_context.close()

def test_explore_combines_sources_groups_facets_and_parameters(browser, live_server):
    context, page = new_page(browser)
    requests = []

    def explore_payload(route):
        query = parse_qs(urlsplit(route.request.url).query)
        requests.append(query)
        categories = query.get("category", [])
        category_groups = query.get("category_group", [])
        source = query.get("source", ["library"])[0]
        filtered = bool(categories or category_groups or query.get("language"))
        total = 1 if filtered else 2
        games = [{
            "source": "library",
            "bgg_id": 900001,
            "parent_bgg_id": None,
            "title": "Synthetic Alpha",
            "year_published": 2020,
            "item_type": "standalone",
            "players": {"min": 2, "max": 4},
            "play_time": {"playing": 60, "min": 45, "max": 90},
            "bgg": {"average": 7.8, "average_weight": 2.2, "rank": 42, "recommended_age": "10+"},
            "collection": {"own": True},
            "bgg_metadata": {"cover_url": None},
        }]
        if source != "library":
            games.append({
                "source": "catalog",
                "bgg_id": 900002,
                "name": "Catalog Beta",
                "year_published": 2021,
                "rank": 7,
                "average": 8.1,
                "users_rated": 1200,
                "players": {"min": 1, "max": 4},
                "play_time": {"playing": 90},
                "owned": False,
            })
        payload = {
            "source": source,
            "total": total + (1 if source != "library" else 0),
            "category_groups": [
                {"key": "fantastic", "label": "Fantasy e fantascienza", "count": total,
                 "selected": "fantastic" in category_groups},
                {"key": "history", "label": "Storia ed epoche", "count": 0, "selected": False},
                {"key": "other", "label": "Altro", "count": 0, "selected": False},
            ],
            "mechanic_groups": [
                {"key": "dice", "label": "Dadi e fortuna", "count": total, "selected": False},
            ],
            "categories": [
                {"name": "Fantasy", "group": "fantastic", "count": total, "covers": [],
                 "selected": "Fantasy" in categories},
                {"name": "Science Fiction", "group": "fantastic", "count": 1, "covers": [],
                 "selected": "Science Fiction" in categories},
            ],
            "mechanics": [
                {"name": "Dice Rolling", "group": "dice", "count": total, "covers": [], "selected": False},
            ],
            "games": games,
            "limit": 250,
            "filters": {},
            "options": {
                "supports_players": [
                    {"value": 2, "label": "2", "count": total, "selected": False},
                    *([] if filtered else [{"value": 6, "label": "6+", "count": 1, "selected": False}]),
                ],
                "language": [
                    {"value": 1, "label": "Nessuna", "count": 1,
                     "selected": "1" in query.get("language", [])},
                    {"value": 3, "label": "Moderata", "count": total, "selected": False},
                ],
            },
        }
        route.fulfill(status=200, content_type="application/json", body=json.dumps(payload))

    page.route("**/api/catalog/explore?**", explore_payload)

    try:
        page.goto(f"{live_server}/explore")
        expect(page.get_by_role("heading", name="Esplora")).to_be_visible()
        expect(page.get_by_role("tab", name="Generi")).to_have_attribute("aria-selected", "true")
        expect(page.locator("#exploreResultCount")).to_have_text("2 giochi corrispondenti")
        assert requests[-1]["source"] == ["library"]
        expect(page.get_by_role("heading", name="Dipendenza dalla lingua")).to_be_visible()
        expect(page.locator(".explore-option-group small:not(button small)")).to_have_count(0)

        # Macro groups: empty ones are disabled, "Altro" is hidden without members.
        fantastic = page.locator('[data-explore-group="fantastic"]')
        expect(fantastic).to_contain_text("2 giochi · 2 voci")
        expect(page.locator('[data-explore-group="history"]')).to_be_disabled()
        expect(page.locator('[data-explore-group="other"]')).to_have_count(0)
        fantasy = page.locator('[data-explore-kind="category"][data-explore-name="Fantasy"]')
        expect(fantasy).to_have_count(0)

        fantastic.click()
        expect(fantastic).to_have_attribute("aria-expanded", "true")
        expect(fantasy).to_be_visible()
        fantasy.click()
        expect(page.locator(".explore-selection-chip")).to_contain_text("Fantasy")
        expect(page.locator("#exploreResultCount")).to_have_text("1 gioco corrispondente")
        expect(
            page.locator('[data-explore-option-key="supports_players"][data-explore-option-value="6"]')
        ).to_have_count(0)

        page.locator("[data-explore-group-select]").click()
        expect(page.locator(".explore-selection-chip.is-group")).to_contain_text("Fantasy e fantascienza")
        assert requests[-1]["category_group"] == ["fantastic"]

        page.locator("#exploreFacetQuery").fill("scien")
        expect(page.locator('[data-explore-kind="category"][data-explore-name="Science Fiction"]')).to_be_visible()
        expect(fantasy).to_have_count(0)
        page.locator("#exploreFacetQuery").fill("")

        language = page.locator('[data-explore-option-key="language"][data-explore-option-value="1"]')
        language.click()
        expect(language).to_have_attribute("aria-pressed", "true")
        assert requests[-1]["language"] == ["1"]

        page.locator("#exploreClearSelections").click()
        expect(page.locator(".explore-selection-chip")).to_have_count(0)

        # Source boxes: both, then catalog only; the last checked box cannot be unchecked.
        page.locator('[data-explore-source="catalog"]').click()
        expect(page.locator('[data-explore-source="catalog"]')).to_have_attribute("aria-checked", "true")
        expect(page.locator(".explore-result-grid")).to_contain_text("Catalog Beta")
        assert requests[-1]["source"] == ["both"]
        page.locator('[data-explore-source="library"]').click()
        expect(page.locator('[data-explore-source="library"]')).to_have_attribute("aria-checked", "false")
        page.locator('[data-explore-source="catalog"]').click()
        expect(page.locator('[data-explore-source="library"]')).to_have_attribute("aria-checked", "true")
        expect(page.locator('[data-explore-source="catalog"]')).to_have_attribute("aria-checked", "false")
        assert [query["source"][0] for query in requests[-2:]] == ["catalog", "library"]
    finally:
        context.close()

    mobile_context, mobile_page = new_page(browser, mobile=True)
    mobile_page.route("**/api/catalog/explore?**", explore_payload)
    try:
        mobile_page.goto(f"{live_server}/explore")
        expect(mobile_page.locator(".explore-group-tile").first).to_be_visible()
        expect(mobile_page.locator(".explore-filter-panel")).to_be_hidden()
        mobile_page.locator("#exploreFilterToggle").click()
        expect(mobile_page.locator(".explore-filter-panel")).to_be_visible()
        assert mobile_page.evaluate(
            "document.documentElement.scrollWidth <= window.innerWidth + 1"
        )
    finally:
        mobile_context.close()


def test_explore_lazy_loads_game_results(browser, live_server):
    context, page = new_page(browser)
    requested_limits = []

    def explore_payload(route):
        query = parse_qs(urlsplit(route.request.url).query)
        limit = int(query.get("limit", ["12"])[0])
        requested_limits.append(limit)
        games = []
        for index in range(min(limit, 20)):
            games.append(
                {
                    "bgg_id": 910000 + index,
                    "parent_bgg_id": None,
                    "title": f"Explore Game {index + 1}",
                    "year_published": 2020,
                    "item_type": "standalone",
                    "players": {"min": 2, "max": 4},
                    "play_time": {"playing": 45, "min": 30, "max": 60},
                    "bgg": {
                        "average": 7.5,
                        "average_weight": 2.3,
                        "rank": index + 1,
                        "recommended_age": "10+",
                    },
                    "collection": {"own": True},
                    "bgg_metadata": {"cover_url": None},
                }
            )
        route.fulfill(
            status=200,
            content_type="application/json",
            body=json.dumps(
                {
                    "total": 20,
                    "categories": [],
                    "mechanics": [],
                    "games": games,
                    "limit": limit,
                    "filters": {},
                    "options": {},
                }
            ),
        )

    page.route("**/api/catalog/explore?**", explore_payload)
    try:
        page.goto(f"{live_server}/explore")
        expect(page.locator(".explore-result-grid .game-card")).to_have_count(12)
        expect(page.locator("#exploreResultMore")).to_have_text("Mostra altri 8")
        assert requested_limits == [12]

        page.locator("#exploreResultMore").click()
        expect(page.locator(".explore-result-grid .game-card")).to_have_count(20)
        expect(page.locator("#exploreResultMore")).to_have_text("Mostra meno")
        assert requested_limits == [12, 250]
    finally:
        context.close()


def test_catalog_escapes_untrusted_titles(browser, live_server, tmp_path: Path):
    malicious = make_xss_csv(tmp_path / "xss.csv")
    context, page = new_page(browser)
    try:
        page.goto(live_server)
        open_import_dialog(page)
        page.locator("#csvFile").set_input_files(str(malicious))
        page.get_by_role("button", name="Importa", exact=True).click()
        expect(page.locator("#importResult")).to_contain_text("Import completato.")
        page.get_by_role("button", name="Chiudi").click()

        expect(page.locator(".card-title")).to_contain_text("<img src=x")
        assert page.evaluate("window.__bgc_xss") is None
        assert page.locator(".card-title img").count() == 0
    finally:
        context.close()


def test_settings_save_bgg_and_rag_without_revealing_secrets(browser, live_server):
    context, page = new_page(browser)
    try:
        page.goto(live_server)
        page.get_by_role("button", name="Impostazioni").click()
        expect(page.locator("#settingsDialog")).to_be_visible()
        expect(page.locator("#settingsDialogTitle")).to_have_text("Impostazioni")

        page.locator("#bggUsername").fill("browser-user")
        page.locator("#bggApplicationToken").fill("browser-secret-bgg-token")
        page.locator('[data-save-settings="bgg"]').click()
        expect(page.locator('[data-settings-status="bgg"]')).to_have_text("Salvato.")
        page.get_by_role("tab", name="AI e provider").click()
        page.locator("#ragEmbeddingOrder").get_by_role("checkbox", name="Usa LM Studio", exact=True).check()
        page.locator("#ragEmbeddingOrder").get_by_role("button", name="Sposta LM Studio su", exact=True).click()
        page.locator("#ragGenerationOrder").get_by_role("checkbox", name="Usa LM Studio", exact=True).check()
        page.locator("#ragGenerationOrder").get_by_role("button", name="Sposta LM Studio su", exact=True).click()
        page.locator("#ragGenerationOrder").get_by_role("checkbox", name="Usa Gemini", exact=True).check()
        page.locator("#ragGenerationOrder").get_by_role("checkbox", name="Usa Ollama", exact=True).uncheck()
        page.locator("#lmstudioSettings summary").click()
        page.locator("#geminiSettings summary").click()
        page.locator("#lmstudioUrl").fill("http://lmstudio.test:1234")
        page.locator("#lmstudioEmbeddingModel").fill("embed-test")
        page.locator("#lmstudioGenerationModel").fill("qwen3-14b")
        page.locator("#lmstudioApiKey").fill("browser-secret-lmstudio-key")
        page.locator("#geminiApiKey").fill("browser-secret-gemini-key")
        page.locator('[data-save-settings="rag"]').click()

        expect(page.locator('[data-settings-status="rag"]')).to_have_text("Salvato.")
        bgg_response = page.request.get(f"{live_server}/api/settings/bgg")
        assert bgg_response.ok
        bgg_body = bgg_response.json()
        assert bgg_body["configured"] is True
        assert bgg_body["application_token_source"] == "stored"
        assert bgg_body["username"] == "browser-user"
        assert bgg_body["collection_sync_configured"] is True
        assert "browser-secret-bgg-token" not in bgg_response.text()

        rag_response = page.request.get(f"{live_server}/api/settings/rag")
        assert rag_response.ok
        rag_body = rag_response.json()
        assert rag_body["embedding_provider_order"] == ["lmstudio", "ollama"]
        assert rag_body["generation_provider_order"] == ["lmstudio", "gemini"]
        assert rag_body["effective_embedding_provider"] == "lmstudio"
        assert rag_body["effective_generation_provider"] == "lmstudio"
        assert rag_body["automatic_fallback"] is False
        assert rag_body["providers"]["lmstudio"]["api_key_configured"] is True
        assert rag_body["providers"]["gemini"]["api_key_configured"] is True
        assert "browser-secret-lmstudio-key" not in rag_response.text()
        assert "browser-secret-gemini-key" not in rag_response.text()

        page.get_by_role("button", name="Chiudi impostazioni").click()
        page.get_by_role("button", name="Impostazioni").click()

        expect(page.locator("#bggUsername")).to_have_value("browser-user")
        expect(page.locator("#bggApplicationToken")).to_have_value("")
        expect(page.locator("#bggTokenHint")).to_contain_text("Token BGG configurato")
        expect(page.locator("#clearTokenRow")).to_be_visible()

        page.get_by_role("tab", name="AI e provider").click()
        page.locator("#lmstudioSettings summary").click()
        page.locator("#geminiSettings summary").click()
        expect(page.locator("#lmstudioApiKey")).to_have_value("")
        expect(page.locator("#lmstudioApiKeyHint")).to_contain_text("API key configurata")
        expect(page.locator("#clearLmstudioApiKeyRow")).to_be_visible()
        expect(page.locator("#geminiApiKey")).to_have_value("")
        expect(page.locator("#geminiApiKeyHint")).to_contain_text("API key configurata")
        expect(page.locator("#clearGeminiApiKeyRow")).to_be_visible()
    finally:
        context.close()


def test_catalog_bgg_sync_button_uses_manual_sync_endpoint(browser, live_server):
    context, page = new_page(browser)
    calls = []

    def status_route(route):
        route.fulfill(
            status=200,
            content_type="application/json",
            body=json.dumps(
                {
                    "configured": True,
                    "username": "browser-user",
                    "due": False,
                    "interval_seconds": 21600,
                    "last_attempt_at": "2026-10-03T08:00:00+00:00",
                    "last_success_at": "2026-10-03T08:00:00+00:00",
                    "last_error": None,
                    "last_result": None,
                }
            ),
        )

    def run_route(route):
        calls.append(route.request.method)
        route.fulfill(
            status=200,
            content_type="application/json",
            body=json.dumps(
                {
                    "configured": True,
                    "username": "browser-user",
                    "due": False,
                    "interval_seconds": 21600,
                    "last_attempt_at": "2026-10-03T09:00:00+00:00",
                    "last_success_at": "2026-10-03T09:00:00+00:00",
                    "last_error": None,
                    "last_result": None,
                    "result": {
                        "username": "browser-user",
                        "row_count": 2,
                        "created_count": 1,
                        "updated_count": 1,
                        "unchanged_count": 0,
                        "bgg_ids": [900001, 900002],
                        "created_bgg_ids": [900002],
                        "synced_at": "2026-10-03T09:00:00+00:00",
                    },
                }
            ),
        )

    try:
        import_csv(page, live_server)
        page.route("**/api/bgg-collection-sync", status_route)
        page.route("**/api/bgg-collection-sync/run", run_route)

        button = page.get_by_role("button", name="Sincronizza ora con BoardGameGeek")
        expect(button).to_be_visible()
        expect(page.locator(".sidebar-footer #catalogBggSync")).to_be_visible()
        expect(page.get_by_text("Backend locale", exact=True)).to_have_count(0)
        button.click()
        expect(page.locator("#toast")).to_contain_text("1 nuovi, 1 aggiornati")
        assert calls == ["POST"]
    finally:
        context.close()


def test_mobile_settings_and_drawer_accessibility(browser, live_server):
    context, page = new_page(browser, mobile=True)
    try:
        page.goto(live_server)
        menu = page.get_by_role("button", name="Apri navigazione")
        expect(menu).to_have_attribute("aria-expanded", "false")

        menu.click()
        expect(page.locator("#sidebarToggle")).to_have_attribute(
            "aria-expanded", "true"
        )
        expect(page.get_by_role("button", name="Impostazioni")).to_be_visible()
        page.get_by_role("button", name="Impostazioni").click()

        expect(page.locator("#settingsDialog")).to_be_visible()
        expect(page.locator("#appSidebar")).not_to_be_in_viewport()
        expect(page.get_by_role("tab", name="Generale")).to_have_attribute("aria-selected", "true")
        expect(page.locator("[data-settings-panel='general']")).to_be_visible()
        expect(page.locator("[data-settings-panel='providers']")).to_be_hidden()
        page.get_by_role("tab", name="AI e provider").click()
        expect(page.locator("[data-settings-panel='providers']")).to_be_visible()
        expect(page.locator("#ollamaSettings")).not_to_have_attribute("open", "")
        expect(page.locator("#lmstudioSettings")).not_to_have_attribute("open", "")
        expect(page.locator("#geminiSettings")).not_to_have_attribute("open", "")
        box = page.locator("#settingsDialog").bounding_box()
        assert box is not None
        assert box["x"] >= 0
        assert box["x"] + box["width"] <= 391
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")

        page.get_by_role("button", name="Chiudi impostazioni").click()
        menu = page.get_by_role("button", name="Apri navigazione")
        menu.click()
        expect(page.locator("#sidebarToggle")).to_have_attribute("aria-label", "Chiudi navigazione")
        page.keyboard.press("Escape")
        expect(page.get_by_role("button", name="Apri navigazione")).to_have_attribute(
            "aria-expanded", "false"
        )
        expect(page.locator("#appSidebar")).not_to_be_in_viewport()
    finally:
        context.close()


def test_mobile_admin_surfaces_do_not_overflow(browser, live_server):
    context, page = new_page(browser, mobile=True)
    try:
        for path, heading in (
            ("/reviews", "Fonti da verificare"),
            ("/discovery", "Ricerca regolamenti"),
            ("/updates", "Aggiornamenti regolamenti"),
        ):
            page.goto(f"{live_server}{path}")
            expect(page.get_by_role("heading", name=heading)).to_be_visible()
            assert page.evaluate(
                "document.documentElement.scrollWidth <= window.innerWidth + 1"
            )
    finally:
        context.close()


def test_game_detail_keeps_local_facts_and_rulebook_actions(browser, live_server):
    context, page = new_page(browser)
    try:
        import_csv(page, live_server)
        page.get_by_role("link", name="Apri Synthetic Alpha").click()

        summary = page.locator(".game-summary-rail")
        expect(summary).to_be_visible()
        expect(summary.get_by_text("Giocatori", exact=True)).to_be_visible()
        expect(summary.get_by_text("Età ufficiale", exact=True)).to_be_visible()
        expect(summary.get_by_text("10+", exact=True)).to_be_visible()

        description = page.locator(".game-description-panel")
        rules = page.get_by_role("heading", name="Regolamento", exact=True)
        expect(description).to_be_visible()
        expect(rules).to_be_visible()
        description_box = description.bounding_box()
        rules_box = rules.bounding_box()
        assert description_box is not None and rules_box is not None
        assert description_box["y"] < rules_box["y"]

        expect(page.locator(".cover-rating-overlay")).to_be_visible()
        expect(page.locator(".game-title-block")).to_be_visible()
        expect(page.get_by_role("button", name="Registra partita")).to_be_visible()

        expect(page.locator("#gameDiscoveryStatus")).not_to_be_visible()
        expect(page.get_by_role("button", name="Cerca regolamento")).to_be_visible()
        expect(page.get_by_role("button", name="Carica PDF")).to_be_visible()
    finally:
        context.close()


def test_scanner_manual_search_reports_owned_without_writing(browser, live_server):
    context, page = new_page(browser)
    try:
        import_csv(page, live_server)
        writes = []
        page.on("request", lambda request: writes.append(request.url)
                if request.method == "POST" and request.url.endswith("/collection") else None)
        _stub_unresolved_barcode_lookup(page, "4000000000999")
        open_barcode_scanner(page)
        page.locator("#scannerManualFallback").evaluate("el => el.open = true")
        page.locator("#scannerBarcode").fill("4000000000999")
        page.locator("#lookupBarcode").click()
        expect(page.locator("#scannerResult")).to_contain_text("Barcode non riconosciuto")
        page.locator("#scannerGameSearch").fill("Beta")
        page.locator("#scannerSearchGames").click()
        choice = page.locator("#scannerGameResults .scanner-game-choice")
        expect(choice).to_contain_text("Synthetic Beta Expansion")
        choice.click()
        expect(page.locator(".scanner-success")).to_contain_text("Già nella tua ludoteca")
        assert writes == []
    finally:
        context.close()


def test_scanner_adds_reference_game_to_library(browser, live_server, tmp_path):
    dump = tmp_path / "import" / "boardgames_ranks.csv"
    dump.write_text(
        "id,name,yearpublished,rank,bayesaverage,average,usersrated,is_expansion\n"
        "28720,Brass,2007,250,7.3,7.5,15000,0\n",
        encoding="utf-8",
    )
    context, page = new_page(browser)
    try:
        assert page.request.post(f"{live_server}/api/reference/import-dump").ok
        page.goto(live_server)
        _stub_unresolved_barcode_lookup(page, "4000000000999")
        open_barcode_scanner(page)
        page.locator("#scannerManualFallback").evaluate("el => el.open = true")
        page.locator("#scannerBarcode").fill("4000000000999")
        page.locator("#lookupBarcode").click()
        page.locator("#scannerGameSearch").fill("Brass")
        page.locator("#scannerGameSearch").press("Enter")
        choice = page.locator("#scannerGameResults .scanner-game-choice")
        expect(choice).to_contain_text("Brass")
        choice.click()
        expect(page.locator(".scanner-success")).to_contain_text("Brass")
        assert page.request.get(f"{live_server}/api/games/28720").status == 404
        page.locator("#scannerConfirm").click()
        expect(page.locator(".scanner-success")).to_contain_text("Aggiunto alla ludoteca")
        assert page.request.get(f"{live_server}/api/games/28720").json()["collection"]["own"]
        page.locator("#closeScanner").click()
        expect(page.locator('a[href="/games/28720"]').first).to_be_visible()
    finally:
        context.close()

def test_mobile_sidebar_and_scanner_dialog_do_not_overflow(browser, live_server):
    context, page = new_page(browser, mobile=True)
    try:
        page.goto(live_server)
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")
        expect(page.get_by_role("button", name="Apri navigazione")).to_be_visible()
        expect(page.get_by_role("button", name="Aggiungi gioco")).to_be_visible()

        page.get_by_role("button", name="Apri navigazione").click()
        page.wait_for_function(
            "document.querySelector('#appSidebar').getBoundingClientRect().x >= 0"
        )
        sidebar_box = page.locator("#appSidebar").bounding_box()
        assert sidebar_box is not None
        assert sidebar_box["x"] >= 0
        assert sidebar_box["x"] + sidebar_box["width"] <= 390
        expect(page.locator("#appSidebar").get_by_role("button", name="Scansiona barcode")).to_have_count(0)
        backdrop = page.locator("#sidebarBackdrop")
        backdrop_box = backdrop.bounding_box()
        assert backdrop_box is not None
        backdrop.click(position={"x": backdrop_box["width"] - 8, "y": 80})

        open_barcode_scanner(page)
        expect(page.locator("#scannerDialog")).to_be_visible()
        expect(page.locator("#appSidebar")).not_to_be_in_viewport()
        box = page.locator("#scannerDialog").bounding_box()
        assert box is not None
        assert box["x"] >= 0
        assert box["x"] + box["width"] <= 391
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")
    finally:
        context.close()



def test_document_upload_list_download_and_dedup(browser, live_server):
    context, page = new_page(browser)
    pdf_bytes = b"%PDF-1.4\nBoardGameCompanion test manual\n%%EOF\n"
    try:
        import_csv(page, live_server)
        page.get_by_role("link", name="Apri Synthetic Alpha").click()

        expect(page.get_by_text("Carica o cerca un PDF per abilitare le domande sulle regole.", exact=True)).to_be_visible()
        expect(page.locator(".game-document-card")).to_have_count(0)

        page.locator("#addDocument").click()
        expect(page.locator("#documentDialog")).to_be_visible()
        page.locator("#documentFile").set_input_files(
            {
                "name": "manuale-italiano.pdf",
                "mimeType": "application/pdf",
                "buffer": pdf_bytes,
            }
        )
        expect(page.locator("#documentFileName")).to_have_text("manuale-italiano.pdf")
        page.locator("#documentTitle").fill("Regolamento italiano")
        page.locator("#documentVersion").fill("v1.2")
        page.locator("#documentEdition").fill("Retail IT")
        page.locator("#documentSourceUrl").fill("https://publisher.example/manuale.pdf")
        page.locator("#documentOfficial").check()
        page.locator("#saveDocument").click()

        expect(page.locator("#documentDialog")).not_to_be_visible()
        expect(page.locator(".game-document-card")).to_have_count(1)
        card = page.locator(".game-document-card")
        expect(card).to_contain_text("Regolamento italiano")
        expect(card).to_contain_text("Regolamento")
        expect(card).to_contain_text("IT")
        expect(card).to_contain_text("Ufficiale")
        expect(card).to_contain_text("Versione v1.2")
        expect(card).to_contain_text("Edizione Retail IT")
        expect(card).to_contain_text("manuale-italiano.pdf")
        expect(card).to_contain_text("Upload manuale")
        expect(card).to_contain_text("https://publisher.example/manuale.pdf")

        href = page.locator(".document-download").get_attribute("href")
        assert href is not None
        response = page.request.get(f"{live_server}{href}")
        assert response.ok
        assert response.body() == pdf_bytes

        api_response = page.request.get(f"{live_server}/api/games/900001/documents")
        assert api_response.ok
        assert api_response.json()["count"] == 1

        page.locator("#addDocument").click()
        page.locator("#documentFile").set_input_files(
            {
                "name": "stesso-file-altro-nome.pdf",
                "mimeType": "application/pdf",
                "buffer": pdf_bytes,
            }
        )
        page.locator("#documentTitle").fill("Titolo che non deve duplicare il file")
        page.locator("#saveDocument").click()

        expect(page.locator("#documentDialog")).not_to_be_visible()
        expect(page.locator(".game-document-card")).to_have_count(1)
        expect(page.locator("#toast")).to_contain_text("già presente")
        api_response = page.request.get(f"{live_server}/api/games/900001/documents")
        assert api_response.json()["count"] == 1
    finally:
        context.close()


def test_document_metadata_is_escaped(browser, live_server):
    context, page = new_page(browser)
    pdf_bytes = b"%PDF-1.4\nXSS metadata test\n%%EOF\n"
    malicious = '<img src=x onerror="window.__bgc_doc_xss=1">'
    try:
        import_csv(page, live_server)
        page.get_by_role("link", name="Apri Synthetic Alpha").click()
        page.locator("#addDocument").click()
        page.locator("#documentFile").set_input_files(
            {
                "name": "safe.pdf",
                "mimeType": "application/pdf",
                "buffer": pdf_bytes,
            }
        )
        page.locator("#documentTitle").fill(malicious)
        page.locator("#saveDocument").click()

        expect(page.locator(".game-document-title")).to_contain_text("<img src=x")
        expect(page.locator(".game-document-card")).to_contain_text("Non ufficiale")
        assert page.evaluate("window.__bgc_doc_xss") is None
        assert page.locator(".game-document-title img").count() == 0
    finally:
        context.close()


def test_mobile_document_dialog_and_cards_do_not_overflow(browser, live_server):
    context, page = new_page(browser, mobile=True)
    try:
        import_csv(page, live_server)
        page.get_by_role("link", name="Apri Synthetic Alpha").click()
        page.locator("#addDocument").click()

        expect(page.locator("#documentDialog")).to_be_visible()
        box = page.locator("#documentDialog").bounding_box()
        assert box is not None
        assert box["x"] >= 0
        assert box["x"] + box["width"] <= 391
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")

        page.locator("#cancelDocumentDialog").click()
        expect(page.locator("#documentDialog")).not_to_be_visible()
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")
    finally:
        context.close()


def test_review_queue_ui_allows_explicit_approval(browser, live_server):
    context, page = new_page(browser)
    state = {"status": "pending", "decision_source": None}
    decisions = []

    def item():
        return {
            "id": "review-1",
            "bgg_id": 900001,
            "game_title": "Synthetic Alpha",
            "candidate_key": "a" * 64,
            "candidate": {
                "provider": "community-example",
                "source_kind": "community",
                "url": "https://community.example/rules.pdf",
                "language": "it",
                "document_type": "rulebook",
                "official": False,
                "confidence": 70,
            },
            "policy_action": "review",
            "policy_reasons": [
                "review:unofficial-source",
                "review:confidence:70",
                "bgg_id:exact",
                "language:it",
            ],
            "status": state["status"],
            "decision_source": state["decision_source"],
            "decision_note": None,
            "created_at": "2026-09-23T18:00:00+00:00",
            "updated_at": "2026-09-23T18:00:00+00:00",
            "decided_at": None,
        }

    def pending_route(route):
        items = [item()] if state["status"] == "pending" else []
        route.fulfill(
            status=200,
            content_type="application/json",
            body=__import__("json").dumps(
                {
                    "total": len(items),
                    "limit": 50,
                    "offset": 0,
                    "items": items,
                    "corrupt_count": 0,
                    "corrupt_items": [],
                }
            ),
        )

    def decided_route(route):
        items = [item()] if state["status"] != "pending" else []
        route.fulfill(
            status=200,
            content_type="application/json",
            body=__import__("json").dumps(
                {
                    "total": len(items),
                    "limit": 50,
                    "offset": 0,
                    "items": items,
                    "corrupt_count": 0,
                    "corrupt_items": [],
                }
            ),
        )

    def decision_route(route):
        decisions.append(route.request.post_data_json)
        state["status"] = "approved"
        state["decision_source"] = "user"
        route.fulfill(
            status=200,
            content_type="application/json",
            body=__import__("json").dumps(item()),
        )

    try:
        page.route(
            re.compile(r".*/api/rulebook-reviews\?status=pending&limit=50&offset=0$"),
            pending_route,
        )
        page.route(
            re.compile(r".*/api/rulebook-reviews\?status=decided&limit=50&offset=0$"),
            decided_route,
        )
        page.route("**/api/rulebook-reviews/review-1/decision", decision_route)

        page.goto(live_server)
        page.get_by_role("button", name="Impostazioni").click()
        page.get_by_role("tab", name="Regolamenti").click()
        page.locator("#settingsDialog").get_by_role("link", name="Fonti da verificare").click()
        expect(page).to_have_url(f"{live_server}/reviews")
        expect(page.get_by_role("heading", name="Fonti da verificare")).to_be_visible()
        expect(page.locator(".review-card")).to_have_count(1)
        expect(page.locator(".review-card")).to_contain_text("Synthetic Alpha")
        expect(page.locator(".review-card")).to_contain_text("community")
        expect(page.get_by_role("button", name="Approva")).to_be_visible()

        page.get_by_role("button", name="Approva").click()
        expect(page.locator("#toast")).to_contain_text("Candidato approvato")
        expect(page.locator(".review-status-approved")).to_have_text("Approvato")
        assert decisions == [{"decision": "approved"}]
    finally:
        context.close()


def test_review_queue_ui_paginates_all_pending_items(browser, live_server):
    context, page = new_page(browser)

    def make_item(index):
        return {
            "id": f"review-{index}",
            "bgg_id": 900001,
            "game_title": f"Review Game {index:03d}",
            "candidate_key": f"{index:064x}",
            "candidate": {
                "provider": "community-example",
                "source_kind": "community",
                "url": f"https://community.example/{index}.pdf",
                "language": "it",
                "document_type": "rulebook",
                "official": False,
                "confidence": 70,
            },
            "policy_action": "review",
            "policy_reasons": ["review:unofficial-source"],
            "status": "pending",
            "decision_source": None,
            "decision_note": None,
            "created_at": "2026-09-23T18:00:00+00:00",
            "updated_at": "2026-09-23T18:00:00+00:00",
            "decided_at": None,
        }
    items = [make_item(index) for index in range(101)]

    def pending_route(route):
        match = re.search(r"offset=(\d+)$", route.request.url)
        assert match is not None
        offset = int(match.group(1))
        page_items = items[offset:offset + 50]
        route.fulfill(
            status=200,
            content_type="application/json",
            body=__import__("json").dumps(
                {
                    "total": len(items),
                    "limit": 50,
                    "offset": offset,
                    "items": page_items,
                    "corrupt_count": 0,
                    "corrupt_items": [],
                }
            ),
        )

    def decided_route(route):
        route.fulfill(
            status=200,
            content_type="application/json",
            body=__import__("json").dumps(
                {
                    "total": 0,
                    "limit": 50,
                    "offset": 0,
                    "items": [],
                    "corrupt_count": 0,
                    "corrupt_items": [],
                }
            ),
        )
    try:
        page.route(
            re.compile(
                r".*/api/rulebook-reviews\?status=pending&limit=50&offset=\d+$"
            ),
            pending_route,
        )
        page.route(
            re.compile(r".*/api/rulebook-reviews\?status=decided&limit=50&offset=0$"),
            decided_route,
        )

        page.goto(f"{live_server}/reviews")
        expect(page.locator(".review-counter")).to_have_text("101 da verificare")
        expect(page.locator(".review-card")).to_have_count(50)
        expect(page.locator(".review-pagination")).to_contain_text("1–50 di 101")

        page.get_by_role("button", name="Successiva").click()
        expect(page.locator(".review-card")).to_have_count(50)
        expect(page.locator(".review-pagination")).to_contain_text("51–100 di 101")

        page.get_by_role("button", name="Successiva").click()
        expect(page.locator(".review-card")).to_have_count(1)
        expect(page.locator(".review-card")).to_contain_text("Review Game 100")
        expect(page.locator(".review-pagination")).to_contain_text("101–101 di 101")
    finally:
        context.close()


def test_review_queue_ui_refreshes_after_conflicting_decision(browser, live_server):
    context, page = new_page(browser)
    state = {"status": "pending", "decision_source": None}

    def item():
        return {
            "id": "review-conflict",
            "bgg_id": 900001,
            "game_title": "Concurrent Game",
            "candidate_key": "b" * 64,
            "candidate": {
                "provider": "community-example",
                "source_kind": "community",
                "url": "https://community.example/conflict.pdf",
                "language": "it",
                "document_type": "rulebook",
                "official": False,
                "confidence": 70,
            },
            "policy_action": "review",
            "policy_reasons": ["review:unofficial-source"],
            "status": state["status"],
            "decision_source": state["decision_source"],
            "decision_note": None,
            "created_at": "2026-09-23T18:00:00+00:00",
            "updated_at": "2026-09-23T18:00:00+00:00",
            "decided_at": None,
        }
    def list_payload(pending):
        items = [item()] if (state["status"] == "pending") is pending else []
        return __import__("json").dumps(
            {
                "total": len(items),
                "limit": 50,
                "offset": 0,
                "items": items,
                "corrupt_count": 0,
                "corrupt_items": [],
            }
        )

    def pending_route(route):
        route.fulfill(
            status=200,
            content_type="application/json",
            body=list_payload(True),
        )

    def decided_route(route):
        route.fulfill(
            status=200,
            content_type="application/json",
            body=list_payload(False),
        )

    def conflict_route(route):
        state["status"] = "rejected"
        state["decision_source"] = "user"
        route.fulfill(
            status=409,
            content_type="application/json",
            body='{"detail":"Rulebook review is already rejected"}',
        )
    try:
        page.route(
            re.compile(r".*/api/rulebook-reviews\?status=pending&limit=50&offset=0$"),
            pending_route,
        )
        page.route(
            re.compile(r".*/api/rulebook-reviews\?status=decided&limit=50&offset=0$"),
            decided_route,
        )
        page.route(
            "**/api/rulebook-reviews/review-conflict/decision",
            conflict_route,
        )

        page.goto(f"{live_server}/reviews")
        expect(page.get_by_role("button", name="Approva")).to_be_visible()
        page.get_by_role("button", name="Approva").click()

        expect(page.locator("#toast")).to_contain_text("already rejected")
        expect(page.locator(".review-status-rejected")).to_have_text("Rifiutato")
        expect(page.get_by_role("button", name="Approva")).to_have_count(0)
    finally:
        context.close()


def test_rulebook_updates_ui_schedule_and_run_controls(browser, live_server):
    context, page = new_page(browser)
    state = {
        "id": "target-1",
        "review_item_id": "review-update-1",
        "bgg_id": 900001,
        "game_title": "Synthetic Alpha",
        "provider": "publisher-test",
        "source_kind": "official_publisher",
        "url": "https://publisher.example/rules.pdf",
        "review_status": "approved",
        "enabled": True,
        "interval_seconds": 2592000,
        "next_check_at": "2026-10-23T18:00:00+00:00",
        "last_checked_at": None,
        "last_success_at": None,
        "last_document_id": None,
        "last_sha256": None,
        "consecutive_failures": 0,
        "last_outcome": None,
        "last_failure_code": None,
        "last_failure_message": None,
        "leased": False,
        "lease_until": None,
        "created_at": "2026-09-23T18:00:00+00:00",
        "updated_at": "2026-09-23T18:00:00+00:00",
    }
    patch_requests = []
    run_requests = []

    def list_route(route):
        route.fulfill(
            status=200,
            content_type="application/json",
            body=__import__("json").dumps(
                {
                    "total": 1,
                    "limit": 50,
                    "offset": 0,
                    "items": [state.copy()],
                    "worker": {
                        "enabled": True,
                        "poll_seconds": 60,
                        "batch_size": 5,
                    },
                }
            ),
        )

    def patch_route(route):
        payload = route.request.post_data_json
        patch_requests.append(payload)
        if "enabled" in payload:
            state["enabled"] = payload["enabled"]
        if "interval_seconds" in payload:
            state["interval_seconds"] = payload["interval_seconds"]
        route.fulfill(
            status=200,
            content_type="application/json",
            body=__import__("json").dumps(state),
        )

    def run_route(route):
        run_requests.append(True)
        state["last_outcome"] = "created"
        state["last_checked_at"] = "2026-09-23T19:00:00+00:00"
        state["last_success_at"] = state["last_checked_at"]
        state["last_document_id"] = "document-1"
        state["last_sha256"] = "a" * 64
        state["next_check_at"] = "2026-09-30T19:00:00+00:00"
        route.fulfill(
            status=200,
            content_type="application/json",
            body=__import__("json").dumps(
                {
                    "target_id": state["id"],
                    "review_item_id": state["review_item_id"],
                    "run_id": "run-1",
                    "outcome": "created",
                    "document": {"id": "document-1"},
                    "next_check_at": state["next_check_at"],
                }
            ),
        )

    try:
        page.route(
            re.compile(r".*/api/rulebook-updates\?limit=50&offset=0$"),
            list_route,
        )
        page.route(
            "**/api/rulebook-updates/review-update-1/run",
            run_route,
        )
        page.route(
            "**/api/rulebook-updates/review-update-1",
            patch_route,
        )

        page.goto(live_server)
        page.get_by_role("button", name="Impostazioni").click()
        page.get_by_role("tab", name="Regolamenti").click()
        page.locator("#settingsDialog").get_by_role("link", name="Aggiornamenti").click()
        expect(page).to_have_url(f"{live_server}/updates")
        expect(
            page.get_by_role("heading", name="Aggiornamenti regolamenti")
        ).to_be_visible()
        expect(page.locator(".update-card")).to_have_count(1)
        expect(page.locator(".update-card")).to_contain_text("Synthetic Alpha")
        expect(page.locator(".update-worker-state")).to_contain_text(
            "ogni 1 minuto"
        )

        page.locator(".update-interval").select_option("604800")
        expect(page.locator(".update-interval")).to_have_value("604800")
        assert {"interval_seconds": 604800} in patch_requests

        page.get_by_role("button", name="Pausa").click()
        expect(page.get_by_role("button", name="Riprendi")).to_be_visible()
        expect(page.locator(".update-status-paused")).to_have_text("In pausa")
        assert {"enabled": False} in patch_requests

        page.get_by_role("button", name="Controlla ora").click()
        expect(page.locator("#toast")).to_contain_text("Nuova versione archiviata")
        expect(page.locator(".update-card")).to_contain_text("SHA aaaaaaaaaaaa")
        assert len(run_requests) == 1

        page.get_by_role("button", name="Riprendi").click()
        expect(page.get_by_role("button", name="Pausa")).to_be_visible()
        expect(page.locator(".update-status-created")).to_have_text(
            "Nuova versione"
        )
    finally:
        context.close()


def test_mobile_updates_page_has_no_horizontal_overflow(browser, live_server):
    context, page = new_page(browser, mobile=True)

    def list_route(route):
        route.fulfill(
            status=200,
            content_type="application/json",
            body=__import__("json").dumps(
                {
                    "total": 1,
                    "limit": 50,
                    "offset": 0,
                    "items": [
                        {
                            "id": "target-mobile",
                            "review_item_id": "review-mobile",
                            "bgg_id": 900001,
                            "game_title": "Synthetic Alpha",
                            "provider": "publisher-test",
                            "source_kind": "official_publisher",
                            "url": "https://publisher.example/very/long/path/rules.pdf",
                            "review_status": "approved",
                            "enabled": True,
                            "interval_seconds": 2592000,
                            "next_check_at": "2026-10-23T18:00:00+00:00",
                            "last_checked_at": None,
                            "last_success_at": None,
                            "last_document_id": None,
                            "last_sha256": None,
                            "consecutive_failures": 0,
                            "last_outcome": None,
                            "last_failure_code": None,
                            "last_failure_message": None,
                            "leased": False,
                            "lease_until": None,
                            "created_at": "2026-09-23T18:00:00+00:00",
                            "updated_at": "2026-09-23T18:00:00+00:00",
                        }
                    ],
                    "worker": {
                        "enabled": True,
                        "poll_seconds": 60,
                        "batch_size": 5,
                    },
                }
            ),
        )

    try:
        page.route(
            re.compile(r".*/api/rulebook-updates\?limit=50&offset=0$"),
            list_route,
        )
        page.goto(f"{live_server}/updates")
        expect(page.locator(".update-card")).to_have_count(1)
        expect(page.get_by_role("button", name="Controlla ora")).to_be_visible()
        assert page.evaluate(
            "document.documentElement.scrollWidth <= window.innerWidth + 1"
        )
    finally:
        context.close()


def _install_camera_stub(page, *, native_code: str | None = None) -> None:
    page.add_init_script(
        """
        Object.defineProperty(navigator, "mediaDevices", {
          configurable: true,
          value: {
            getUserMedia: async () => {
              window.__bgcCameraRequests = (window.__bgcCameraRequests || 0) + 1;
              return new MediaStream();
            },
          },
        });
        HTMLMediaElement.prototype.play = function () { return Promise.resolve(); };
        try {
          Object.defineProperty(HTMLMediaElement.prototype, "readyState", {
            configurable: true,
            get() { return 4; },
          });
        } catch (_) {}
        """
    )
    if native_code is not None:
        page.add_init_script(
            f"""
            window.BarcodeDetector = class {{
              static async getSupportedFormats() {{
                return ["ean_13", "ean_8", "upc_a", "upc_e"];
              }}
              constructor(options) {{ window.__bgcNativeFormats = options.formats; }}
              async detect() {{ return [{{rawValue: {native_code!r}}}]; }}
            }};
            """
        )


def _stub_unresolved_barcode_lookup(page, barcode: str) -> None:
    normalized = re.sub(r"[^0-9A-Za-z]+", "", barcode)
    page.route(
        "**/api/barcodes/lookup",
        lambda route: route.fulfill(
            status=200,
            content_type="application/json",
            body=json.dumps(
                {
                    "count": 0,
                    "matches": [],
                    "normalized": normalized,
                    "resolution": "unresolved",
                    "product": None,
                    "auto_match": None,
                    "candidates": [],
                    "external_lookup": "test_stub",
                }
            ),
        ),
    )


def test_barcode_scanner_starts_camera_and_native_lookup_automatically(browser, live_server):
    context, page = new_page(browser, mobile=True)
    _install_camera_stub(page, native_code="8001234567890")
    try:
        _stub_unresolved_barcode_lookup(page, "8001234567890")
        page.goto(live_server)
        open_barcode_scanner(page)

        expect(page.locator("#scannerDialog")).to_be_visible()
        expect(page.locator("#scannerResult")).to_contain_text("Barcode non riconosciuto")
        expect(page.locator("#scannerBarcode")).to_have_value("8001234567890")
        assert page.evaluate("window.__bgcCameraRequests") == 1
        assert page.evaluate("window.__bgcNativeFormats") == [
            "ean_13",
            "ean_8",
            "upc_a",
            "upc_e",
        ]
        expect(page.locator("#scannerManualFallback")).not_to_have_attribute("open", "")
    finally:
        context.close()


def test_barcode_scanner_uses_zxing_when_native_detector_is_missing(browser, live_server):
    context, page = new_page(browser, mobile=True)
    _install_camera_stub(page)
    page.add_init_script(
        """
        Object.defineProperty(window, "BarcodeDetector", {
          configurable: true,
          value: undefined,
        });
        """
    )
    page.route(
        "**/static/zxing-browser-0.2.1.min.js",
        lambda route: route.fulfill(
            content_type="application/javascript",
            body="""
            window.ZXingBrowser = {
              BarcodeFormat: {EAN_13: 1, EAN_8: 2, UPC_A: 3, UPC_E: 4},
              BrowserMultiFormatReader: class {
                set possibleFormats(value) { window.__bgcZxingFormats = value; }
                async decodeFromConstraints(constraints, video, callback) {
                  window.__bgcZxingConstraints = constraints;
                  video.srcObject = new MediaStream();
                  setTimeout(() => callback({getText: () => "9781234567897"}), 0);
                  return {stop() { window.__bgcZxingStopped = true; }};
                }
              }
            };
            """,
        ),
    )

    try:
        _stub_unresolved_barcode_lookup(page, "9781234567897")
        page.goto(live_server)
        open_barcode_scanner(page)
        expect(page.locator("#scannerResult")).to_contain_text("Barcode non riconosciuto")
        expect(page.locator("#scannerBarcode")).to_have_value("9781234567897")
        assert page.evaluate("window.__bgcZxingFormats") == [1, 2, 3, 4]
        constraints = page.evaluate("window.__bgcZxingConstraints")
        assert constraints["video"]["facingMode"]["ideal"] == "environment"
        assert page.evaluate("window.__bgcZxingStopped") is True
    finally:
        context.close()


def test_manual_barcode_submit_wins_over_late_camera_detection(browser, live_server):
    context, page = new_page(browser, mobile=True)
    _install_camera_stub(page)
    page.add_init_script(
        """
        window.BarcodeDetector = class {
          static async getSupportedFormats() {
            return ["ean_13", "ean_8", "upc_a", "upc_e"];
          }
          async detect() {
            window.__bgcDetectCalls = (window.__bgcDetectCalls || 0) + 1;
            return await new Promise((resolve) => {
              window.__bgcResolveDetection = resolve;
            });
          }
        };
        """
    )
    try:
        _stub_unresolved_barcode_lookup(page, "1234567890123")
        page.goto(live_server)
        open_barcode_scanner(page)
        page.wait_for_function("window.__bgcResolveDetection !== undefined")

        page.locator("#scannerManualFallback").evaluate("(node) => { node.open = true; }")
        page.locator("#scannerBarcode").fill("1234567890123")
        page.locator("#lookupBarcode").click()
        expect(page.locator("#scannerResult")).to_contain_text("Barcode non riconosciuto")
        expect(page.locator("#scannerBarcode")).to_have_value("1234567890123")

        page.evaluate(
            "window.__bgcResolveDetection([{rawValue: '9999999999999'}])"
        )
        page.wait_for_timeout(100)
        expect(page.locator("#scannerBarcode")).to_have_value("1234567890123")
        expect(page.locator("#scannerResult")).to_contain_text("1234567890123")
    finally:
        context.close()


def test_closing_scanner_cancels_pending_camera_start(browser, live_server):
    context, page = new_page(browser, mobile=True)
    page.add_init_script(
        """
        Object.defineProperty(navigator, "mediaDevices", {
          configurable: true,
          value: {
            getUserMedia: () => new Promise((resolve) => {
              window.__bgcResolveCamera = resolve;
            }),
          },
        });
        HTMLMediaElement.prototype.play = function () { return Promise.resolve(); };
        window.BarcodeDetector = class {
          static async getSupportedFormats() {
            return ["ean_13", "ean_8", "upc_a", "upc_e"];
          }
          async detect() { return []; }
        };
        """
    )
    try:
        page.goto(live_server)
        open_barcode_scanner(page)
        page.wait_for_function("typeof window.__bgcResolveCamera === 'function'")

        page.get_by_role("button", name="Chiudi scanner").click()
        expect(page.locator("#scannerDialog")).not_to_be_visible()

        page.evaluate(
            "window.__bgcResolveCamera(new MediaStream())"
        )
        page.wait_for_timeout(100)
        assert page.evaluate(
            "document.querySelector('#scannerVideo').srcObject === null"
        )
        expect(page.locator("#scannerDialog")).not_to_be_visible()
    finally:
        context.close()


def _rag_document_response() -> dict:
    return {
        "bgg_id": 900001,
        "count": 1,
        "items": [
            {
                "id": "doc-rag",
                "document_type": "rulebook",
                "language": "it",
                "title": "Regolamento RAG",
                "version_label": "v2",
                "edition": "Retail IT",
                "original_filename": "rules.pdf",
                "size_bytes": 12345,
                "source": {
                    "kind": "official_publisher",
                    "provider": "publisher-test",
                    "url": "https://publisher.example/rules.pdf",
                    "official": True,
                },
            }
        ],
    }


def _rag_answer_response() -> dict:
    return {
        "status": "answer",
        "reason": None,
        "game": {"id": 1, "bgg_id": 900001, "title": "Synthetic Alpha"},
        "query": "Come si prepara?",
        "answer": "Si usano cinque carte. [1]",
        "claims": [
            {
                "text": 'Si usano cinque carte <img src=x onerror="window.__bgc_rag_xss=1">.',
                "citations": [1],
                "supports": [
                    {
                        "citation": 1,
                        "evidence_id": "E1",
                        "quote": "Setup uses five cards.",
                    }
                ],
            }
        ],
        "citations": [
            {
                "index": 1,
                "document": {
                    "id": "doc-rag",
                    "document_type": "rulebook",
                    "language": "it",
                    "version_label": "v2",
                    "edition": "Retail IT",
                    "published_at": "2026-01-01",
                    "official": True,
                    "source_kind": "official_publisher",
                    "source_provider": "publisher-test",
                    "source_url": "https://publisher.example/rules.pdf",
                },
                "page": {
                    "id": "page-2",
                    "number": 2,
                    "text_sha256": "c" * 64,
                },
                "evidence": [
                    {
                        "evidence_id": "E1",
                        "chunk_id": "chunk-1",
                        "chunk_index": 0,
                        "score": 0.94,
                    }
                ],
            }
        ],
        "retrieval": {
            "provider": "fake-embed",
            "model": "embed-v1",
            "model_digest": "e" * 64,
            "coverage": {
                "current_document_count": 1,
                "embedded_document_count": 1,
                "missing_document_ids": [],
            },
            "selected_tier": {
                "rank": 0,
                "name": "official-requested-language",
            },
            "retrieved_evidence_count": 1,
            "generation_evidence_count": 1,
        },
        "conflicts": {
            "has_conflict": True,
            "selected_cohort": {
                "version_label": "v2",
                "edition": "Retail IT",
            },
            "excluded_cohorts": [
                {
                    "version_label": "v1",
                    "edition": "Retail IT",
                    "candidate_count": 2,
                }
            ],
        },
        "generation": {
            "provider": "ollama",
            "model": "rules-test:latest",
            "model_digest": "f" * 64,
        },
    }


def test_rag_query_ui_renders_grounded_citations_and_conflicts(browser, live_server):
    context, page = new_page(browser)
    answer_requests = []

    def answer_route(route):
        answer_requests.append(route.request.post_data_json)
        route.fulfill(
            status=200,
            content_type="application/json",
            body=json.dumps(_rag_answer_response()),
        )
    try:
        import_csv(page, live_server)
        page.route(
            "**/api/games/900001/documents",
            lambda route: route.fulfill(
                status=200,
                content_type="application/json",
                body=json.dumps(_rag_document_response()),
            ),
        )
        page.route(
            "**/api/document-index-jobs?document_id=doc-rag&limit=1",
            lambda route: route.fulfill(
                status=200,
                content_type="application/json",
                body=json.dumps(
                    {
                        "count": 1,
                        "items": [
                            {
                                "document_id": "doc-rag",
                                "status": "succeeded",
                                "stage": "complete",
                            }
                        ],
                    }
                ),
            ),
        )
        page.route("**/api/games/900001/answer", answer_route)

        page.get_by_role("link", name="Apri Synthetic Alpha").click()
        expect(page.locator("#ragPanel")).to_be_visible()
        expect(page.locator("#ragIndexStatus")).to_contain_text("Puoi fare una domanda sui documenti")

        page.locator("#ragQuestion").fill("Come si prepara?")
        page.locator("#ragAsk").click()
        expect(page.locator(".rag-answer")).to_be_visible()
        expect(page.locator(".rag-claim")).to_contain_text("<img src=x")
        assert page.locator(".rag-claim img").count() == 0
        assert page.evaluate("window.__bgc_rag_xss") is None
        expect(page.locator(".rag-conflict")).to_contain_text("Conflitto di versione")
        expect(page.locator(".rag-conflict")).to_contain_text("Versione v1")
        expect(page.locator(".rag-citation-card")).to_contain_text("Pagina 2")
        expect(page.locator(".rag-citation-card")).to_contain_text("Versione v2")
        expect(page.locator(".rag-citation-card")).to_contain_text("Retail IT")
        expect(page.locator(".rag-citation-card")).to_contain_text("Ufficiale")

        pdf_href = page.locator(".rag-citation-card a").get_attribute("href")
        assert pdf_href == "/api/documents/doc-rag/file#page=2"
        assert answer_requests == [
            {
                "query": "Come si prepara?",
                "language": "it",
                "document_type": None,
                "version_label": None,
                "edition": None,
            }
        ]

        page.locator(".rag-citation-ref").click()
        expect(page.locator(".rag-citation-card")).to_have_class(
            re.compile(r".*rag-highlight.*")
        )
        page.locator(".rag-document-jump").click()
        expect(page.locator("#gameDocumentsDisclosure")).to_have_attribute("open", "")
        expect(page.locator(".game-document-card")).to_be_focused()
        expect(page.locator(".game-document-card")).to_have_class(
            re.compile(r".*rag-highlight.*")
        )
    finally:
        context.close()


def test_rag_not_found_can_prepare_full_document_index(browser, live_server):
    context, page = new_page(browser)
    state = {"status": "failed"}
    retry_calls = []

    def job_route(route):
        route.fulfill(
            status=200,
            content_type="application/json",
            body=json.dumps(
                {
                    "count": 1,
                    "items": [
                        {
                            "document_id": "doc-rag",
                            "status": state["status"],
                            "stage": "embeddings" if state["status"] == "failed" else "complete",
                            "last_error_code": (
                                "EmbeddingProviderError"
                                if state["status"] == "failed"
                                else None
                            ),
                            "last_error_message": (
                                "Gemini embedding request failed with HTTP 429 after retries"
                                if state["status"] == "failed"
                                else None
                            ),
                        }
                    ],
                }
            ),
        )

    def retry_route(route):
        retry_calls.append(True)
        state["status"] = "succeeded"
        route.fulfill(
            status=200,
            content_type="application/json",
            body=json.dumps(
                {
                    "document_id": "doc-rag",
                    "status": "succeeded",
                    "stage": "complete",
                    "embeddings": {
                        "provider_message": (
                            "Gemini failed (HTTP 429 / quota) -> Qwen OK"
                        )
                    },
                }
            ),
        )

    not_found = {
        "status": "not_found",
        "reason": "index_incomplete",
        "game": {"id": 1, "bgg_id": 900001, "title": "Synthetic Alpha"},
        "query": "Quando finisce il turno?",
        "answer": None,
        "claims": [],
        "citations": [],
        "retrieval": {
            "provider": "fake",
            "model": "embed",
            "model_digest": "e" * 64,
            "coverage": {
                "current_document_count": 1,
                "embedded_document_count": 0,
                "missing_document_ids": ["doc-rag"],
            },
            "selected_tier": None,
        },
        "conflicts": {
            "has_conflict": False,
            "selected_cohort": None,
            "excluded_cohorts": [],
        },
        "generation": None,
    }
    try:
        import_csv(page, live_server)
        page.route(
            "**/api/games/900001/documents",
            lambda route: route.fulfill(
                status=200,
                content_type="application/json",
                body=json.dumps(_rag_document_response()),
            ),
        )
        page.route(
            "**/api/document-index-jobs?document_id=doc-rag&limit=1",
            job_route,
        )
        page.route(
            "**/api/documents/doc-rag/auto-index/run",
            retry_route,
        )
        page.route(
            "**/api/games/900001/answer",
            lambda route: route.fulfill(
                status=200,
                content_type="application/json",
                body=json.dumps(not_found),
            ),
        )

        page.get_by_role("link", name="Apri Synthetic Alpha").click()
        expect(page.locator("#ragIndexStatus")).to_contain_text(
            "Preparazione interrotta"
        )
        expect(page.get_by_role("button", name="Riprova preparazione")).to_be_visible()
        expect(page.locator("#ragAsk")).to_be_disabled()
        page.get_by_role("button", name="Riprova preparazione").click()
        expect(page.locator("#ragAsk")).to_be_enabled()

        page.locator("#ragQuestion").fill("Quando finisce il turno?")
        page.locator("#ragAsk").click()
        expect(page.locator(".rag-state-not-found")).to_contain_text(
            "Nessuna risposta affidabile"
        )
        page.locator(".rag-state-not-found .rag-prepare-index").click()
        expect(page.locator("#ragIndexStatus")).to_contain_text(
            "Puoi fare una domanda sui documenti"
        )
        expect(page.locator(".toast")).to_contain_text("Richiesta di preparazione completata")
        assert retry_calls == [True, True]
    finally:
        context.close()

def test_mobile_rag_query_panel_has_no_horizontal_overflow(browser, live_server):
    context, page = new_page(browser, mobile=True)
    try:
        import_csv(page, live_server)
        page.get_by_role("link", name="Apri Synthetic Alpha").click()

        expect(page.locator("#ragPanel")).to_have_count(0)
        expect(page.locator("#ragIndexStatus")).to_contain_text(
            "Carica o cerca un PDF per abilitare le domande"
        )
        box = page.locator("#gameRules").bounding_box()
        assert box is not None
        assert box["x"] >= 0
        assert box["x"] + box["width"] <= 391
        assert page.evaluate(
            "document.documentElement.scrollWidth <= window.innerWidth + 1"
        )
    finally:
        context.close()



@pytest.mark.parametrize(
    ("title", "expected_phrase"),
    [
        ('Game" site:example.invalid "manual', "Game site:example.invalid manual"),
        ('Game\\" site:example.invalid "manual', "Game site:example.invalid manual"),
        ('“Game” site:example.invalid „manual‟', "Game site:example.invalid manual"),
        ('My <img src=x onerror="alert(1)">', "My <img src=x onerror= alert(1) >"),
        ("L'isola del tesoro", "L'isola del tesoro"),
        ("天空の城ラピュタ – Café 🔥", "天空の城ラピュタ – Café 🔥"),
        ("Cafe\u0301 et l'Île", "Café et l'Île"),
        ("Alpha\u0001\tBeta\u2028Gamma\\", "Alpha Beta Gamma"),
    ],
)
def test_google_rulebook_query_treats_title_as_literal_phrase(
    browser, live_server, title, expected_phrase
):
    context, page = new_page(browser)
    try:
        page.goto(live_server)
        # Exercise the shipped JavaScript, not a second implementation in Python.
        href = page.evaluate("(value) => import('/static/app.js').then((m) => m.googleRulebookSearchUrl(value))", title)
        parsed = urlsplit(href)
        assert (parsed.scheme, parsed.netloc, parsed.path) == (
            "https", "www.google.com", "/search"
        )
        query = parse_qs(parsed.query)["q"][0]
        assert query == f'"{expected_phrase}" regolamento italiano pdf'
        assert query.count('"') == 2
    finally:
        context.close()


def test_google_rulebook_query_control_only_title_uses_safe_fallback(
    browser, live_server
):
    context, page = new_page(browser)
    try:
        page.goto(live_server)
        href = page.evaluate(
            "(value) => import('/static/app.js').then((m) => m.googleRulebookSearchUrl(value))",
            '\u0001"\\\u2028',
        )
        assert parse_qs(urlsplit(href).query)["q"] == ["regolamento italiano pdf"]
    finally:
        context.close()


def test_google_rulebook_query_injection_from_imported_csv(browser, live_server, tmp_path):
    malicious_title = 'Game" site:example.invalid "manual'
    with SAMPLE.open("r", encoding="utf-8", newline="") as source:
        reader = csv.DictReader(source)
        fieldnames = reader.fieldnames
        rows = list(reader)
    rows[0]["objectname"] = malicious_title
    rows[0]["originalname"] = malicious_title
    fixture = tmp_path / "untrusted_title.csv"
    with fixture.open("w", encoding="utf-8", newline="") as target:
        writer = csv.DictWriter(target, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(rows)

    context, page = new_page(browser)
    google_requests = []
    context.on(
        "request",
        lambda request: google_requests.append(request.url)
        if request.url.startswith("https://www.google.com/")
        else None,
    )
    try:
        import_csv(page, live_server, fixture)
        page.goto(f"{live_server}/games/900001")
        expect(page.locator(".detail-main h1")).to_have_text(malicious_title)
        expect(page.get_by_role("link", name="Cerca su Google")).to_have_count(0)
        expect(page.get_by_role("button", name="Cerca regolamento")).to_be_visible()
        href = page.evaluate(
            "(value) => import('/static/app.js').then((m) => m.googleRulebookSearchUrl(value))",
            malicious_title,
        )
        query = parse_qs(urlsplit(href).query)["q"][0]
        assert query == '"Game site:example.invalid manual" regolamento italiano pdf'
        assert google_requests == []
        expect(page.get_by_role("button", name="Carica PDF")).to_be_visible()
    finally:
        context.close()


def test_rulebook_search_uses_known_sources_then_google_only_after_clean_miss(
    browser, live_server
):
    context, page = new_page(browser)
    state = {
        "candidates_found": 0,
        "provider_failures": 0,
        "last_finished_at": None,
    }
    discovery_requests = []
    google_requests = []
    context.on(
        "request",
        lambda request: google_requests.append(request.url)
        if request.url.startswith("https://www.google.com/")
        else None,
    )

    def discovery_status(route):
        route.fulfill(
            status=200,
            content_type="application/json",
            body=json.dumps(state),
        )

    def discovery_run(route):
        discovery_requests.append(route.request.method)
        state["last_finished_at"] = "2026-10-02T08:00:00+00:00"
        route.fulfill(
            status=200,
            content_type="application/json",
            body=json.dumps({
                "bgg_id": 900001,
                "availability": None,
                "discovery": {
                    **state,
                    "review_items": [],
                    "availability": None,
                },
                "acquisition": {"results": []},
            }),
        )

    try:
        import_csv(page, live_server)
        page.route(
            re.compile(r".*/api/games/900001/rulebook-discovery$"),
            discovery_status,
        )
        page.route(
            re.compile(r".*/api/games/900001/rulebook-acquire/run$"),
            discovery_run,
        )
        page.get_by_role("link", name="Apri Synthetic Alpha").click()

        panel = page.locator(".rules-simple")
        action = panel.get_by_role("button", name="Cerca regolamento")
        expect(action).to_be_visible()
        expect(panel.get_by_role("link", name="Cerca su Google")).to_have_count(0)

        action.click()
        expect(page.locator("#toast")).to_contain_text(
            "Nessuna fonte nota trovata. Premi di nuovo"
        )
        action = panel.get_by_role("button", name="Cerca su Google")
        expect(action).to_be_visible()
        assert discovery_requests == ["POST"]
        assert google_requests == []

        # The second-click Google state is derived from persisted discovery state,
        # not a transient browser flag.
        page.reload()
        panel = page.locator(".rules-simple")
        action = panel.get_by_role("button", name="Cerca su Google")
        expect(action).to_be_visible()
        assert google_requests == []

        page.evaluate(
            """() => {
              window.open = (url, target, features) => {
                window.__bgcGoogleFallback = {url, target, features};
                return null;
              };
            }"""
        )
        action.click()
        opened = page.evaluate("window.__bgcGoogleFallback")
        assert opened["target"] == "_blank"
        assert "noopener" in opened["features"]
        assert "noreferrer" in opened["features"]
        parsed = urlsplit(opened["url"])
        assert (parsed.scheme, parsed.netloc, parsed.path) == (
            "https", "www.google.com", "/search"
        )
        assert parse_qs(parsed.query)["q"] == [
            '"Synthetic Alpha" regolamento italiano pdf'
        ]
        assert discovery_requests == ["POST"]
        assert google_requests == []
    finally:
        context.close()


def test_rulebook_search_allows_google_after_completed_miss_with_provider_failure(
    browser, live_server
):
    context, page = new_page(browser)
    state = {
        "candidates_found": 0,
        "provider_failures": 0,
        "last_finished_at": None,
    }
    requests = []

    def discovery_status(route):
        route.fulfill(
            status=200,
            content_type="application/json",
            body=json.dumps(state),
        )

    def discovery_run(route):
        requests.append(route.request.method)
        state.update({
            "candidates_found": 0,
            "provider_failures": 1,
            "last_finished_at": "2026-10-02T08:00:00+00:00",
        })
        route.fulfill(
            status=200,
            content_type="application/json",
            body=json.dumps({
                "bgg_id": 900001,
                "availability": None,
                "discovery": {
                    **state,
                    "review_items": [],
                    "availability": None,
                },
                "acquisition": {"results": []},
            }),
        )

    try:
        import_csv(page, live_server)
        page.route(
            re.compile(r".*/api/games/900001/rulebook-discovery$"),
            discovery_status,
        )
        page.route(
            re.compile(r".*/api/games/900001/rulebook-acquire/run$"),
            discovery_run,
        )
        page.get_by_role("link", name="Apri Synthetic Alpha").click()
        button = page.get_by_role("button", name="Cerca regolamento")
        expect(button).to_be_visible()
        button.click()
        expect(page.locator("#toast")).to_contain_text(
            "alcune fonti note non hanno risposto"
        )
        expect(page.get_by_role("button", name="Cerca su Google")).to_be_visible()
        assert requests == ["POST"]
    finally:
        context.close()


def test_rulebook_search_candidates_keep_single_known_source_action(
    browser, live_server
):
    context, page = new_page(browser)
    state = {
        "candidates_found": 0,
        "provider_failures": 0,
        "last_finished_at": None,
    }
    requests = []

    def discovery_status(route):
        route.fulfill(
            status=200,
            content_type="application/json",
            body=json.dumps(state),
        )

    def discovery_run(route):
        requests.append(route.request.method)
        state.update({
            "candidates_found": 2,
            "provider_failures": 0,
            "last_finished_at": "2026-10-02T08:00:00+00:00",
        })
        route.fulfill(
            status=200,
            content_type="application/json",
            body=json.dumps({
                "bgg_id": 900001,
                "availability": None,
                "discovery": {
                    **state,
                    "review_items": [
                        {"status": "approved"},
                        {"status": "pending"},
                    ],
                    "availability": None,
                },
                "acquisition": {"results": []},
            }),
        )

    try:
        import_csv(page, live_server)
        page.route(
            re.compile(r".*/api/games/900001/rulebook-discovery$"),
            discovery_status,
        )
        page.route(
            re.compile(r".*/api/games/900001/rulebook-acquire/run$"),
            discovery_run,
        )
        page.get_by_role("link", name="Apri Synthetic Alpha").click()
        page.get_by_role("button", name="Cerca regolamento").click()
        expect(page.locator("#toast")).to_contain_text(
            "Trovata una fonte da verificare"
        )
        expect(
            page.get_by_role("button", name="Aggiorna ricerca automatica")
        ).to_be_visible()
        expect(page.get_by_role("button", name="Cerca su Google")).to_have_count(0)
        expect(page.locator(".game-document-card")).to_have_count(0)
        assert requests == ["POST"]
    finally:
        context.close()


def test_rulebook_search_panel_is_readable_on_mobile(browser, live_server):
    context, page = new_page(browser, mobile=True)
    try:
        import_csv(page, live_server)
        page.get_by_role("link", name="Apri Synthetic Alpha").click()
        button = page.get_by_role("button", name="Cerca regolamento")
        expect(button).to_be_visible()
        button.click(trial=True)
        rect = button.bounding_box()
        assert rect is not None
        assert rect["width"] >= 44 and rect["height"] >= 24
        assert rect["x"] >= 0 and rect["x"] + rect["width"] <= 391
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")
    finally:
        context.close()



def test_suggestions_use_compact_cards_and_bgg_player_guidance(browser, live_server):
    context, page = new_page(browser)
    payload = {
        "items": [
            {
                "bgg_id": 424242,
                "title": "Synthetic Suggestion",
                "year_published": 2025,
                "cover_url": None,
                "players": {"min": 1, "max": 4, "recommended": "1, 2, 3, 4", "best": "4"},
                "play_time": {"playing": 40},
                "bgg": {"average": 8.2, "average_weight": 2.8},
                "overview": {
                    "setting": ["Card Game", "Mythology"],
                    "mechanics": ["Cooperative Game", "Hand Management"],
                    "summary": "Fallback summary.",
                },
                "game_summary_it": "Un gioco cooperativo compatto e leggibile.",
                "why_it_fits": "Offre una sfida cooperativa tesa e coordinata, con una motivazione narrativa sufficientemente articolata.",
                "suggestion_score": 57.8,
            }
        ],
        "profile": {},
        "candidate_count": 1,
        "owned_excluded_count": 0,
        "sort": "for_you",
    }

    def fulfill_suggestions(route):
        route.fulfill(
            status=200,
            content_type="application/json",
            body=json.dumps(payload),
        )

    page.route("**/api/catalog/suggestions?*", fulfill_suggestions)
    try:
        page.goto(f"{live_server}/suggestions")
        card = page.locator(".suggestion-card")
        expect(card).to_have_count(1)
        expect(card.locator(".suggestion-cover")).to_have_count(1)
        expect(card.locator(".suggestion-editorial")).to_have_count(1)
        facts = card.locator(".suggestion-facts-row")
        expect(facts.locator(".player-chart-count.is-best")).to_have_text("4")
        expect(facts.locator(".player-chart-count")).to_have_count(4)
        expect(facts).to_contain_text("Lingua")
        expect(card.locator(".suggestion-side .suggestion-tags")).to_contain_text("Mythology")
        expect(page.locator("#suggestionsCount")).to_have_value("10")
        expect(page.locator("[data-suggestions-sort]")).to_have_count(9)
        expect(page.locator("#suggestionsAlternatives")).to_be_visible()
        cover = card.locator(".suggestion-cover").bounding_box()
        body = card.locator(".suggestion-body").bounding_box()
        assert cover["x"] < body["x"]
    finally:
        context.close()


def test_personal_rating_and_played_status_flow(browser, live_server):
    context, page = new_page(browser)
    try:
        import_csv(page, live_server)
        page.goto(f"{live_server}/games/900001")

        rating = page.get_by_role("button", name="Valuta 3,5 stelle")
        expect(rating).to_be_visible()
        rating.click()
        expect(page.locator(".cover-rating-overlay")).to_contain_text("3,5/5")
        expect(page.locator(".personal-star-control.is-half")).to_have_count(1)

        # The imported BGG fixture already reports numplays=3, so the game is
        # correctly considered played even without a local played_at marker.
        expect(page.get_by_role("button", name="Rimuovi stato giocato")).to_be_visible()

        page.get_by_role("link", name="Partite", exact=True).click()
        expect(page).to_have_url(f"{live_server}/plays")
        page.locator('[data-plays-view="games"]').click()
        expect(page.locator(".plays-games .trophy-card")).to_have_count(1)
        expect(page.locator(".trophy-achievement")).to_contain_text("Giocato")
        expect(page.locator(".trophy-achievement")).not_to_contain_text("Completato")

        page.goto(live_server)
        expect(page.locator(".personal-card-rating")).to_contain_text("Tu")
        expect(page.locator(".personal-card-rating .personal-star.is-active")).to_have_count(3)
        expect(page.locator(".personal-card-rating .personal-star.is-half")).to_have_count(1)
        expect(page.locator("#statsPanel")).to_contain_text("Giocati")
    finally:
        context.close()


def test_lists_wishlist_and_global_search_desktop_mobile(browser, live_server):
    context, page = new_page(browser)
    try:
        import_csv(page, live_server)

        created = page.request.post(
            f"{live_server}/api/wishlist",
            data={
                "source_kind": "bgg",
                "source_key": "900001",
                "bgg_id": 900001,
                "title": "Synthetic Alpha",
                "year_published": 2020,
                "target_url": "https://boardgamegeek.com/boardgame/900001",
            },
        )
        assert created.ok

        page.goto(f"{live_server}/wishlist")
        expect(page.get_by_role("heading", name="Wishlist")).to_be_visible()
        expect(page.locator(".wishlist-card")).to_have_count(1)
        expect(page.locator(".wishlist-card")).to_contain_text("Synthetic Alpha")

        page.keyboard.press("Control+k")
        expect(page.locator("#globalSearchDialog")).to_be_visible()
        page.locator("#globalSearchInput").fill("Synthetic Alpha")
        expect(page.get_by_role("heading", name="Giochi")).to_be_visible()
        expect(
            page.locator("#globalSearchResults").get_by_role("heading", name="Wishlist")
        ).to_be_visible()
        page.get_by_role("button", name="Chiudi ricerca").click()

        page.goto(f"{live_server}/lists")
        expect(page.get_by_role("heading", name="Raccolte", exact=True)).to_be_visible()
        page.locator(".list-builder-summary").click()
        page.locator("#gameListName").fill("Mai giocati")
        page.locator("#listFilter-played").select_option("false")
        page.get_by_role("button", name="Crea", exact=True).click()
        expect(page.locator(".saved-list-card")).to_have_count(1)
        expect(page.locator(".saved-list-card")).to_contain_text("Mai giocati")
        page.locator("[data-open-list]").click()
        # Synthetic Alpha has imported numplays=3 and is therefore already
        # considered played. Only the expansion remains in "Mai giocati".
        expect(page.locator(".saved-list-row")).to_have_count(1)
        expect(page.locator(".saved-list-row")).to_contain_text(
            "Synthetic Beta Expansion"
        )
    finally:
        context.close()

    mobile_context, mobile_page = new_page(browser, mobile=True)
    try:
        mobile_page.goto(f"{live_server}/wishlist")
        expect(mobile_page.get_by_role("heading", name="Wishlist")).to_be_visible()
        expect(mobile_page.locator("#mobileSearchButton")).to_be_visible()
        mobile_page.locator("#mobileSearchButton").click()
        expect(mobile_page.locator("#globalSearchDialog")).to_be_visible()
        assert mobile_page.evaluate(
            "document.documentElement.scrollWidth <= window.innerWidth + 1"
        )
    finally:
        mobile_context.close()


def test_relevant_expansions_are_operational_not_micro_addons(browser, live_server):
    context, page = new_page(browser)
    try:
        import_csv(page, live_server)
        page.route(
            "**/api/games/900001/expansions",
            lambda route: route.fulfill(
                status=200,
                content_type="application/json",
                body=json.dumps(
                    {
                        "bgg_id": 900001,
                        "title": "Synthetic Alpha",
                        "configured": True,
                        "missing_count": 1,
                        "owned_count": 1,
                        "excluded_minor_count": 3,
                        "items": [
                            {
                                "bgg_id": 990001,
                                "title": "Synthetic Alpha: Major Expansion",
                                "year_published": 2026,
                                "cover_url": None,
                                "owned": False,
                                "url": "https://boardgamegeek.com/boardgame/990001",
                            },
                            {
                                "bgg_id": 900002,
                                "title": "Synthetic Beta Expansion",
                                "year_published": 2021,
                                "cover_url": None,
                                "owned": True,
                                "url": "https://boardgamegeek.com/boardgame/900002",
                            },
                        ],
                    }
                ),
            ),
        )

        page.goto(f"{live_server}/games/900001")
        section = page.locator("#relevantExpansionsSection")
        expect(section).to_be_visible()
        expect(section).to_contain_text("Synthetic Alpha: Major Expansion")
        expect(section).to_contain_text("Non posseduta")
        expect(section).to_contain_text("Synthetic Beta Expansion")
        expect(section).to_contain_text("Posseduta")
        expect(section).not_to_contain_text("Promo")
        expect(section).not_to_contain_text("3 esclus")
    finally:
        context.close()


def test_notification_center_badge_and_read_navigation(browser, live_server):
    context, page = new_page(browser)
    payload = {
        "items": [
            {
                "id": "notice-1",
                "category": "expansion",
                "dedupe_key": "expansion:900001:990001",
                "title": "Nuova espansione per Synthetic Alpha",
                "body": "Synthetic Alpha: Major Expansion",
                "target_url": "/games/900001?expansion=990001",
                "related_bgg_id": 900001,
                "read": False,
                "read_at": None,
                "metadata": {"expansion_bgg_id": 990001},
                "created_at": "2026-10-08T10:00:00+00:00",
            }
        ],
        "unread_count": 1,
    }
    read_calls = []

    def notifications_route(route):
        if route.request.method == "PATCH":
            read_calls.append(route.request.url)
            route.fulfill(
                status=200,
                content_type="application/json",
                body=json.dumps({**payload["items"][0], "read": True}),
            )
        else:
            route.fulfill(
                status=200,
                content_type="application/json",
                body=json.dumps(payload),
            )

    try:
        page.route(re.compile(r".*/api/notifications(?:\?.*|/.*)?$"), notifications_route)
        page.goto(live_server)
        expect(page.locator("#notificationBadge")).to_have_text("1")
        page.locator("#notificationButton").click()
        expect(page.locator("#notificationDialog")).to_be_visible()
        expect(page.locator(".notification-item")).to_contain_text(
            "Nuova espansione per Synthetic Alpha"
        )
        page.locator(".notification-item").click()
        expect(page).to_have_url(re.compile(r"/games/900001\?expansion=990001$"))
        assert read_calls
    finally:
        context.close()


def test_cloud_ai_settings_choose_models_and_preserve_index(browser, live_server):
    context, page = new_page(browser)
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.route('**/api/settings/ai/*/verify', lambda route: route.fulfill(
        content_type='application/json', body=json.dumps({
            'verified': True,
            'models': [{'id': 'test-model-v1', 'name': 'Modello verificato'}],
        })))
    try:
        page.goto(live_server)
        before = page.request.get(f'{live_server}/api/settings/rag').json()['embedding_provider_order']
        page.get_by_role('button', name='Impostazioni', exact=True).click()
        page.get_by_role('tab', name='AI e provider', exact=True).click()
        assert page.locator('#ragEmbeddingOrder input[type=text]').count() == 0
        for provider, label in [('deepseek', 'DeepSeek'), ('groq', 'Groq')]:
            page.locator(f'#{provider}Settings summary').click()
            page.locator(f'#{provider}ApiKey').fill(f'{provider}-browser-secret')
            page.locator(f'#{provider}Verify').click()
            expect(page.locator(f'#{provider}VerifyStatus')).to_contain_text('Chiave verificata')
            expect(page.locator(f'#{provider}GenerationModel')).to_have_value('test-model-v1')
            page.locator(f'#{provider}Use').click()
        expect(page.locator('#aiWebProvider')).to_have_value('deepseek')
        page.locator('[data-save-settings=rag]').click()
        expect(page.locator('[data-settings-status=rag]')).to_have_text('Salvato.')
        response = page.request.get(f'{live_server}/api/settings/rag')
        data = response.json()
        assert 'browser-secret' not in response.text()
        assert data['embedding_provider_order'] == before
        assert data['generation_provider_order'][:2] == ['groq', 'deepseek']
        assert data['web_provider'] == 'deepseek'
        for provider in ['groq', 'deepseek']:
            expect(page.locator(f'#{provider}ApiKey')).to_have_value('')
            assert data['providers'][provider]['generation_model'] == 'test-model-v1'
        # Ordering also works by keyboard, and does not duplicate providers.
        up = page.locator('#ragGenerationOrder').get_by_role('button', name='Sposta DeepSeek su', exact=True)
        up.focus()
        page.keyboard.press('Enter')
        assert json.loads(page.locator('#ragGenerationOrder').get_attribute('data-order'))[0] == 'deepseek'
        assert not errors
    finally:
        context.close()


def test_play_log_copies_players_from_last_play(browser, live_server):
    context, page = new_page(browser)
    try:
        import_csv(page, live_server)
        page.goto(f"{live_server}/games/900001")
        page.locator("#gameAddPlay").click()
        dialog = page.locator(".play-dialog")
        expect(dialog).to_be_visible()
        dialog.locator("#playMode").select_option("competitive")
        expect(dialog.locator("#playOutcome")).to_be_hidden()
        rows = dialog.locator(".play-player-row")
        rows.first.locator("input[type=text]").first.fill("Marco")
        dialog.locator("#playAddPlayer").click()
        rows.last.locator("input[type=text]").first.fill("Giulia")
        rows.last.locator(".play-winner").click()
        dialog.locator("#playActivity").fill("Scenario 1")
        expect(dialog.locator("#playAutoCount")).to_have_text("2 giocatori")
        dialog.locator("#savePlay").click()
        expect(dialog).to_be_hidden()
        expect(page.locator("#gamePlaysList .play-row")).to_have_count(1)
        expect(page.locator("#gamePlaysList .play-chip.is-winner")).to_contain_text("Giulia")

        # The next play starts with the same players and can reuse the activity.
        page.locator("#gameAddPlay").click()
        names = dialog.locator(".play-player-row input[type=text]:first-child")
        expect(names).to_have_count(2)
        expect(names.nth(0)).to_have_value("Marco")
        expect(names.nth(1)).to_have_value("Giulia")
        expect(dialog.locator("#playCopyNote")).to_be_visible()
        dialog.locator("#playCopyActivity").click()
        expect(dialog.locator("#playActivity")).to_have_value("Scenario 1")
        dialog.locator("#cancelPlayDialog").click()

        page.goto(f"{live_server}/plays")
        expect(page.locator("#playsStatPlays")).to_have_text("1")
        expect(page.locator(".plays-log .play-row")).to_have_count(1)
        expect(page.locator(".plays-leaderboard")).to_contain_text("Giulia")
    finally:
        context.close()


def test_play_log_search_and_group_result(browser, live_server):
    context, page = new_page(browser, mobile=True)
    try:
        import_csv(page, live_server)

        def defaults(route):
            route.fulfill(json={
                "last_play": None, "same_game": False, "player_names": [], "locations": [],
                "suggested_mode": "cooperative" if "bgg_id=" in route.request.url else None,
            })

        page.route("**/api/plays/defaults*", defaults)
        page.goto(f"{live_server}/plays")
        page.locator("#playsAdd").click()
        dialog = page.locator(".play-dialog")
        query = dialog.locator("#playGame")
        query.fill("alpha")
        expect(dialog.get_by_role("option", name="Synthetic Alpha")).to_be_visible()
        query.press("ArrowDown")
        query.press("Enter")
        expect(dialog.locator("#playMode")).to_have_value("cooperative")
        expect(dialog.locator("#playOutcome")).to_be_visible()
        expect(dialog.locator(".play-winner")).to_be_hidden()
        dialog.locator(".play-player-row input[type=text]").first.fill("Anna")
        dialog.locator("#playOutcome").select_option("lost")
        dialog.locator("#savePlay").click()
        expect(dialog).to_be_hidden()
        expect(page.locator(".play-row")).to_contain_text("Sconfitta di gruppo")
        saved = page.request.get(f"{live_server}/api/plays").json()["items"][0]
        assert saved["play_mode"] == "cooperative"
        assert saved["player_count"] == 1
        assert saved["outcome"] == "lost"
    finally:
        context.close()


def test_play_session_has_independent_winners_and_one_duration(browser, live_server):
    context, page = new_page(browser, mobile=True)
    try:
        import_csv(page, live_server)
        page.goto(f"{live_server}/plays")
        page.locator("#playsAdd").click()
        dialog = page.locator(".play-dialog")
        dialog.locator("#playGame").fill("alpha")
        dialog.get_by_role("option", name="Synthetic Alpha").click()
        dialog.locator("#playMode").select_option("competitive")
        dialog.locator("#playMultiple").check()
        expect(dialog.locator("#playDialogTitle")).to_have_text("Registra sessione")
        dialog.locator("#playDuration").fill("60")
        dialog.locator(".play-player-row input[type=text]").first.fill("Anna")
        dialog.locator("#playAddPlayer").click()
        dialog.locator(".play-player-row").last.locator("input[type=text]").first.fill("Luca")
        dialog.locator('[data-round-winner="0"]').nth(0).check()
        dialog.locator('[data-round-winner="1"]').nth(1).check()
        dialog.locator('[data-round-winner="2"]').nth(0).check()
        dialog.locator('[data-round-winner="2"]').nth(1).check()
        dialog.locator("#savePlay").click()
        expect(dialog).to_be_hidden()
        expect(page.locator(".play-session-head")).to_contain_text("3 partite")
        expect(page.locator(".play-session-head")).to_contain_text("1 h complessivi")
        summary = page.request.get(f"{live_server}/api/plays/summary").json()
        assert summary["plays"] == 3 and summary["minutes"] == 60
        assert {item["name"]: item["wins"] for item in summary["players"]} == {"Anna": 2, "Luca": 2}
    finally:
        context.close()


def test_settings_save_bgg_independently_when_youtube_save_fails(browser, live_server):
    context, page = new_page(browser)
    writes = []
    youtube_unavailable = True
    waiting_bgg = []

    def bgg_route(route):
        if route.request.method == "GET" and not waiting_bgg:
            waiting_bgg.append(route)
        else:
            route.continue_()

    def youtube_route(route):
        if youtube_unavailable and route.request.method == "PUT":
            route.fulfill(status=502, json={"detail": "Errore YouTube simulato"})
        else:
            route.continue_()

    try:
        page.route("**/api/settings/youtube", youtube_route)
        page.route("**/api/settings/bgg", bgg_route)
        page.on("request", lambda req: writes.append(urlsplit(req.url).path)
                if req.method == "PUT" else None)
        page.goto(live_server)
        page.get_by_role("button", name="Impostazioni", exact=True).click()
        bgg = page.locator('[data-save-settings="bgg"]')
        youtube = page.locator('[data-save-settings="youtube"]')
        expect(youtube).to_be_enabled()
        expect(page.locator("#bggUsername")).to_be_disabled()
        assert waiting_bgg
        waiting_bgg[0].continue_()
        expect(bgg).to_be_enabled()
        page.locator("#bggUsername").fill("utente-prova")
        bgg.click()
        expect(page.locator('[data-settings-status="bgg"]')).to_have_text("Salvato.")
        assert writes == ["/api/settings/bgg"]
        assert page.request.get(f"{live_server}/api/settings/bgg").json()["username"] == "utente-prova"

        page.locator("#youtubeApiKey").fill("chiave-sintetica")
        youtube.click()
        expect(page.locator('[data-settings-status="youtube"]')).to_contain_text("Errore YouTube simulato")
        expect(page.locator("#youtubeApiKey")).to_have_value("chiave-sintetica")
        assert not page.request.get(f"{live_server}/api/settings/youtube").json()["stored_api_key_configured"]
        youtube_unavailable = False
        youtube.click()
        expect(page.locator('[data-settings-status="youtube"]')).to_have_text("Salvato.")
        assert page.request.get(f"{live_server}/api/settings/youtube").json()["stored_api_key_configured"]
    finally:
        context.close()


# --- Nuova interfaccia -------------------------------------------------------
def _no_horizontal_overflow(page) -> None:
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")


def _add_play(page, base_url: str, *, bgg_id: int = 900001, **values) -> dict:
    payload = {"played_on": "2026-12-06", **values}
    response = page.request.post(f"{base_url}/api/games/{bgg_id}/plays", data=payload)
    assert response.ok, response.text()
    return response.json()


def test_new_ui_is_default_and_previous_one_stays_available(browser, live_server):
    context, page = new_page(browser, ui=None)
    try:
        import_csv(page, live_server)
        html = page.locator("html")
        expect(html).to_have_attribute("data-ui", "nuova")
        expect(page.locator(".nu-shelf .nu-cell")).to_have_count(2)

        page.get_by_role("button", name="Torna alla UI precedente").click()
        expect(html).to_have_attribute("data-ui", "classica")
        expect(page.locator(".game-card-wrap")).to_have_count(2)
        expect(page.locator(".nu-cell")).to_have_count(0)
        page.reload()
        expect(html).to_have_attribute("data-ui", "classica")
        expect(page.locator(".game-card-wrap")).to_have_count(2)

        page.locator("#settingsButton").click()
        previous = page.get_by_role("checkbox", name="Usa la UI precedente su questo dispositivo")
        expect(previous).to_be_checked()
        previous.uncheck()
        expect(html).to_have_attribute("data-ui", "nuova")
        expect(page.locator(".nu-shelf .nu-cell")).to_have_count(2)
    finally:
        context.close()


def test_new_ui_library_filters_size_and_quick_play(browser, live_server):
    context, page = new_page(browser, ui="nuova")
    try:
        import_csv(page, live_server)
        _add_play(page, live_server)
        page.goto(live_server)
        alpha = page.locator('.nu-cell[data-game-id="900001"]')
        expect(alpha.locator(".card-bgg-rating")).to_contain_text("7,8")
        tabs = page.get_by_role("group", name="Partite registrate")
        tabs.get_by_role("button", name="Mai giocati").click()
        expect(alpha).to_have_count(0)
        expect(page.locator('[data-advanced-key="played"]')).to_have_value("false")
        tabs.get_by_role("button", name="Giocati", exact=True).click()
        expect(page.locator(".nu-cell")).to_have_count(1)
        tabs.get_by_role("button", name="Tutti").click()
        expect(page.locator(".nu-cell")).to_have_count(2)

        page.locator("#coverSize").fill("260")
        page.locator("#coverSize").dispatch_event("change")
        page.reload()
        expect(page.locator("#coverSize")).to_have_value("260")

        alpha.hover()
        alpha.get_by_role("button", name="Registra una partita a Synthetic Alpha").click()
        expect(page.locator(".play-dialog")).to_contain_text("Synthetic Alpha")
    finally:
        context.close()


def test_new_ui_game_tabs_keep_state_and_follow_keyboard(browser, live_server):
    context, page = new_page(browser, ui="nuova")
    try:
        import_csv(page, live_server)
        _add_play(page, live_server, play_mode="cooperative", outcome="won", players=[{"name": "Anna"}])
        page.goto(f"{live_server}/games/900001")
        tabs = page.get_by_role("tablist", name="Sezioni della scheda")
        overview = tabs.get_by_role("tab", name="Panoramica")
        expect(overview).to_have_attribute("aria-selected", "true")
        expect(page.locator("#gameRecentPlays")).to_contain_text("Vittoria")
        overview.press("ArrowRight")
        rules = tabs.get_by_role("tab", name="Regole")
        expect(rules).to_be_focused()
        expect(page.locator("#gameRules")).to_be_visible()
        expect(page.locator("#gameDescriptionText")).to_be_hidden()

        # Il voto ridisegna la pagina: la scheda aperta non cambia.
        page.get_by_role("button", name="Valuta 4 stelle", exact=True).click()
        expect(page.locator(".toast")).to_contain_text("Valutazione personale")
        expect(tabs.get_by_role("tab", name="Regole")).to_have_attribute("aria-selected", "true")
        tabs.get_by_role("tab", name="Partite").click()
        expect(page.locator("#gamePlaysPanel .play-line")).to_have_count(1)
    finally:
        context.close()


def test_new_ui_diary_uses_one_background_and_edits_plays(browser, live_server):
    context, page = new_page(browser, ui="nuova")
    try:
        import_csv(page, live_server)
        _add_play(page, live_server, players=[{"name": "Anna", "score": "42", "winner": True}, {"name": "Bruno", "score": "30"}],
                  play_mode="competitive", location="Casa")
        _add_play(page, live_server, bgg_id=900002, played_on="2026-11-02", play_mode="cooperative", outcome="lost")
        page.goto(f"{live_server}/plays")
        nights = page.locator(".nu-night")
        expect(nights).to_have_count(2)
        expect(nights.first).to_have_class(re.compile("is-featured"))
        expect(nights.first).to_contain_text("42")
        backgrounds = nights.evaluate_all("items => items.map(item => getComputedStyle(item).backgroundColor)")
        assert len(set(backgrounds)) == 1
        nights.nth(1).get_by_role("button", name=re.compile("^Modifica la partita")).click()
        expect(page.locator(".play-dialog")).to_be_visible()
    finally:
        context.close()


def test_new_ui_mobile_pages_do_not_overflow(browser, live_server):
    context, page = new_page(browser, mobile=True, ui="nuova")
    try:
        import_csv(page, live_server)
        _add_play(page, live_server, players=[{"name": "Anna", "winner": True}], play_mode="competitive")
        for path, ready in (("/", ".nu-cell"), ("/games/900001", "#gameRecentPlays .nu-recent-line"), ("/plays", ".nu-night")):
            page.goto(f"{live_server}{path}")
            expect(page.locator(ready).first).to_be_visible()
            _no_horizontal_overflow(page)
        page.get_by_role("button", name="Apri navigazione").click()
        expect(page.get_by_role("button", name="Torna alla UI precedente")).to_be_visible()
    finally:
        context.close()


def test_new_ui_box_lifts_even_with_reduced_motion(browser, live_server):
    context = browser.new_context(viewport={"width": 1440, "height": 1000}, reduced_motion="reduce")
    page = context.new_page()
    try:
        import_csv(page, live_server)
        cell = page.locator('.nu-cell[data-game-id="900001"]')
        box = cell.locator(".nu-box")
        before = box.bounding_box()["y"]
        cell.hover()
        expect(box).not_to_have_css("transform", "none")
        assert box.bounding_box()["y"] < before
    finally:
        context.close()


def test_new_ui_sections_share_header_and_do_not_overflow(browser, live_server):
    for mobile in (False, True):
        context, page = new_page(browser, mobile=mobile, ui="nuova")
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        try:
            import_csv(page, live_server)
            for path in ("/bgg", "/lists", "/rankings", "/explore", "/wishlist", "/assistant", "/reviews", "/updates"):
                page.goto(f"{live_server}{path}")
                expect(page.locator("#app h1")).to_have_count(1)
                _no_horizontal_overflow(page)
            page.goto(f"{live_server}/explore")
            expect(page.locator("#exploreResultGrid .nu-cell").first).to_be_visible()
            assert not errors
        finally:
            context.close()
