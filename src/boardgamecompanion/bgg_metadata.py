from __future__ import annotations

import html
import json
import time
import xml.etree.ElementTree as ET
from collections.abc import Callable
from contextlib import nullcontext
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any
from urllib.parse import urlencode, urlsplit

import httpx

from boardgamecompanion.database import Database

BGG_API_ORIGIN = "https://boardgamegeek.com"
MAX_XML_BYTES = 2 * 1024 * 1024
MAX_METADATA_BYTES = 256 * 1024
MAX_THING_IDS = 20
ITALIAN_TITLE_KEYS = (
    "italian_title", "italian_publishers", "italian_title_next_check_at", "italian_title_rule", "italian_rulebook_search_at",
)
BGG_IMAGE_HOSTS = frozenset(
    {"cf.geekdo-images.com", "cf.geekdo-static.com", "boardgamegeek.com"}
)


class BggMetadataError(RuntimeError):
    pass


@dataclass(frozen=True, slots=True)
class BggApiConfig:
    application_token: str
    timeout_seconds: float = 20.0
    min_interval_seconds: float = 5.0
    max_attempts: int = 2

    def __post_init__(self) -> None:
        if not self.application_token.strip():
            raise ValueError("BGG application token is required")
        if self.timeout_seconds <= 0 or self.min_interval_seconds < 0:
            raise ValueError("Invalid BGG API timing configuration")
        if not 1 <= self.max_attempts <= 3:
            raise ValueError("BGG API max attempts must be between 1 and 3")


