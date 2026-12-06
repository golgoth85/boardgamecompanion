from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import uuid4

from boardgamecompanion.bgg_metadata import BggMetadataStore
from boardgamecompanion.database import Database
from boardgamecompanion.rulebook_availability import rulebook_availability_bgg_ids
from boardgamecompanion.rulebook_review import RulebookReviewQueue
from boardgamecompanion.rulebooks import (
    OFFICIAL_SOURCES,
    RulebookProvider,
    RulebookQuery,
    RulebookResolution,
    RulebookResolver,
)


class RulebookDiscoveryError(RuntimeError):
    pass


class RulebookDiscoveryNotFound(RulebookDiscoveryError):
    pass


class RulebookDiscoveryBusy(RulebookDiscoveryError):
    pass


def _now(value: datetime | None = None) -> datetime:
    return (value or datetime.now(UTC)).astimezone(UTC)


def _publishers(value: str | None) -> list[str]:
    if not value:
        return []
    for separator in (";", "|"):
        value = value.replace(separator, ",")
    return [part.strip() for part in value.split(",") if part.strip()]


class RulebookDiscoveryService:
    def __init__(
        self,
        database: Database,
        providers: tuple[RulebookProvider, ...],
        *,
        fallback_providers: tuple[RulebookProvider, ...] = (),
        metadata_store: BggMetadataStore | None = None,
        refresh_seconds: int = 14 * 24 * 60 * 60,
        empty_refresh_seconds: int = 3 * 24 * 60 * 60,
        retry_base_seconds: int = 6 * 60 * 60,
        retry_max_seconds: int = 3 * 24 * 60 * 60,
        lease_seconds: int = 15 * 60,
    ) -> None:
        self.database = database
        self.providers = tuple(providers)
        self.fallback_providers = tuple(fallback_providers)
        self.resolver = RulebookResolver(self.providers)
        self.fallback_resolver = RulebookResolver(self.fallback_providers)
        self.metadata_store = metadata_store
        self.refresh_seconds = int(refresh_seconds)
        self.empty_refresh_seconds = int(empty_refresh_seconds)
        self.retry_base_seconds = int(retry_base_seconds)
        self.retry_max_seconds = int(retry_max_seconds)
        self.lease_seconds = int(lease_seconds)

    def synchronize_catalog(self, *, now: datetime | None = None) -> int:
        current = _now(now).isoformat()
        with self.database.transaction(immediate=True) as connection:
            result = connection.execute(
                """INSERT INTO rulebook_discovery_games
                   (board_game_id,next_attempt_at,created_at,updated_at)
                   SELECT g.id,?,?,? FROM board_games g
                   LEFT JOIN rulebook_discovery_games d ON d.board_game_id=g.id
                   WHERE d.board_game_id IS NULL""",
                (current, current, current),
            )
        return int(result.rowcount)

    def _query(self, bgg_id: int) -> RulebookQuery:
        with self.database.connect() as connection:
            row = connection.execute(
                """SELECT g.*, GROUP_CONCAT(c.version_publishers, ';') AS version_publishers
                   FROM board_games g LEFT JOIN collection_entries c ON c.board_game_id=g.id
                   WHERE g.bgg_id=? GROUP BY g.id""", (int(bgg_id),)
            ).fetchone()
        if row is None:
            raise RulebookDiscoveryNotFound(f"Board game BGG #{bgg_id} not found")
        metadata = self.metadata_store.get(bgg_id) if self.metadata_store else None
        with self.database.connect() as connection:
            enrichment = connection.execute(
                "SELECT metadata_json "
                "FROM board_game_enrichments WHERE board_game_id = ?",
                (row["id"],),
            ).fetchone()
        publishers = _publishers(row["version_publishers"])
        edition = json.loads(enrichment["metadata_json"] or "{}") if enrichment else {}
        publishers.extend(edition.get("italian_publishers") or ())
        if metadata:
            publishers.extend(str(value) for value in metadata["publishers"])
        localized_title = edition.get("italian_title")
        if not localized_title:
            from boardgamecompanion.title_search import italian_title

            inferred = italian_title(row["title"], edition.get("alternate_titles") or ())
            if inferred != row["title"]:
                localized_title = inferred
        return RulebookQuery(
            bgg_id=int(row["bgg_id"]),
            title=str(row["title"]),
            original_title=(metadata or {}).get("original_title") or row["original_title"],
            year=(metadata or {}).get("year_published") or row["year_published"],
            item_type=(metadata or {}).get("metadata", {}).get("item_type") or row["item_type"],
            publishers=tuple(dict.fromkeys(publishers)),
            edition_publishers=tuple(dict.fromkeys(_publishers(row["version_publishers"]))),
            verified_publishers=(
                tuple(dict.fromkeys(str(value) for value in (
                    *metadata["publishers"], *(edition.get("italian_publishers") or ()),
                )))
                if metadata and metadata.get("fetched_at")
                and metadata.get("metadata", {}).get("bgg_id") == int(bgg_id)
                else ()
            ),
            verified_titles=(
                tuple(
                    dict.fromkeys(
                        str(value)
                        for value in (
                            metadata.get("title"),
                            metadata.get("original_title"),
                            edition.get("italian_title"),
                            *(
                                metadata.get("metadata", {}).get("alternate_titles")
                                or ()
                            ),
                        )
                        if value
                    )
                )
                if metadata and metadata.get("fetched_at")
                and metadata.get("metadata", {}).get("bgg_id") == int(bgg_id)
                else ()
            ),
            italian_title=localized_title,
            italian_publishers=tuple(edition.get("italian_publishers") or ()),
            bgg_identity_verified=bool(
                metadata
                and metadata.get("fetched_at")
                and metadata.get("metadata", {}).get("bgg_id") == int(bgg_id)
            ),
        )

    def query_for(self, bgg_id: int) -> RulebookQuery:
        """Matching evidence for one game, as used by every provider."""
        return self._query(bgg_id)

    def _claim(self, bgg_id: int, *, force: bool, now: datetime) -> tuple[int, str, int]:
        owner = str(uuid4())
        current = now.isoformat()
        lease_until = (now + timedelta(seconds=self.lease_seconds)).isoformat()
        with self.database.transaction(immediate=True) as connection:
            row = connection.execute(
                """SELECT d.*,g.id AS game_id FROM board_games g
                   JOIN rulebook_discovery_games d ON d.board_game_id=g.id
                   WHERE g.bgg_id=?""", (int(bgg_id),)
            ).fetchone()
            if row is None:
                raise RulebookDiscoveryNotFound(f"Discovery state for BGG #{bgg_id} not found")
            if row["lease_until"] and row["lease_until"] > current:
                raise RulebookDiscoveryBusy(f"Discovery for BGG #{bgg_id} is already running")
            if not force and (not row["enabled"] or row["next_attempt_at"] > current):
                raise RulebookDiscoveryBusy(f"Discovery for BGG #{bgg_id} is not due")
            generation = int(row["lease_generation"]) + 1
            connection.execute(
                """UPDATE rulebook_discovery_games SET status='running',last_started_at=?,
                   attempt_count=attempt_count+1,lease_owner=?,lease_until=?,lease_generation=?,updated_at=?
                   WHERE board_game_id=?""",
                (current, owner, lease_until, generation, current, row["game_id"]),
            )
        return int(row["game_id"]), owner, generation

    def run_game(self, bgg_id: int, *, force: bool = True, now: datetime | None = None) -> dict[str, Any]:
        current = _now(now)
        game_id, owner, generation = self._claim(bgg_id, force=force, now=current)
        if self.metadata_store is not None and self.metadata_store.client is not None:
            try:
                self.metadata_store.refresh(bgg_id, force=False, now=current)
            except Exception:
                # BGG metadata is matching evidence, never a hard dependency for
                # CSV-backed catalog discovery.
                pass
            try:
                from boardgamecompanion.italian_titles import ItalianTitleService

                ItalianTitleService(self.database, self.metadata_store.client).check_if_due(bgg_id)
            except Exception:
                # Edition evidence is optional, just like /thing metadata.
                pass
        query = self._query(bgg_id)
        resolution = self.resolver.resolve(query, preferred_languages=("it", "en"))
        queried_providers: tuple[RulebookProvider, ...] = self.providers
        official_languages = {
            item.candidate.language.split("-", 1)[0]
            for item in resolution.candidates
            if item.candidate.official
            and item.candidate.source_kind in OFFICIAL_SOURCES
        }
        has_official_it = "it" in official_languages
        has_official_en = "en" in official_languages
        if not has_official_it and self.fallback_providers:
            fallback = self.fallback_resolver.resolve(
                query,
                preferred_languages=("it", "en"),
            )
            fallback_candidates = fallback.candidates
            if has_official_en:
                # When an authoritative English rulebook already exists, the
                # second line is only useful for filling the Italian gap.
                # Preserve the official EN document and discard redundant
                # community EN candidates before they reach the review queue.
                fallback_candidates = tuple(
                    item
                    for item in fallback.candidates
                    if item.candidate.language.split("-", 1)[0] == "it"
                )
            combined = {
                (
                    item.candidate.provider,
                    item.candidate.url,
                    item.candidate.language,
                    item.candidate.document_type,
                ): item
                for item in (*resolution.candidates, *fallback_candidates)
            }
            ranked = tuple(
                sorted(
                    combined.values(),
                    key=lambda item: (
                        -item.score,
                        RulebookResolver._deterministic_tie_key(item.candidate),
                    ),
                )
            )
            resolution = RulebookResolution(
                query=query,
                candidates=ranked,
                failures=(*resolution.failures, *fallback.failures),
            )
            queried_providers = (*self.providers, *self.fallback_providers)
        queue = RulebookReviewQueue(self.database)
        created = 0
        review_items: list[dict[str, Any]] = []
        for resolved in resolution.candidates:
            item, was_created = queue.submit(
                bgg_id=int(bgg_id),
                candidate=resolved.candidate,
            )
            created += int(was_created)
            candidate = item["candidate"]
            review_items.append(
                {
                    "id": item["id"],
                    "created": bool(was_created),
                    "status": item["status"],
                    "policy_action": item["policy_action"],
                    "decision_source": item["decision_source"],
                    "candidate_key": item["candidate_key"],
                    "candidate": {
                        "provider": candidate["provider"],
                        "source_kind": candidate["source_kind"],
                        "url": candidate["url"],
                        "language": candidate["language"],
                        "document_type": candidate["document_type"],
                        "official": candidate["official"],
                        "confidence": candidate["confidence"],
                        "bgg_id": candidate["bgg_id"],
                    },
                }
            )
        finished = _now()
        failures = len(resolution.failures)
        candidates = len(resolution.candidates)
        if failures == len(queried_providers) and not candidates:
            status = "failed"
        elif failures:
            status = "partial"
        else:
            status = "succeeded"
        if status == "failed":
            with self.database.connect() as connection:
                prior = connection.execute("SELECT consecutive_failures FROM rulebook_discovery_games WHERE board_game_id=?", (game_id,)).fetchone()
            failure_count = int(prior["consecutive_failures"]) + 1
            delay = min(self.retry_base_seconds * (2 ** (failure_count - 1)), self.retry_max_seconds)
        else:
            failure_count = 0
            delay = self.refresh_seconds if candidates else self.empty_refresh_seconds
        next_attempt = finished + timedelta(seconds=delay)
        failure_map = {failure.provider: failure for failure in resolution.failures}
        provider_results: list[dict[str, Any]] = []
        with self.database.transaction(immediate=True) as connection:
            fenced = connection.execute(
                "SELECT lease_owner,lease_generation FROM rulebook_discovery_games WHERE board_game_id=?", (game_id,)
            ).fetchone()
            if fenced is None or fenced["lease_owner"] != owner or int(fenced["lease_generation"]) != generation:
                raise RulebookDiscoveryBusy("Discovery lease changed before completion")
            for provider in queried_providers:
                name = str(provider.name)
                failure = failure_map.get(name)
                count = sum(1 for item in resolution.candidates if item.candidate.provider == name)
                provider_results.append(
                    {
                        "provider": name,
                        "outcome": "failed" if failure else "succeeded",
                        "candidate_count": count,
                        "error_type": failure.error_type if failure else None,
                        "error_message": failure.message[:500] if failure else None,
                    }
                )
                connection.execute(
                    """INSERT INTO rulebook_discovery_provider_runs
                       (id,board_game_id,lease_generation,provider,started_at,finished_at,outcome,
                        candidate_count,error_type,error_message)
                       VALUES (?,?,?,?,?,?,?,?,?,?)""",
                    (str(uuid4()), game_id, generation, name, current.isoformat(), finished.isoformat(),
                     "failed" if failure else "succeeded", count,
                     failure.error_type if failure else None, failure.message[:1000] if failure else None),
                )
            connection.execute(
                """UPDATE rulebook_discovery_games SET status=?,next_attempt_at=?,last_finished_at=?,
                   consecutive_failures=?,providers_queried=?,candidates_found=?,review_items_created=?,
                   provider_failures=?,last_error=?,lease_owner=NULL,lease_until=NULL,updated_at=?
                   WHERE board_game_id=? AND lease_owner=? AND lease_generation=?""",
                (status, next_attempt.isoformat(), finished.isoformat(), failure_count, len(queried_providers),
                 candidates, created, failures,
                 json.dumps([{"provider": f.provider, "type": f.error_type, "message": f.message[:500]} for f in resolution.failures]) if failures else None,
                 finished.isoformat(), game_id, owner, generation),
            )
        return {
            "bgg_id": int(bgg_id),
            "status": status,
            "generation": generation,
            "providers_queried": len(queried_providers),
            "candidates_found": candidates,
            "review_items_created": created,
            "review_items": review_items,
            "provider_failures": failures,
            "provider_results": provider_results,
            "next_attempt_at": next_attempt.isoformat(),
        }

    def run_due(self, *, limit: int = 5) -> dict[str, Any]:
        self.synchronize_catalog()
        current = _now().isoformat()
        cap = max(1, min(int(limit), 100))
        classified = tuple(sorted(rulebook_availability_bgg_ids()))
        classified_clause = (
            " AND g.bgg_id NOT IN (" + ",".join("?" for _ in classified) + ")"
            if classified
            else ""
        )
        with self.database.connect() as connection:
            rows = connection.execute(
                f"""SELECT g.bgg_id
                    FROM rulebook_discovery_games d
                    JOIN board_games g ON g.id=d.board_game_id
                    WHERE d.enabled=1
                      AND d.next_attempt_at<=?
                      AND (d.lease_until IS NULL OR d.lease_until<=?)
                      AND NOT EXISTS(
                          SELECT 1 FROM game_documents doc
                          WHERE doc.board_game_id=d.board_game_id
                            AND doc.document_type='rulebook'
                            AND doc.is_official=1
                            AND lower(substr(doc.language,1,2)) = 'it'
                      )
                      {classified_clause}
                    ORDER BY d.next_attempt_at,g.bgg_id
                    LIMIT ?""",
                (current, current, *classified, cap),
            ).fetchall()
        items = []
        for row in rows:
            try:
                items.append(self.run_game(int(row["bgg_id"]), force=False))
            except RulebookDiscoveryBusy:
                continue
        return {"attempted": len(items), "items": items}

    def list_status(self, *, bgg_id: int | None = None, limit: int = 250) -> dict[str, Any]:
        # Status reads must stay read-only. Catalog synchronization is already
        # performed at startup, after imports, and before explicit discovery runs.
        # Writing here made ordinary GET requests contend with background workers.
        where = "WHERE g.bgg_id=?" if bgg_id is not None else ""
        params: tuple[Any, ...] = (int(bgg_id),) if bgg_id is not None else ()
        with self.database.connect() as connection:
            rows = connection.execute(
                f"""SELECT d.*,g.bgg_id,g.title FROM rulebook_discovery_games d
                    JOIN board_games g ON g.id=d.board_game_id {where}
                    ORDER BY d.next_attempt_at,g.title LIMIT ?""", (*params, max(1, min(int(limit), 500)))
            ).fetchall()
            items: list[dict[str, Any]] = []
            for row in rows:
                item = dict(row)
                provider_rows = connection.execute(
                    """SELECT provider,outcome,candidate_count,error_type,error_message,finished_at
                       FROM rulebook_discovery_provider_runs
                       WHERE board_game_id=? AND lease_generation=? ORDER BY provider""",
                    (row["board_game_id"], row["lease_generation"]),
                ).fetchall()
                item["providers"] = [dict(provider_row) for provider_row in provider_rows]
                items.append(item)
        return {"count": len(items), "items": items}