class BggApiClient:
    """Small server-side XML API2 client for exact canonical IDs only."""

    def __init__(
        self,
        config: BggApiConfig,
        *,
        client: httpx.Client | None = None,
        sleep: Callable[[float], None] = time.sleep,
        monotonic: Callable[[], float] = time.monotonic,
        rate_limiter: Callable[[str, float], None] | None = None,
    ) -> None:
        self.config = config
        self.client = client
        self._sleep = sleep
        self._monotonic = monotonic
        self._last_request_at: float | None = None
        self._persistent_rate_limiter = rate_limiter

    def _wait(self) -> None:
        if self._persistent_rate_limiter is not None:
            self._persistent_rate_limiter(
                "bgg:xmlapi2",
                self.config.min_interval_seconds,
            )
            return
        now = self._monotonic()
        if self._last_request_at is not None:
            remaining = self.config.min_interval_seconds - (now - self._last_request_at)
            if remaining > 0:
                self._sleep(remaining)
        self._last_request_at = self._monotonic()

    def _request_xml(self, url: str) -> bytes:
        response: httpx.Response | None = None
        content = b""
        for attempt in range(self.config.max_attempts):
            self._wait()
            try:
                client_context = (
                    nullcontext(self.client)
                    if self.client is not None
                    else httpx.Client(trust_env=False)
                )
                with client_context as client:
                    assert client is not None
                    with client.stream(
                        "GET",
                        url,
                        headers={
                            "Authorization": f"Bearer {self.config.application_token}",
                            "Accept": "application/xml, text/xml",
                            "Accept-Encoding": "identity",
                            "User-Agent": "BoardGameCompanion/0.1 BGG-metadata",
                        },
                        timeout=self.config.timeout_seconds,
                        follow_redirects=False,
                    ) as streamed:
                        response = streamed
                        content_encoding = streamed.headers.get(
                            "content-encoding", ""
                        ).strip().casefold()
                        if content_encoding not in {"", "identity"}:
                            raise BggMetadataError(
                                "BGG API content encoding is not allowed"
                            )
                        declared = streamed.headers.get("content-length", "").strip()
                        if declared.isdigit() and int(declared) > MAX_XML_BYTES:
                            raise BggMetadataError("BGG API response exceeds the byte limit")
                        chunks: list[bytes] = []
                        size = 0
                        for chunk in streamed.iter_bytes():
                            size += len(chunk)
                            if size > MAX_XML_BYTES:
                                raise BggMetadataError("BGG API response exceeds the byte limit")
                            chunks.append(chunk)
                        content = b"".join(chunks)
            except httpx.RequestError as exc:
                if attempt + 1 < self.config.max_attempts:
                    self._sleep(min(2**attempt, 5))
                    continue
                raise BggMetadataError("BGG API request failed") from exc
            if (
                response.status_code in {202, 429, 500, 502, 503, 504}
                and attempt + 1 < self.config.max_attempts
            ):
                retry_after = response.headers.get("retry-after", "").strip()
                delay = (
                    min(float(retry_after), 5.0)
                    if retry_after.isdigit()
                    else min(2**attempt, 5)
                )
                self._sleep(delay)
                continue
            break

        assert response is not None
        if 300 <= response.status_code < 400:
            raise BggMetadataError("BGG API redirect refused")
        if response.status_code in {401, 403}:
            raise BggMetadataError("BGG application token was rejected")
        if response.status_code != 200:
            raise BggMetadataError(f"BGG API returned HTTP {response.status_code}")
        return content

    def _request_things(self, identifiers: tuple[int, ...]) -> bytes:
        url = f"{BGG_API_ORIGIN}/xmlapi2/thing?id={','.join(str(value) for value in identifiers)}&stats=1"
        return self._request_xml(url)

    def versions(self, bgg_id: int) -> list[dict[str, Any]]:
        """Published editions of one item with their languages (approved XML API2)."""
        identifier = int(bgg_id)
        if identifier <= 0:
            raise ValueError("BGG ID must be positive")
        content = self._request_xml(
            f"{BGG_API_ORIGIN}/xmlapi2/thing?id={identifier}&versions=1"
        )
        return _parse_versions(content, expected_bgg_id=identifier)

    def comments_page(self, bgg_id: int, page: int = 1) -> bytes:
        """One page (100 items) of user comments, from the approved XML API2."""
        return self._request_xml(
            f"{BGG_API_ORIGIN}/xmlapi2/thing?id={int(bgg_id)}"
            f"&comments=1&page={max(1, int(page))}&pagesize=100"
        )

    def search(self, query: str, *, limit: int = 50) -> list[dict[str, Any]]:
        """Titles matching ``query`` on BGG (approved XML API2 ``search``).

        Base games and expansions; an ID BGG lists under both types is
        returned once and marked as an expansion.
        """
        text = " ".join(str(query or "").split())[:200]
        if not text:
            return []
        content = self._request_xml(
            f"{BGG_API_ORIGIN}/xmlapi2/search?"
            + urlencode({"query": text, "type": "boardgame,boardgameexpansion"})
        )
        try:
            root = ET.fromstring(content)
        except (ET.ParseError, ValueError) as exc:
            raise BggMetadataError("BGG search returned invalid XML") from exc
        items: dict[int, dict[str, Any]] = {}
        for node in root.findall("item"):
            raw_id = (node.attrib.get("id") or "").strip()
            if not raw_id.isdigit() or int(raw_id) <= 0:
                continue
            name_node = node.find("name")
            name = _attribute(name_node)
            if not name:
                continue
            year = _attribute(node.find("yearpublished"))
            expansion = node.attrib.get("type") == "boardgameexpansion"
            identifier = int(raw_id)
            if identifier in items:
                items[identifier]["is_expansion"] = items[identifier]["is_expansion"] or expansion
                continue
            items[identifier] = {
                "bgg_id": identifier,
                "name": name.strip(),
                "primary": (name_node.attrib.get("type") if name_node is not None else None) == "primary",
                "year_published": int(year) if year and year.lstrip("-").isdigit() else None,
                "is_expansion": expansion,
            }
            if len(items) >= max(1, int(limit)):
                break
        return list(items.values())

    def hot(self, *, limit: int = 50) -> list[dict[str, Any]]:
        cap = max(1, min(int(limit), 100))
        content = self._request_xml(f"{BGG_API_ORIGIN}/xmlapi2/hot?type=boardgame")
        try:
            root = ET.fromstring(content)
        except (ET.ParseError, ValueError) as exc:
            raise BggMetadataError("BGG hot list returned invalid XML") from exc

        items: list[dict[str, Any]] = []
        for node in root.findall("item"):
            raw_id = (node.attrib.get("id") or "").strip()
            if not raw_id.isdigit():
                continue
            name = _attribute(node.find("name"))
            year = _attribute(node.find("yearpublished"))
            rank = (node.attrib.get("rank") or "").strip()
            items.append(
                {
                    "bgg_id": int(raw_id),
                    "title": name,
                    "year_published": int(year) if year and year.isdigit() else None,
                    "hot_rank": int(rank) if rank.isdigit() else None,
                }
            )
            if len(items) >= cap:
                break
        return items

    def thing(self, bgg_id: int) -> dict[str, Any]:
        identifier = int(bgg_id)
        if identifier <= 0:
            raise ValueError("BGG ID must be positive")
        items = self.things([identifier])
        if identifier not in items:
            raise BggMetadataError("BGG API did not return exactly one item")
        return items[identifier]

    def thing_with_xml(self, bgg_id: int) -> tuple[dict[str, Any], str]:
        """Like ``thing`` but also returns the item's complete XML."""
        identifier = int(bgg_id)
        items = self.things_with_xml([identifier])
        if identifier not in items:
            raise BggMetadataError("BGG API did not return exactly one item")
        return items[identifier]

    def things_with_xml(
        self,
        bgg_ids: list[int] | tuple[int, ...],
        *,
        skipped: set[int] | None = None,
    ) -> dict[int, tuple[dict[str, Any], str]]:
        """One request for up to MAX_THING_IDS IDs; missing IDs are simply absent.

        Items BGG returns in an unusable shape (e.g. a just-created entry without
        a primary title) are left out and, when ``skipped`` is given, added to it:
        one bad item must not discard the rest of the batch.
        """
        identifiers = tuple(dict.fromkeys(int(value) for value in bgg_ids))
        if not identifiers or len(identifiers) > MAX_THING_IDS:
            raise ValueError(f"BGG thing batch must contain between 1 and {MAX_THING_IDS} IDs")
        if any(value <= 0 for value in identifiers):
            raise ValueError("BGG IDs must be positive")
        content = self._request_things(identifiers)
        invalid: set[int] = set()
        parsed = _parse_things(content, expected_bgg_ids=set(identifiers), invalid=invalid)
        if skipped is not None:
            skipped.update(invalid)
        root = ET.fromstring(content)
        return {
            int(node.attrib["id"]): (parsed[int(node.attrib["id"])], ET.tostring(node, encoding="unicode"))
            for node in root.findall("item")
            if str(node.attrib.get("id", "")).isdigit() and int(node.attrib["id"]) in parsed
        }

    def things(self, bgg_ids: list[int] | tuple[int, ...]) -> dict[int, dict[str, Any]]:
        identifiers = tuple(dict.fromkeys(int(value) for value in bgg_ids))
        if not identifiers or len(identifiers) > MAX_THING_IDS:
            raise ValueError(f"BGG thing batch must contain between 1 and {MAX_THING_IDS} IDs")
        if any(value <= 0 for value in identifiers):
            raise ValueError("BGG IDs must be positive")
        content = self._request_things(identifiers)
        return _parse_things(content, expected_bgg_ids=set(identifiers))


def _attribute(node: ET.Element | None, name: str = "value") -> str | None:
    if node is None:
        return None
    value = node.attrib.get(name)
    return value.strip() if value and value.strip() else None


def _number_attribute(node: ET.Element | None, name: str = "value") -> float | None:
    value = _attribute(node, name)
    if value is None or value.upper() == "N/A":
        return None
    try:
        return float(value)
    except ValueError:
        return None


def _suggested_players(
    item: ET.Element,
) -> tuple[str | None, str | None, list[dict[str, Any]]]:
    poll = next(
        (
            node
            for node in item.findall("poll")
            if node.attrib.get("name") == "suggested_numplayers"
        ),
        None,
    )
    if poll is None:
        return None, None, []
    best: list[str] = []
    recommended: list[str] = []
    # Raw community votes per player count, shown as the player chart.
    votes_by_count: list[dict[str, Any]] = []
    for result_group in poll.findall("results"):
        label = (result_group.attrib.get("numplayers") or "").strip()
        if not label:
            continue
        votes = {
            (node.attrib.get("value") or "").strip().casefold(): int(
                node.attrib.get("numvotes") or "0"
            )
            for node in result_group.findall("result")
            if (node.attrib.get("numvotes") or "0").isdigit()
        }
        best_votes = votes.get("best", 0)
        recommended_votes = votes.get("recommended", 0)
        not_recommended_votes = votes.get("not recommended", 0)
        if len(votes_by_count) < 30:
            votes_by_count.append(
                {
                    "players": label[:8],
                    "best": best_votes,
                    "recommended": recommended_votes,
                    "not_recommended": not_recommended_votes,
                }
            )
        if best_votes > 0 and best_votes >= recommended_votes and best_votes >= not_recommended_votes:
            best.append(label)
        if best_votes + recommended_votes > not_recommended_votes:
            recommended.append(label)
    return (
        ", ".join(best) or None,
        ", ".join(recommended) or None,
        votes_by_count,
    )


def _language_dependence(item: ET.Element) -> str | None:
    """Most voted answer of the BGG language dependence poll, as BGG words it."""
    poll = next(
        (
            node
            for node in item.findall("poll")
            if node.attrib.get("name") == "language_dependence"
        ),
        None,
    )
    if poll is None:
        return None
    best: tuple[int, str] | None = None
    for node in poll.findall("results/result"):
        votes = node.attrib.get("numvotes") or "0"
        value = (node.attrib.get("value") or "").strip()
        if votes.isdigit() and int(votes) > 0 and value and (best is None or int(votes) > best[0]):
            best = (int(votes), value)
    return best[1] if best else None


def _official_min_age(item: ET.Element) -> str | None:
    """Return the publisher-declared BGG minimum age, never the community poll."""
    return _attribute(item.find("minage"))

def _bgg_image_url(raw: str | None) -> str | None:
    value = (raw or "").strip()
    if not value:
        return None
    parts = urlsplit(value)
    if (
        parts.scheme != "https"
        or (parts.hostname or "").lower() not in BGG_IMAGE_HOSTS
        or parts.username is not None
        or parts.password is not None
    ):
        return None
    return value


def _parse_item(item: ET.Element) -> dict[str, Any]:
    try:
        observed_id = int(item.attrib["id"])
    except (KeyError, TypeError, ValueError) as exc:
        raise BggMetadataError("BGG API item has no valid ID") from exc

    names = item.findall("name")
    primary = next((node for node in names if node.attrib.get("type") == "primary"), None)
    title = _attribute(primary)
    if not title:
        raise BggMetadataError("BGG API item has no primary title")
    alternate_titles = tuple(
        dict.fromkeys(
            value
            for node in names
            if node is not primary
            for value in (_attribute(node),)
            if value and value != title
        )
    )
    alternate = alternate_titles[0] if alternate_titles else None

    links = item.findall("link")
    grouped: dict[str, list[str]] = {}
    parent_bgg_id: int | None = None
    linked_expansions: list[dict[str, Any]] = []
    for node in links:
        kind = node.attrib.get("type", "")
        value = _attribute(node)
        if kind and value and len(value) <= 500:
            grouped.setdefault(kind, []).append(value)
        if kind == "boardgameexpansion":
            raw_linked_id = (node.attrib.get("id") or "").strip()
            inbound = node.attrib.get("inbound") == "true"
            if inbound and parent_bgg_id is None and raw_linked_id.isdigit():
                parent_bgg_id = int(raw_linked_id)
            elif not inbound and raw_linked_id.isdigit() and value:
                linked_expansions.append(
                    {"bgg_id": int(raw_linked_id), "title": value}
                )

    raw_description = item.findtext("description") or ""
    description = html.unescape(raw_description).strip()[:20_000] or None
    image = _bgg_image_url(item.findtext("image"))
    thumbnail = _bgg_image_url(item.findtext("thumbnail"))

    year_text = _attribute(item.find("yearpublished"))
    best_players, recommended_players, player_poll = _suggested_players(item)
    ratings = item.find("statistics/ratings")
    rank = None
    if ratings is not None:
        for node in ratings.findall("ranks/rank"):
            if node.attrib.get("name") == "boardgame":
                rank_value = _number_attribute(node)
                rank = int(rank_value) if rank_value is not None else None
                break
    return {
        "bgg_id": observed_id,
        "title": title,
        "original_title": alternate,
        "alternate_titles": list(alternate_titles),
        "year_published": int(year_text) if year_text and year_text.isdigit() else None,
        "item_type": item.attrib.get("type"),
        "min_players": int(value) if (value := _number_attribute(item.find("minplayers"))) is not None else None,
        "max_players": int(value) if (value := _number_attribute(item.find("maxplayers"))) is not None else None,
        "playing_time": int(value) if (value := _number_attribute(item.find("playingtime"))) is not None else None,
        "min_play_time": int(value) if (value := _number_attribute(item.find("minplaytime"))) is not None else None,
        "max_play_time": int(value) if (value := _number_attribute(item.find("maxplaytime"))) is not None else None,
        "bgg_average": _number_attribute(ratings.find("average")) if ratings is not None else None,
        "bgg_bayes_average": _number_attribute(ratings.find("bayesaverage")) if ratings is not None else None,
        "bgg_average_weight": _number_attribute(ratings.find("averageweight")) if ratings is not None else None,
        "bgg_rank": rank,
        "bgg_num_owned": int(value) if ratings is not None and (value := _number_attribute(ratings.find("owned"))) is not None else None,
        "bgg_best_players": best_players,
        "bgg_recommended_players": recommended_players,
        "player_poll": player_poll,
        "bgg_recommended_age": _official_min_age(item),
        "bgg_language_dependence": _language_dependence(item),
        "parent_bgg_id": parent_bgg_id,
        "expansions": linked_expansions,
        "cover_url": image,
        "thumbnail_url": thumbnail,
        "bgg_users_rated": int(value) if ratings is not None and (value := _number_attribute(ratings.find("usersrated"))) is not None else None,
        "bgg_wishing": int(value) if ratings is not None and (value := _number_attribute(ratings.find("wishing"))) is not None else None,
        "description": description,
        "publishers": grouped.get("boardgamepublisher", []),
        "categories": grouped.get("boardgamecategory", []),
        "mechanics": grouped.get("boardgamemechanic", []),
        "designers": grouped.get("boardgamedesigner", []),
    }


def _parse_versions(content: bytes, *, expected_bgg_id: int) -> list[dict[str, Any]]:
    try:
        root = ET.fromstring(content)
    except ET.ParseError as exc:
        raise BggMetadataError("BGG API returned invalid XML") from exc
    item = next(
        (
            node
            for node in root.findall("item")
            if node.attrib.get("id") == str(expected_bgg_id)
        ),
        None,
    )
    if item is None:
        raise BggMetadataError("BGG API did not return the requested item")
    versions: list[dict[str, Any]] = []
    for node in item.findall("versions/item"):
        primary = next(
            (name for name in node.findall("name") if name.attrib.get("type") == "primary"),
            None,
        )
        name = _attribute(primary)
        if not name:
            continue
        versions.append(
            {
                "name": name,
                "languages": [
                    value
                    for link in node.findall("link")
                    if link.attrib.get("type") == "language"
                    for value in (_attribute(link),)
                    if value
                ],
                "publishers": [
                    value
                    for link in node.findall("link")
                    if link.attrib.get("type") == "boardgamepublisher"
                    for value in (_attribute(link),)
                    if value
                ],
            }
        )
    return versions


def _parse_things(
    content: bytes,
    *,
    expected_bgg_ids: set[int],
    invalid: set[int] | None = None,
) -> dict[int, dict[str, Any]]:
    """Parse a /thing answer. With ``invalid``, unusable items are collected there
    instead of failing the whole answer."""
    try:
        root = ET.fromstring(content)
    except (ET.ParseError, ValueError) as exc:
        raise BggMetadataError("BGG API returned invalid XML") from exc

    result: dict[int, dict[str, Any]] = {}
    for item in root.findall("item"):
        try:
            metadata = _parse_item(item)
        except BggMetadataError:
            raw_id = str(item.attrib.get("id", ""))
            if invalid is None or not raw_id.isdigit() or int(raw_id) not in expected_bgg_ids:
                raise
            invalid.add(int(raw_id))
            continue
        identifier = int(metadata["bgg_id"])
        if identifier not in expected_bgg_ids:
            raise BggMetadataError("BGG API returned a conflicting canonical ID")
        if identifier in result:
            raise BggMetadataError("BGG API returned a duplicate canonical ID")
        result[identifier] = metadata
    return result


def _parse_thing(content: bytes, *, expected_bgg_id: int) -> dict[str, Any]:
    items = _parse_things(content, expected_bgg_ids={expected_bgg_id})
    if set(items) != {expected_bgg_id}:
        raise BggMetadataError("BGG API did not return exactly one item")
    return items[expected_bgg_id]


class BggMetadataStore:
    def __init__(
        self,
        database: Database,
        client: BggApiClient | None,
        *,
        refresh_seconds: int = 30 * 24 * 60 * 60,
        retry_seconds: int = 24 * 60 * 60,
    ) -> None:
        self.database = database
        self.client = client
        self.refresh_seconds = int(refresh_seconds)
        self.retry_seconds = int(retry_seconds)

    def get(self, bgg_id: int) -> dict[str, Any] | None:
        with self.database.connect() as connection:
            row = connection.execute(
                """SELECT e.* FROM board_game_enrichments e
                   JOIN board_games g ON g.id=e.board_game_id
                   WHERE g.bgg_id=?""",
                (int(bgg_id),),
            ).fetchone()
        if row is None:
            return None
        value = dict(row)
        for key in ("publishers_json", "categories_json", "designers_json", "metadata_json"):
            value[key.removesuffix("_json")] = json.loads(value.pop(key))
        return value

    def _record_failure(self, bgg_id: int, exc: Exception, current: datetime) -> None:
        current_iso = current.isoformat()
        with self.database.transaction(immediate=True) as connection:
            game = connection.execute(
                "SELECT id FROM board_games WHERE bgg_id=?",
                (int(bgg_id),),
            ).fetchone()
            if game is None:
                raise BggMetadataError(f"Board game BGG #{bgg_id} not found") from exc
            connection.execute(
                """INSERT INTO board_game_enrichments
                   (board_game_id,source,external_id,next_refresh_at,consecutive_failures,last_error,created_at,updated_at)
                   VALUES (?,'bgg_xml_api2',?,?,1,?,?,?)
                   ON CONFLICT(board_game_id) DO UPDATE SET
                     next_refresh_at=excluded.next_refresh_at,
                     consecutive_failures=board_game_enrichments.consecutive_failures+1,
                     last_error=excluded.last_error,updated_at=excluded.updated_at""",
                (
                    game["id"],
                    str(bgg_id),
                    (current + timedelta(seconds=self.retry_seconds)).isoformat(),
                    str(exc)[:1000],
                    current_iso,
                    current_iso,
                ),
            )

    def _persist_metadata(
        self,
        bgg_id: int,
        metadata: dict[str, Any],
        current: datetime,
    ) -> None:
        current_iso = current.isoformat()
        raw = json.dumps(
            metadata,
            ensure_ascii=True,
            sort_keys=True,
            separators=(",", ":"),
        )
        if len(raw.encode()) > MAX_METADATA_BYTES:
            raise BggMetadataError("Normalized BGG metadata exceeds the byte limit")

        with self.database.transaction(immediate=True) as connection:
            game = connection.execute(
                "SELECT id FROM board_games WHERE bgg_id=?",
                (int(bgg_id),),
            ).fetchone()
            if game is None:
                raise BggMetadataError(f"Board game BGG #{bgg_id} not found")
            previous = connection.execute(
                "SELECT metadata_json FROM board_game_enrichments WHERE board_game_id=?",
                (game["id"],),
            ).fetchone()
            if previous is not None:
                # Collected by the edition scan, not part of the item payload.
                kept = json.loads(previous["metadata_json"] or "{}")
                carried = {key: kept[key] for key in ITALIAN_TITLE_KEYS if key in kept}
                if carried:
                    raw = json.dumps(
                        {**metadata, **carried},
                        ensure_ascii=True,
                        sort_keys=True,
                        separators=(",", ":"),
                    )
            board_updates = {
                "title": metadata.get("title"),
                "original_title": metadata.get("original_title"),
                "year_published": metadata.get("year_published"),
                "min_players": metadata.get("min_players"),
                "max_players": metadata.get("max_players"),
                "playing_time": metadata.get("playing_time"),
                "min_play_time": metadata.get("min_play_time"),
                "max_play_time": metadata.get("max_play_time"),
                "bgg_average": metadata.get("bgg_average"),
                "bgg_bayes_average": metadata.get("bgg_bayes_average"),
                "bgg_average_weight": metadata.get("bgg_average_weight"),
                "bgg_rank": metadata.get("bgg_rank"),
                "bgg_num_owned": metadata.get("bgg_num_owned"),
                "bgg_best_players": metadata.get("bgg_best_players"),
                "bgg_recommended_players": metadata.get("bgg_recommended_players"),
                "bgg_recommended_age": metadata.get("bgg_recommended_age"),
            }
            assignments: list[str] = []
            params: list[Any] = []
            for key, value in board_updates.items():
                if value is not None:
                    assignments.append(f"{key}=?")
                    params.append(value)
            if assignments:
                assignments.append("updated_at=?")
                params.extend([current_iso, game["id"]])
                connection.execute(
                    f"UPDATE board_games SET {', '.join(assignments)} WHERE id=?",
                    params,
                )
            connection.execute(
                """INSERT INTO board_game_enrichments
                   (board_game_id,source,external_id,title,original_title,year_published,cover_url,description,
                    publishers_json,categories_json,designers_json,metadata_json,fetched_at,next_refresh_at,
                    consecutive_failures,last_error,created_at,updated_at)
                   VALUES (?,'bgg_xml_api2',?,?,?,?,?,?,?,?,?,?,?, ?,0,NULL,?,?)
                   ON CONFLICT(board_game_id) DO UPDATE SET
                    source=excluded.source,external_id=excluded.external_id,title=excluded.title,
                    original_title=excluded.original_title,year_published=excluded.year_published,
                    cover_url=excluded.cover_url,description=excluded.description,
                    publishers_json=excluded.publishers_json,categories_json=excluded.categories_json,
                    designers_json=excluded.designers_json,metadata_json=excluded.metadata_json,
                    fetched_at=excluded.fetched_at,next_refresh_at=excluded.next_refresh_at,
                    consecutive_failures=0,last_error=NULL,updated_at=excluded.updated_at""",
                (
                    game["id"],
                    str(bgg_id),
                    metadata["title"],
                    metadata["original_title"],
                    metadata["year_published"],
                    metadata["cover_url"],
                    metadata["description"],
                    json.dumps(metadata["publishers"]),
                    json.dumps(metadata["categories"]),
                    json.dumps(metadata["designers"]),
                    raw,
                    current_iso,
                    (current + timedelta(seconds=self.refresh_seconds)).isoformat(),
                    current_iso,
                    current_iso,
                ),
            )

    def refresh(
        self,
        bgg_id: int,
        *,
        force: bool = False,
        now: datetime | None = None,
    ) -> dict[str, Any]:
        if self.client is None:
            raise BggMetadataError("BGG API is not configured")
        current = (now or datetime.now(UTC)).astimezone(UTC)
        current_iso = current.isoformat()
        existing = self.get(bgg_id)
        if existing and not force and existing["next_refresh_at"] > current_iso:
            return existing
        try:
            metadata = self.client.thing(int(bgg_id))
            self._persist_metadata(int(bgg_id), metadata, current)
        except Exception as exc:
            self._record_failure(int(bgg_id), exc, current)
            raise

        result = self.get(bgg_id)
        assert result is not None
        return result

    def refresh_many(
        self,
        bgg_ids: list[int] | tuple[int, ...],
        *,
        force: bool = False,
        now: datetime | None = None,
    ) -> dict[int, dict[str, Any]]:
        if self.client is None:
            raise BggMetadataError("BGG API is not configured")
        identifiers = tuple(dict.fromkeys(int(value) for value in bgg_ids))
        if not identifiers or len(identifiers) > MAX_THING_IDS:
            raise ValueError(f"BGG metadata batch must contain between 1 and {MAX_THING_IDS} IDs")

        current = (now or datetime.now(UTC)).astimezone(UTC)
        current_iso = current.isoformat()
        pending: list[int] = []
        result: dict[int, dict[str, Any]] = {}
        for identifier in identifiers:
            existing = self.get(identifier)
            if existing and not force and existing["next_refresh_at"] > current_iso:
                result[identifier] = existing
            else:
                pending.append(identifier)

        if pending:
            try:
                metadata_by_id = self.client.things(pending)
            except Exception as exc:
                for identifier in pending:
                    self._record_failure(identifier, exc, current)
                raise

            for identifier in pending:
                metadata = metadata_by_id.get(identifier)
                if metadata is None:
                    exc = BggMetadataError(
                        f"BGG API returned no metadata for BGG #{identifier}"
                    )
                    self._record_failure(identifier, exc, current)
                    continue
                self._persist_metadata(identifier, metadata, current)
                stored = self.get(identifier)
                if stored is not None:
                    result[identifier] = stored

        return result
