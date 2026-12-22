import {openTable} from "./table.js";
import {mountInsights} from "./insights.js";
import {api} from "./api-client.js";
import {renderProviderPriority, readProviderPriority, setupCloudProviderControls, setupDescriptionPrompt, applyCloudProviderSettings, cloudProviderPayload} from "./ai-settings.js";
import {personalStatusLabel, starRatingMarkup} from "./personal-components.js";
import {shellRouteKey, shellSectionLabels} from "./routing.js";
import {
  CATALOG_ALL_LIMIT,
  COVER_SIZE,
  catalogColumnSorts,
  catalogPageSizeValues,
  exploreState,
  initialCatalogColumns,
  initialCatalogPageSize,
  rankingState,
  state,
} from "./state.js";
import {coverSrc, escapeHtml, formatNumber, icon, initials, safeExternalHref} from "./ui-utils.js";
import {activateSettingsTab} from "./settings-ui.js";
import {exploreGroupArt} from "./explore-art.js";
import {bggTermChips, bggTermHref, bggTermLabel} from "./bgg-terms.js";
import {bindDialogCancel, closeDialog, openDialog} from "./dialogs.js";
import {isNewUi, setNewUi} from "./ui-mode.js";

const app = document.querySelector("#app");
const appSidebar = document.querySelector("#appSidebar");
const sidebarToggle = document.querySelector("#sidebarToggle");
const sidebarBackdrop = document.querySelector("#sidebarBackdrop");
const mobileSectionTitle = document.querySelector("#mobileSectionTitle");

function setSidebarOpen(open) {
  const expanded = Boolean(open);
  document.body.classList.toggle("sidebar-open", expanded);
  sidebarToggle?.setAttribute("aria-expanded", expanded ? "true" : "false");
  sidebarToggle?.setAttribute(
    "aria-label",
    expanded ? "Chiudi navigazione" : "Apri navigazione",
  );
  if (sidebarBackdrop) sidebarBackdrop.hidden = !expanded;
  if (window.matchMedia("(max-width: 1040px)").matches) {
    if (expanded) appSidebar.querySelector('nav [aria-current="page"], nav .nav-item')?.focus();
    else if (appSidebar.contains(document.activeElement)) sidebarToggle.focus();
  }
}

function closeSidebar() {
  setSidebarOpen(false);
}

// A game opened from Raccolte or Classifiche keeps that section highlighted.
function effectiveRouteKey() {
  const path = window.location.pathname;
  const detail = /^\/(?:games|bgg)\/\d+\/?$/.test(path);
  const origin = history.state?.from?.section;
  return detail && origin && shellSectionLabels[origin] ? origin : shellRouteKey(path);
}

function updateShellNavigation() {
  const routeKey = effectiveRouteKey();
  document.querySelectorAll("[data-route]").forEach((item) => {
    const active = item.dataset.route === routeKey;
    item.classList.toggle("is-active", active);
    if (active) item.setAttribute("aria-current", "page");
    else item.removeAttribute("aria-current");
  });
  if (mobileSectionTitle) {
    mobileSectionTitle.textContent = shellSectionLabels[routeKey] || "Ludoteca";
  }
}

// Pagine di dettaglio: il link di ritorno riporta alla pagina da cui si è arrivati
// (Classifiche, Raccolte, un altro gioco…) invece che sempre a Ludoteca o Catalogo.
const BACK_SECTION_PHRASES = Object.freeze({
  catalog: "alla ludoteca",
  bgg: "al catalogo",
  rankings: "alle classifiche",
  suggestions: "ai suggerimenti",
  crowdfunding: "al crowdfunding",
  lists: "alle raccolte",
  wishlist: "alla wishlist",
  explore: "a Esplora",
  plays: "alle partite",
  assistant: "all’Assistente AI",
  reviews: "alle fonti da verificare",
  updates: "agli aggiornamenti",
  discovery: "alla ricerca regolamenti",
});

function currentNavigationOrigin() {
  const path = window.location.pathname;
  const title = String(document.title || "").split(" · ")[0].trim();
  const named = title && title !== "BoardGameCompanion";
  let label;
  if (named && (/^\/(?:games|bgg)\/\d+\/?$/.test(path) || /^\/plays\/players\/\d+\/?$/.test(path))) {
    label = `Torna a ${title}`;
  } else if (named && /^\/lists\/?$/.test(path) && new URLSearchParams(window.location.search).get("focus") && title !== "Raccolte") {
    label = `Torna alla raccolta «${title}»`;
  } else {
    label = `Torna ${BACK_SECTION_PHRASES[shellRouteKey(path)] || "alla ludoteca"}`;
  }
  return {path: path + window.location.search, label, section: effectiveRouteKey()};
}

function detailBackLink(defaultHref, defaultLabel) {
  const from = history.state?.from;
  const here = window.location.pathname + window.location.search;
  if (from?.path && from.label && from.path !== here) {
    return `<a class="detail-back" href="${escapeHtml(from.path)}" data-history-back>← ${escapeHtml(from.label)}</a>`;
  }
  return `<a class="detail-back" href="${escapeHtml(defaultHref)}" data-nav>← ${escapeHtml(defaultLabel)}</a>`;
}
const importDialog = document.querySelector("#importDialog");
const importButton = document.querySelector("#importButton");
const importForm = document.querySelector("#importForm");
const csvFile = document.querySelector("#csvFile");
const fileName = document.querySelector("#fileName");
const importResult = document.querySelector("#importResult");
const submitImport = document.querySelector("#submitImport");
const cancelImport = document.querySelector("#cancelImport");
const closeImport = document.querySelector("#closeImport");
const scannerDialog = document.querySelector("#scannerDialog");
const closeScanner = document.querySelector("#closeScanner");
const scannerForm = document.querySelector("#scannerForm");
const scannerManualFallback = document.querySelector("#scannerManualFallback");
const scannerBarcode = document.querySelector("#scannerBarcode");
const lookupBarcode = document.querySelector("#lookupBarcode");
const scannerResult = document.querySelector("#scannerResult");
const cameraSection = document.querySelector("#cameraSection");
const scannerVideo = document.querySelector("#scannerVideo");
const toggleCamera = document.querySelector("#toggleCamera");
const cameraHint = document.querySelector("#cameraHint");
const scannerPhoto = document.querySelector("#scannerPhoto");
const scannerPhotoButton = document.querySelector("#scannerPhotoButton");
const settingsDialog = document.querySelector("#settingsDialog");
const settingsButton = document.querySelector("#settingsButton");
const settingsCollapseExpansions = document.querySelector("#settingsCollapseExpansions");
const settingsClassicUi = document.querySelector("#settingsClassicUi");
const uiSwitchButton = document.querySelector("#uiSwitchButton");
const settingsForm = document.querySelector("#settingsForm");
const closeSettings = document.querySelector("#closeSettings");
const cancelSettings = document.querySelector("#cancelSettings");
const sectionSaveButtons = Array.from(settingsForm.querySelectorAll("[data-save-settings]"));
const referenceMinVotes = document.querySelector("#referenceMinVotes");
const referenceIncludeExpansions = document.querySelector("#referenceIncludeExpansions");
const referenceStatus = document.querySelector("#referenceStatus");
const referenceMinWishing = document.querySelector("#referenceMinWishing");
const referenceDailyBudget = document.querySelector("#referenceDailyBudget");
const referenceCrowdfundingGrace = document.querySelector("#referenceCrowdfundingGrace");
const saveTestSettings = document.querySelector("#saveTestSettings");
const settingsTabs = Array.from(document.querySelectorAll("[data-settings-tab]"));
const settingsPanels = Array.from(document.querySelectorAll("[data-settings-panel]"));
const bggUsername = document.querySelector("#bggUsername");
const bggApplicationToken = document.querySelector("#bggApplicationToken");
const bggClearToken = document.querySelector("#bggClearToken");
const clearTokenRow = document.querySelector("#clearTokenRow");
const bggTokenHint = document.querySelector("#bggTokenHint");
const bggSyncSettingsStatus = document.querySelector("#bggSyncSettingsStatus");
const bggSyncSettingsNow = document.querySelector("#bggSyncSettingsNow");
const youtubeApiKey = document.querySelector("#youtubeApiKey");
const youtubeApiKeyHint = document.querySelector("#youtubeApiKeyHint");
const youtubeClearApiKey = document.querySelector("#youtubeClearApiKey");
const clearYoutubeApiKeyRow = document.querySelector("#clearYoutubeApiKeyRow");
const apifyToken = document.querySelector("#apifyToken");
const apifyTokenHint = document.querySelector("#apifyTokenHint");
const apifyClearToken = document.querySelector("#apifyClearToken");
const clearApifyTokenRow = document.querySelector("#clearApifyTokenRow");
const apifyProviderState = document.querySelector("#apifyProviderState");
const verifyApifyToken = document.querySelector("#verifyApifyToken");
const ragEmbeddingOrder = document.querySelector("#ragEmbeddingOrder");
const ragGenerationOrder = document.querySelector("#ragGenerationOrder");
const ollamaUrl = document.querySelector("#ollamaUrl");
const ollamaEmbeddingModel = document.querySelector("#ollamaEmbeddingModel");
const ollamaGenerationModel = document.querySelector("#ollamaGenerationModel");
const lmstudioUrl = document.querySelector("#lmstudioUrl");
const lmstudioApiKey = document.querySelector("#lmstudioApiKey");
const lmstudioApiKeyHint = document.querySelector("#lmstudioApiKeyHint");
const lmstudioClearApiKey = document.querySelector("#lmstudioClearApiKey");
const clearLmstudioApiKeyRow = document.querySelector("#clearLmstudioApiKeyRow");
const lmstudioEmbeddingModel = document.querySelector("#lmstudioEmbeddingModel");
const lmstudioGenerationModel = document.querySelector("#lmstudioGenerationModel");
const lmstudioGenerationTimeout = document.querySelector("#lmstudioGenerationTimeout");
const lmstudioGenerationMaxTokens = document.querySelector("#lmstudioGenerationMaxTokens");
const lmstudioDisableThinking = document.querySelector("#lmstudioDisableThinking");
const lmstudioWolEnabled = document.querySelector("#lmstudioWolEnabled");
const lmstudioWolMac = document.querySelector("#lmstudioWolMac");
const lmstudioWolBroadcast = document.querySelector("#lmstudioWolBroadcast");
const lmstudioWolPort = document.querySelector("#lmstudioWolPort");
const lmstudioWakeButton = document.querySelector("#lmstudioWakeButton");
const geminiUrl = document.querySelector("#geminiUrl");
const geminiApiKey = document.querySelector("#geminiApiKey");
const geminiApiKeyHint = document.querySelector("#geminiApiKeyHint");
const geminiClearApiKey = document.querySelector("#geminiClearApiKey");
const clearGeminiApiKeyRow = document.querySelector("#clearGeminiApiKeyRow");
const geminiEmbeddingModel = document.querySelector("#geminiEmbeddingModel");
const geminiGenerationModel = document.querySelector("#geminiGenerationModel");
const documentDialog = document.querySelector("#documentDialog");
const documentForm = document.querySelector("#documentForm");
const documentDialogSubtitle = document.querySelector("#documentDialogSubtitle");
const closeDocumentDialogButton = document.querySelector("#closeDocumentDialog");
const cancelDocumentDialog = document.querySelector("#cancelDocumentDialog");
const saveDocument = document.querySelector("#saveDocument");
const documentFile = document.querySelector("#documentFile");
const documentFileName = document.querySelector("#documentFileName");
const documentType = document.querySelector("#documentType");
const documentLanguage = document.querySelector("#documentLanguage");
const documentTitle = document.querySelector("#documentTitle");
const documentVersion = document.querySelector("#documentVersion");
const documentEdition = document.querySelector("#documentEdition");
const documentSourceUrl = document.querySelector("#documentSourceUrl");
const documentOfficial = document.querySelector("#documentOfficial");
const documentResult = document.querySelector("#documentResult");
const globalSearchForm = document.querySelector("#globalSearchForm");
const globalSearchBar = document.querySelector("#globalSearchBar");
const mobileSearchButton = document.querySelector("#mobileSearchButton");
const globalSearchDialog = document.querySelector("#globalSearchDialog");
const globalSearchInput = document.querySelector("#globalSearchInput");
const globalSearchResults = document.querySelector("#globalSearchResults");
const globalSearchPopover = document.querySelector("#globalSearchPopover");
const closeGlobalSearch = document.querySelector("#closeGlobalSearch");
const notificationButton = document.querySelector("#notificationButton");
const mobileNotificationButton = document.querySelector("#mobileNotificationButton");
const notificationDialog = document.querySelector("#notificationDialog");
const notificationList = document.querySelector("#notificationList");
const notificationBadge = document.querySelector("#notificationBadge");
const mobileNotificationBadge = document.querySelector("#mobileNotificationBadge");
const closeNotificationDialog = document.querySelector("#closeNotificationDialog");
const diagnosticsPanel = document.querySelector("#diagnosticsPanel");
const toast = document.querySelector("#toast");

let exploreRequestController;
let currentExplorePayload = null;
let rankingRequestController;

function catalogSortHeader(label, key) {
  const [primary, secondary] = catalogColumnSorts[key];
  const active = state.sort === primary || state.sort === secondary;
  const ascending = state.sort.endsWith("_asc") || state.sort === "title";
  const next = state.sort === primary ? secondary : primary;
  const arrow = active ? (ascending ? "↑" : "↓") : "↕";
  const direction = active ? (ascending ? "crescente" : "decrescente") : "non ordinato";
  return `<button class="catalog-sort-button ${active ? "is-active" : ""}" type="button"
                  data-catalog-sort="${key}" data-next-sort="${next}"
                  aria-label="Ordina per ${escapeHtml(label)}: ${direction}">
            <span>${escapeHtml(label)}</span><i aria-hidden="true">${arrow}</i>
          </button>`;
}

function bindCatalogSortHeaders() {
  document.querySelectorAll("[data-catalog-sort]").forEach((button) => {
    button.addEventListener("click", () => {
      state.sort = button.dataset.nextSort || "title";
      state.offset = 0;
      syncCatalogSortControls();
      refreshCatalog();
    });
  });
}

const catalogSortFieldLabels = Object.freeze({
  title: "Titolo",
  players: "Giocatori",
  age: "Età",
  duration: "Durata",
  weight: "Peso",
  rating: "Rating BGG",
  added: "Ultima aggiunta",
});

function currentCatalogSortField() {
  for (const [key, [primary, secondary]] of Object.entries(catalogColumnSorts)) {
    if (state.sort === primary || state.sort === secondary) return key;
  }
  return "title";
}

function catalogSortAscending() {
  return state.sort === "title" || state.sort.endsWith("_asc");
}

function syncCatalogSortControls() {
  const field = currentCatalogSortField();
  const select = document.querySelector("#sortField");
  if (select) select.value = field;
  const button = document.querySelector("#sortDirection");
  if (!button) return;
  const ascending = catalogSortAscending();
  button.dataset.direction = ascending ? "asc" : "desc";
  button.setAttribute("aria-label", `Ordinamento ${ascending ? "crescente" : "decrescente"}`);
  button.setAttribute("title", ascending ? "Ordine crescente" : "Ordine decrescente");
  button.innerHTML = icon(ascending ? "caret-up" : "caret-down");
}

let searchTimer;
let catalogRequestController;
let currentCatalogData = null;
let importInProgress = false;
let settingsBusy = false;
let currentBggSettings = null;
let currentRagSettings = null;
setupCloudProviderControls({api, generationControl: ragGenerationOrder, onSelect: (label) => showToast(`${label} selezionato. Salva impostazioni per applicare.`)});
setupDescriptionPrompt({api});
let currentYoutubeSettings = null;
let currentCrowdfundingSettings = null;
let scannerBusy = false;
let scannerStream = null;
let scannerFrameHandle = null;
let scannerDetector = null;
let scannerFallbackControls = null;
let scannerDetectionLocked = false;
let scannerBackend = null;
let scannerStartId = 0;
let scannerImportCount = 0;
let documentBusy = false;
let documentBggId = null;
let metadataBackfillRunning = false;

// Human-reviewed web search: no Google API, scraping, or automatic PDF trust.
export function googleRulebookSearchUrl(title) {
  // URL encoding protects the href; this separately keeps untrusted game names
  // inside one quoted Google phrase (including names containing site: or quotes).
  const gameTitle = String(title ?? "")
    .normalize("NFC")
    .replace(/["\\\u201C\u201D\u201E\u201F\uFF02\u0000-\u001F\u007F-\u009F\u2028\u2029]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
  const query = gameTitle
    ? `"${gameTitle}" regolamento italiano pdf`
    : "regolamento italiano pdf";
  return `https://www.google.com/search?q=${encodeURIComponent(query)}`;
}

function formatCampaignMoney(value, currency, {compact = false} = {}) {
  const amount = Number(value);
  const code = String(currency || "").toUpperCase();
  if (!Number.isFinite(amount)) return "—";
  try {
    return new Intl.NumberFormat("it-IT", {
      style: "currency", currency: code, maximumFractionDigits: compact && amount >= 10000 ? 1 : 0,
      ...(compact && amount >= 10000 ? {notation: "compact"} : {}),
    }).format(amount);
  } catch (_) {
    return `${formatNumber(amount, 0)} ${code}`.trim();
  }
}

function formatTutorialDuration(seconds) {
  const value = Number(seconds);
  if (!Number.isFinite(value) || value <= 0) return "";
  const total = Math.round(value);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  if (hours) return `${hours} h ${minutes} min`;
  return `${minutes} min`;
}

function tutorialVideoCard(item) {
  const language = String(item.language || "en").toUpperCase();
  const kind = item.is_official ? "Ufficiale" : "Community";
  const duration = formatTutorialDuration(item.duration_seconds);
  const views = Number(item.view_count || 0);
  const meta = [
    item.channel_title || "YouTube",
    duration || null,
    views ? `${formatNumber(views, 0)} visualizzazioni` : null,
  ].filter(Boolean).join(" · ");
  return `
    <article class="tutorial-video-card">
      <div class="tutorial-video-frame">
        <iframe
          src="${escapeHtml(item.embed_url)}"
          title="${escapeHtml(item.title || "Video tutorial")}"
          loading="lazy"
          referrerpolicy="strict-origin-when-cross-origin"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          allowfullscreen></iframe>
      </div>
      <div class="tutorial-video-body">
        <div class="document-badges">
          <span class="badge">${escapeHtml(language)}</span>
          <span class="badge ${item.is_official ? "document-official" : "document-unofficial"}">${kind}</span>
        </div>
        <p class="muted">${escapeHtml(meta)}</p>
      </div>
    </article>
  `;
}

function runWhenIdle(callback, timeout = 1500) {
  if ("requestIdleCallback" in window) {
    window.requestIdleCallback(() => callback(), {timeout});
    return;
  }
  window.setTimeout(callback, 250);
}

function playerText(game) {
  const min = game.players?.min;
  const max = game.players?.max;
  if (!min && !max) return "—";
  return min === max ? String(min) : `${min ?? "?"}–${max ?? "?"}`;
}

const PLAYER_VERDICTS = {
  best: "Ideale",
  recommended: "Consigliato",
  not_recommended: "Sconsigliato",
};

// Expands BGG lists such as "2, 3", "2-4" or "5+" into player counts.
function playerCountSet(text, max) {
  const counts = new Set();
  for (const part of String(text || "").split(",")) {
    const range = part.trim().match(/^(\d+)\s*(?:[-–]\s*(\d+)|(\+))?$/);
    if (!range) continue;
    const low = Number(range[1]);
    const high = range[2] ? Number(range[2]) : range[3] ? Math.max(low, max || low) : low;
    for (let count = low; count <= high && count - low < 30; count += 1) counts.add(count);
  }
  return counts;
}

// One entry per player count in the box range, from the BGG community poll
// when stored, otherwise from the best/recommended summaries.
function playerChartRows(game, poll, span = 10) {
  const min = Number(game.players?.min) || 0;
  const max = Number(game.players?.max) || min;
  if (!min) return [];
  const last = Math.min(max, min + span - 1);
  const votesByCount = new Map(
    (Array.isArray(poll) ? poll : [])
      .filter((row) => /^\d+$/.test(String(row?.players || "")))
      .map((row) => [Number(row.players), row])
  );
  const best = playerCountSet(game.bgg?.best_players, max);
  const recommended = playerCountSet(game.bgg?.recommended_players, max);
  const rows = [];
  for (let count = min; count <= last; count += 1) {
    const votes = votesByCount.get(count);
    const total = votes ? votes.best + votes.recommended + votes.not_recommended : 0;
    let verdict = "";
    if (total) {
      if (votes.best > 0 && votes.best >= votes.recommended && votes.best >= votes.not_recommended) verdict = "best";
      else if (votes.best + votes.recommended > votes.not_recommended) verdict = "recommended";
      else verdict = "not_recommended";
    } else if (best.size || recommended.size) {
      // The open-ended last entry ("5+") takes the best verdict of the counts it covers.
      const covered = count === last && last < max ? Array.from({length: max - count + 1}, (_, step) => count + step) : [count];
      verdict = covered.some((value) => best.has(value)) ? "best"
        : covered.some((value) => recommended.has(value)) ? "recommended" : "not_recommended";
    }
    rows.push({
      label: count === last && last < max ? `${count}+` : String(count),
      verdict,
      total,
      shares: total
        ? ["best", "recommended", "not_recommended"].map((key) => Math.round((votes[key] / total) * 100))
        : null,
    });
  }
  return rows;
}

function playerChartMarkup(game, poll) {
  const rows = playerChartRows(game, poll);
  if (!rows.length || !rows.some((row) => row.verdict)) {
    return `<div><dt>Giocatori</dt><dd>${escapeHtml(playerText(game))}</dd></div>`;
  }
  const withVotes = rows.some((row) => row.shares);
  const summary = rows
    .map((row) => `${row.label}: ${(PLAYER_VERDICTS[row.verdict] || "nessun dato").toLowerCase()}`)
    .join(", ");
  const tip = withVotes ? `
    <div class="player-chart-tip" role="tooltip" id="playerChartTip">
      <strong>Sondaggio BGG</strong>
      <table>
        <thead><tr><th scope="col">Giocatori</th><th scope="col">Ideale</th><th scope="col">Consigliato</th><th scope="col">Sconsigliato</th></tr></thead>
        <tbody>
          ${rows.map((row) => `
            <tr class="is-${row.verdict || "unknown"}">
              <th scope="row">${escapeHtml(row.label)}</th>
              ${row.shares ? row.shares.map((share) => `<td>${share}%</td>`).join("") : '<td colspan="3">—</td>'}
            </tr>
          `).join("")}
        </tbody>
      </table>
      <small>Fino a ${formatNumber(Math.max(...rows.map((row) => row.total)), 0)} voti per numero di giocatori</small>
    </div>
  ` : "";
  return `
    <div class="player-chart" ${withVotes ? 'tabindex="0" aria-describedby="playerChartTip"' : ""}>
      <dt>Giocatori</dt>
      <dd>
        <ol class="player-chart-counts" aria-label="${escapeHtml(`Numero di giocatori secondo BGG: ${summary}`)}">
          ${rows.map((row) => `
            <li class="player-chart-count is-${row.verdict || "unknown"}" title="${escapeHtml(`${row.label} giocatori: ${PLAYER_VERDICTS[row.verdict] || "nessun dato"}`)}">${escapeHtml(row.label)}</li>
          `).join("")}
        </ol>
      </dd>
      ${tip}
    </div>
  `;
}

// "2–4" style text for a sorted list of player-count labels, joining consecutive counts.
function playerLabelsText(labels) {
  const parts = [];
  for (const label of labels) {
    const last = parts[parts.length - 1];
    const value = parseInt(label, 10);
    if (last && value === last.high + 1 && !last.open) {
      last.high = value;
      last.open = label.endsWith("+");
    } else {
      parts.push({low: value, high: value, open: label.endsWith("+")});
    }
  }
  return parts
    .map((part) => (part.low === part.high ? String(part.low) : `${part.low}–${part.high}`) + (part.open ? "+" : ""))
    .join(", ");
}

// Player counts at a glance for lists and cards: every count in the box range,
// the ideal ones in gold, the recommended ones bright, the others muted.
function playerFitMarkup(game, {span = 6} = {}) {
  const rows = playerChartRows(game, null, span);
  if (!rows.some((row) => row.verdict)) return escapeHtml(playerText(game));
  const best = rows.filter((row) => row.verdict === "best").map((row) => row.label);
  const good = rows.filter((row) => row.verdict === "best" || row.verdict === "recommended").map((row) => row.label);
  const summary = [
    best.length ? `Ideale: ${playerLabelsText(best)}` : "",
    good.length ? `Consigliato: ${playerLabelsText(good)}` : "",
    `Scatola: ${playerText(game)}`,
  ].filter(Boolean).join(" · ");
  const attrs = `title="${escapeHtml(`${summary} (sondaggio BGG)`)}" aria-label="${escapeHtml(`Giocatori ${summary}`)}"`;
  return `
    <span class="player-fit" ${attrs}>${rows.map((row) => `<i class="is-${row.verdict || "unknown"}" aria-hidden="true">${escapeHtml(row.label)}</i>`).join("")}</span>`.trim();
}

// BGG language dependence poll, summarised in four levels.
function languageDependenceText(value) {
  const text = String(value || "").trim().toLowerCase();
  if (!text) return "—";
  if (text.startsWith("no necessary")) return "Nessuna";
  if (text.startsWith("some necessary")) return "Poca";
  if (text.startsWith("moderate")) return "Moderata";
  if (text.startsWith("extensive") || text.startsWith("unplayable")) return "Alta";
  return String(value);
}

function timeText(game) {
  const min = game.play_time?.min;
  const max = game.play_time?.max;
  const playing = game.play_time?.playing;
  if (min && max && min !== max) return `${min}–${max} min`;
  if (playing) return `${playing} min`;
  if (min || max) return `${min || max} min`;
  return "—";
}

function showToast(message, isError = false) {
  toast.textContent = message;
  toast.classList.toggle("error", isError);
  toast.classList.add("show");
  window.setTimeout(() => toast.classList.remove("show"), 3200);
}

let globalSearchTimer = null;
let latestGlobalSearchQuery = "";
let wishlistIndex = new Map();

function wishlistKey(sourceKind, sourceKey) {
  return `${String(sourceKind || "").toLowerCase()}:${String(sourceKey || "")}`;
}

async function refreshWishlistIndex() {
  const payload = await api("/api/wishlist");
  wishlistIndex = new Map(
    (payload.items || []).map((item) => [
      wishlistKey(item.source_kind, item.source_key),
      item,
    ]),
  );
  return payload;
}

function wishlistEntry(sourceKind, sourceKey) {
  return wishlistIndex.get(wishlistKey(sourceKind, sourceKey)) || null;
}

async function toggleWishlistButton(button) {
  const sourceKind = String(button.dataset.wishlistSourceKind || "");
  const sourceKey = String(button.dataset.wishlistSourceKey || "");
  const existing = wishlistEntry(sourceKind, sourceKey);
  button.disabled = true;
  try {
    if (existing) {
      await api(`/api/wishlist/${encodeURIComponent(existing.id)}`, {method: "DELETE"});
      wishlistIndex.delete(wishlistKey(sourceKind, sourceKey));
      button.classList.remove("is-active");
      if (button.classList.contains("wishlist-heart")) {
        button.innerHTML = `<span aria-hidden="true">${icon("heart")}</span>`;
        button.setAttribute("aria-label", "Aggiungi alla wishlist");
        button.setAttribute("title", "Aggiungi alla wishlist");
      } else {
        button.innerHTML = `${icon("heart")}<span>Wishlist</span>`;
      }
      button.dataset.wishlistItemId = "";
      showToast("Rimosso dalla Wishlist.");
      if (/^\/wishlist\/?$/.test(window.location.pathname)) void renderWishlist();
      return;
    }
    const body = {
      source_kind: sourceKind,
      source_key: sourceKey,
      title: button.dataset.wishlistTitle || "Titolo",
      bgg_id: button.dataset.wishlistBggId
        ? Number(button.dataset.wishlistBggId)
        : null,
      year_published: button.dataset.wishlistYear
        ? Number(button.dataset.wishlistYear)
        : null,
      cover_url: button.dataset.wishlistCover || null,
      target_url: button.dataset.wishlistTarget || null,
      metadata: {
        ...(button.dataset.wishlistPlatform ? {platform: button.dataset.wishlistPlatform} : {}),
        ...(button.dataset.wishlistMeta ? JSON.parse(button.dataset.wishlistMeta) : {}),
      },
    };
    const created = await api("/api/wishlist", {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify(body),
    });
    wishlistIndex.set(wishlistKey(sourceKind, sourceKey), created);
    button.classList.add("is-active");
    if (button.classList.contains("wishlist-heart")) {
      button.innerHTML = `<span aria-hidden="true">${icon("heart-fill")}</span>`;
      button.setAttribute("aria-label", "Rimuovi dalla wishlist");
      button.setAttribute("title", "Rimuovi dalla wishlist");
    } else {
      button.innerHTML = `${icon("heart-fill")}<span>In Wishlist</span>`;
    }
    button.dataset.wishlistItemId = created.id;
    showToast("Aggiunto alla Wishlist.");
  } catch (error) {
    showToast(error.message, true);
  } finally {
    button.disabled = false;
  }
}

function bindWishlistActions(root = document) {
  root.querySelectorAll?.("[data-wishlist-source-kind]").forEach((button) => {
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      void toggleWishlistButton(button);
    });
  });
}

function openGlobalSearchDialog() {
  openDialog(globalSearchDialog, {focus: globalSearchInput, select: true});
}

function hideGlobalSearchPopover() {
  if (globalSearchPopover) globalSearchPopover.hidden = true;
}

function closeGlobalSearchDialog() {
  closeDialog(globalSearchDialog);
}

async function performGlobalSearch(query, target) {
  latestGlobalSearchQuery = query;
  if (!query) {
    target.innerHTML = '<p class="muted">Scrivi almeno un carattere. Scorciatoia: Ctrl+K.</p>';
    return;
  }
  target.innerHTML = '<p class="muted">Ricerca…</p>';
  try {
    const [payload, referencePayload] = await Promise.all([
      api(`/api/search?q=${encodeURIComponent(query)}&limit=8`),
      api(`/api/reference/search?q=${encodeURIComponent(query)}&limit=8`).catch(() => ({items: []})),
    ]);
    if (query !== latestGlobalSearchQuery) return;
    const reference = (referencePayload.items || []).filter((item) => !item.in_catalog);
    const games = payload.groups?.games || [];
    const sections = payload.groups?.sections || [];
    const wishlist = payload.groups?.wishlist || [];
    const lists = payload.groups?.lists || [];
    const rulebooks = payload.groups?.rulebooks || [];
    const crowdfunding = payload.groups?.crowdfunding || [];
    target.innerHTML = `
      ${games.length ? `
        <section class="global-search-group">
          <h3>Giochi</h3>
          ${games.map((game) => `
            <a class="global-search-result" href="/games/${game.bgg_id}" data-nav>
              <span class="global-search-cover">
                ${game.bgg_metadata?.cover_url
                  ? `<img src="${coverSrc(game.bgg_id)}" alt="" referrerpolicy="no-referrer">`
                  : `<span>${escapeHtml(initials(game.title))}</span>`}
              </span>
              <span><strong>${escapeHtml(game.title)}</strong><small>${game.year_published || "—"} · ${game.collection?.own ? "In ludoteca" : "Nel catalogo locale"} · ${escapeHtml(personalStatusLabel(game.progress))}</small></span>
            </a>
          `).join("")}
        </section>
      ` : ""}
      ${reference.length ? `
        <section class="global-search-group">
          <h3>Catalogo BGG</h3>
          ${reference.map(referenceSearchResult).join("")}
        </section>
      ` : ""}
      ${wishlist.length ? `
        <section class="global-search-group">
          <h3>Wishlist</h3>
          ${wishlist.map((item) => {
            const target = item.bgg_id
              ? `/wishlist?focus=${encodeURIComponent(item.id)}`
              : safeExternalHref(item.target_url, "/wishlist");
            const internal = String(target).startsWith("/");
            return `
              <a class="global-search-result" href="${escapeHtml(target)}"
                 ${internal ? "data-nav" : 'target="_blank" rel="noopener noreferrer"'}>
                <span class="global-search-cover">
                  ${item.cover_url
                    ? `<img src="${escapeHtml(coverSrc(item.bgg_id, item.cover_url))}" alt="" referrerpolicy="no-referrer">`
                    : `<span>${icon("heart")}</span>`}
                </span>
                <span><strong>${escapeHtml(item.title)}</strong><small>${item.source_kind === "crowdfunding" ? "Crowdfunding" : "Wishlist BGG"}</small></span>
              </a>
            `;
          }).join("")}
        </section>
      ` : ""}
      ${lists.length ? `
        <section class="global-search-group">
          <h3>Liste</h3>
          ${lists.map((item) => `
            <a class="global-search-result is-section" href="/lists?focus=${encodeURIComponent(item.id)}" data-nav>
              <span aria-hidden="true">${icon("list")}</span>
              <span><strong>${escapeHtml(item.name)}</strong><small>${item.kind === "smart" ? "Lista dinamica" : "Lista manuale"}</small></span>
            </a>
          `).join("")}
        </section>
      ` : ""}
      ${rulebooks.length ? `
        <section class="global-search-group">
          <h3>Regolamenti</h3>
          ${rulebooks.map((item) => `
            <a class="global-search-result is-section" href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer">
              <span aria-hidden="true">${icon("book")}</span>
              <span><strong>${escapeHtml(item.game_title)}</strong><small>${escapeHtml(item.title || "Regolamento")} · ${escapeHtml(item.language || "—")}</small></span>
            </a>
          `).join("")}
        </section>
      ` : ""}
      ${crowdfunding.length ? `
        <section class="global-search-group">
          <h3>Crowdfunding</h3>
          ${crowdfunding.map((item) => {
            const target = /^https?:\/\//i.test(String(item.project_url || ""))
              ? item.project_url : "/crowdfunding";
            const external = target !== "/crowdfunding";
            return `
              <a class="global-search-result is-section" href="${escapeHtml(target)}"
                ${external ? 'target="_blank" rel="noopener noreferrer"' : "data-nav"}>
                <span aria-hidden="true">${icon("external")}</span>
                <span><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.platform || "Crowdfunding")}</small></span>
              </a>
            `;
          }).join("")}
        </section>
      ` : ""}
      ${sections.length ? `
        <section class="global-search-group">
          <h3>Sezioni</h3>
          ${sections.map((item) => `
            <a class="global-search-result is-section" href="${escapeHtml(item.url)}" data-nav>
              <span aria-hidden="true">${icon("arrow-right")}</span>
              <span><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.description)}</small></span>
            </a>
          `).join("")}
        </section>
      ` : ""}
      ${query.trim().length >= 2 ? bggRemoteSearchMarkup(query, {auto: !games.length && !reference.length && query.trim().length >= 3}) : ""}
      ${!games.length && !reference.length && !wishlist.length && !lists.length && !rulebooks.length && !crowdfunding.length && !sections.length && query.trim().length < 2
        ? '<div class="empty">Nessun risultato.</div>'
        : ""}
    `;
    bindWishlistActions(target);
    bindReferenceActions(target);
    const shownIds = new Set([...games, ...reference].map((item) => Number(item.bgg_id)));
    bindBggRemoteSearch(target, {
      render: (items) => {
        const fresh = items.filter((item) => !shownIds.has(Number(item.bgg_id)));
        return fresh.length
          ? fresh.map(referenceSearchResult).join("")
          : '<p class="muted bgg-remote-status">Su BoardGameGeek non ci sono altri titoli oltre a quelli già mostrati.</p>';
      },
      isCurrent: () => query === latestGlobalSearchQuery,
      delay: 450,
    });
  } catch (error) {
    target.innerHTML = `<div class="empty">${escapeHtml(error.message)}</div>`;
  }
}

// Ricerca su BoardGameGeek per i titoli assenti dal catalogo locale:
// automatica quando localmente non c'è nulla, su richiesta negli altri casi.
const bggRemoteRequests = new Map();

function bggRemoteSearchMarkup(query, {auto = false, heading = "Su BoardGameGeek", className = "global-search-group"} = {}) {
  return `
    <section class="${className} bgg-remote" data-bgg-remote="${escapeHtml(query)}" data-bgg-remote-auto="${auto ? "true" : "false"}">
      ${heading ? `<h3>${escapeHtml(heading)}</h3>` : ""}
      <div class="bgg-remote-body">${auto
        ? '<p class="muted bgg-remote-status">Non è nel catalogo locale: cerco su BoardGameGeek…</p>'
        : `<button class="button button-ghost bgg-remote-button" type="button">${icon("search")}<span>Non lo trovi? Cerca “${escapeHtml(query)}” su BoardGameGeek</span></button>`}</div>
    </section>`;
}

function bggRemoteSearch(query) {
  const key = query.trim().toLocaleLowerCase("it");
  if (!bggRemoteRequests.has(key)) {
    const request = api(`/api/reference/bgg-search?q=${encodeURIComponent(query.trim())}&limit=12`)
      .catch((error) => {
        bggRemoteRequests.delete(key);
        throw error;
      });
    bggRemoteRequests.set(key, request);
  }
  return bggRemoteRequests.get(key);
}

// render(items) restituisce il markup dei risultati; isCurrent() evita di scrivere risultati superati.
function bindBggRemoteSearch(root, {render, isCurrent = () => true, delay = 0} = {}) {
  root.querySelectorAll?.("[data-bgg-remote]").forEach((section) => {
    const body = section.querySelector(".bgg-remote-body");
    const query = section.dataset.bggRemote;
    const run = async () => {
      if (!isCurrent() || !section.isConnected) return;
      body.innerHTML = '<p class="muted bgg-remote-status">Cerco su BoardGameGeek…</p>';
      try {
        const payload = await bggRemoteSearch(query);
        if (!isCurrent() || !section.isConnected) return;
        const items = (payload.items || []).filter((item) => !item.owned);
        body.innerHTML = items.length
          ? render(items)
          : '<p class="muted bgg-remote-status">Nessun titolo trovato neppure su BoardGameGeek. Prova con il titolo originale o con meno parole.</p>';
        bindWishlistActions(body);
        bindReferenceActions(body);
      } catch (error) {
        if (!isCurrent() || !section.isConnected) return;
        body.innerHTML = `<p class="integration-error bgg-remote-status">${escapeHtml(error.message)}</p>`;
      }
    };
    section.querySelector(".bgg-remote-button")?.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      void run();
    });
    if (section.dataset.bggRemoteAuto === "true") window.setTimeout(() => void run(), delay);
  });
}

function referenceActionButtons(item) {
  if (item.owned) {
    return `<span class="collection-icon-button is-active" role="img" aria-label="In ludoteca" title="In ludoteca">${icon("check")}</span>`;
  }
  const key = String(item.bgg_id);
  const wishlist = wishlistEntry("bgg", key);
  const thumbnail = item.thumbnail_url || item.image_url || "";
  return `
    <button class="wishlist-heart ${wishlist ? "is-active" : ""}" type="button"
            aria-label="${wishlist ? "Rimuovi dalla wishlist" : "Aggiungi alla wishlist"}"
            title="${wishlist ? "Rimuovi dalla wishlist" : "Aggiungi alla wishlist"}"
            data-wishlist-source-kind="bgg"
            data-wishlist-source-key="${escapeHtml(key)}"
            data-wishlist-item-id="${escapeHtml(wishlist?.id || "")}"
            data-wishlist-bgg-id="${Number(item.bgg_id)}"
            data-wishlist-title="${escapeHtml(item.name)}"
            data-wishlist-year="${escapeHtml(String(item.year_published || ""))}"
            data-wishlist-cover="${escapeHtml(thumbnail)}"
            data-wishlist-target="https://boardgamegeek.com/boardgame/${Number(item.bgg_id)}">
      <span aria-hidden="true">${wishlist ? icon("heart-fill") : icon("heart")}</span>
    </button>
    <button class="collection-icon-button" type="button"
            data-reference-collection="${Number(item.bgg_id)}"
            aria-label="Aggiungi ${escapeHtml(item.name)} alla ludoteca"
            title="Aggiungi alla ludoteca">${icon("shelf")}</button>
  `;
}

function referenceSearchResult(item) {
  const details = [
    item.year_published || "—",
    item.is_expansion ? "Espansione" : null,
    item.rank ? `#${formatNumber(item.rank, 0)} BGG` : null,
    `${formatNumber(item.users_rated, 0)} voti`,
  ].filter(Boolean).join(" · ");
  return `
    <div class="global-search-result reference-result">
      <span class="global-search-cover">
        ${item.thumbnail_url
          ? `<img src="${coverSrc(item.bgg_id)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
          : `<span>${escapeHtml(initials(item.name))}</span>`}
      </span>
      <a class="reference-open" href="/bgg/${Number(item.bgg_id)}" data-nav>
        <strong>${escapeHtml(item.name)}</strong><small>${escapeHtml(details)}</small>
      </a>
      <span class="reference-result-actions">${referenceActionButtons(item)}</span>
    </div>
  `;
}

// Catalog titles outside the Ludoteca: BGG data, wishlist and collection, Italian description.
function referenceDetailGame(item) {
  const details = item.details || {};
  return referenceAsGame({
    ...item,
    players: {min: details.min_players, max: details.max_players},
    play_time: {playing: details.playing_time, min: details.min_play_time, max: details.max_play_time},
    average_weight: details.bgg_average_weight,
    recommended_age: details.bgg_recommended_age,
    best_players: details.bgg_best_players,
    recommended_players: details.bgg_recommended_players,
  });
}

function referenceDescriptionMarkup(item) {
  if (item.description) {
    return '<div class="game-description-text reference-description-text" id="referenceDescriptionText" aria-busy="true">Sto traducendo la descrizione…</div>';
  }
  const note = item.detail_error === "no_token"
    ? "Descrizione non disponibile: configura il token BGG nelle impostazioni."
    : item.detail_error
      ? "Descrizione non disponibile: BGG non ha risposto, riprova più tardi."
      : "Descrizione non disponibile.";
  return `<div class="game-description-text" id="referenceDescriptionText">${escapeHtml(note)}</div>`;
}

async function loadReferenceDescription(bggId) {
  const node = document.querySelector("#referenceDescriptionText");
  if (!node?.isConnected) return;
  try {
    const result = await api(`/api/reference/${encodeURIComponent(bggId)}/description-it/translate`, {method: "POST"});
    const text = result.translation?.translated_text;
    if (text && node.isConnected) node.textContent = text;
  } catch (error) {
    if (node.isConnected) node.textContent = `Traduzione non disponibile: ${error.message}`;
  } finally {
    node?.removeAttribute("aria-busy");
  }
}

// Titolo non posseduto: stessa testata della scheda gioco, senza le parti che richiedono il possesso.
function newReferenceMarkup(item, game, type) {
  const cover = item.image_url || item.thumbnail_url ? coverSrc(item.bgg_id) : "";
  const rank = Number(item.rank) > 0 ? `#${formatNumber(item.rank, 0)} su BGG` : "";
  return `
    ${detailBackLink("/bgg", "Torna al catalogo")}
    <section class="nu-game is-reference" data-box-host>
      ${newHeroCover(cover, item.name)}
      <header class="nu-game-head">
        <div class="nu-game-title">
          <h1>${escapeHtml(item.name)}</h1>
          <p class="nu-game-meta">${[item.year_published, type, "Non in ludoteca", rank].filter(Boolean).map((part) => `<span>${escapeHtml(part)}</span>`).join("")}</p>
        </div>
        ${newFactsMarkup(game, item.details?.player_poll)}
        <div class="nu-actions nu-labelled-actions">${referenceActionButtons(item)}</div>
      </header>
      ${newGameMore(game, game.bgg_metadata.categories, game.bgg_metadata.mechanics)}
      <div class="nu-game-panels">
        <section class="game-description-panel">
          ${referenceDescriptionMarkup(item)}
          <div class="game-description-actions">
            <button class="game-description-toggle" id="toggleDescription" type="button" aria-expanded="false" aria-controls="referenceDescriptionText" hidden>Leggi tutto</button>
          </div>
        </section>
      </div>
    </section>
  `;
}

async function renderReferenceDetail(bggId) {
  app.innerHTML = `
    ${detailBackLink("/bgg", "Torna al catalogo")}
    <section class="game-page game-page-loading ${isNewUi() ? "nu-game-loading" : ""}">
      <div class="game-summary-rail"><div class="skeleton"></div></div>
      <div class="game-main"><div class="skeleton"></div></div>
    </section>
  `;
  const requestedPath = window.location.pathname;
  try {
    const item = await api(`/api/reference/${encodeURIComponent(bggId)}`);
    if (window.location.pathname !== requestedPath) return;
    if (item.owned) {
      history.replaceState(history.state, "", `/games/${item.bgg_id}`);
      await renderDetail(Number(item.bgg_id));
      return;
    }

    const game = referenceDetailGame(item);
    const details = item.details || {};
    const type = item.is_expansion ? "Espansione" : "Gioco base";
    const cover = item.image_url || item.thumbnail_url;
    const classicMarkup = () => `
      ${detailBackLink("/bgg", "Torna al catalogo")}

      <section class="game-page game-centric-detail">
        <aside class="game-summary-rail" aria-label="Riepilogo gioco">
          <div class="game-summary-cover">
            <div class="detail-cover">
              ${cover
                ? `<img class="cover-image" src="${coverSrc(item.bgg_id)}" alt="Cover di ${escapeHtml(item.name)}" referrerpolicy="no-referrer">`
                : `<span class="cover-initials">${escapeHtml(initials(item.name))}</span>`}
              ${bggRatingBadge(game.bgg)}
            </div>
          </div>

          <div class="game-summary-card">
            <div class="game-summary-badges">
              <span class="badge">${type}</span>
              ${item.year_published ? `<span class="badge">${item.year_published}</span>` : ""}
            </div>
            <dl class="game-summary-list game-facts-primary">
              ${playerChartMarkup(game, details.player_poll)}
              <div><dt>Età ufficiale</dt><dd>${escapeHtml(ageText(game))}</dd></div>
              <div><dt>Durata</dt><dd>${escapeHtml(timeText(game))}</dd></div>
              <div><dt>Complessità</dt><dd>${game.bgg.average_weight ? `${formatNumber(game.bgg.average_weight, 2)} / 5` : "—"}</dd></div>
            </dl>
            <a class="external-link game-bgg-link"
               href="https://boardgamegeek.com/boardgame/${item.bgg_id}"
               target="_blank" rel="noopener noreferrer">Apri su BoardGameGeek ${icon("external")}</a>
          </div>
        </aside>

        <article class="game-main detail-main">
          <header class="game-header game-header-player">
            <div class="game-title-block">
              <h1>${escapeHtml(item.name)}</h1>
              <span class="game-title-meta">BGG #${item.bgg_id}</span>
            </div>
            <div class="game-primary-actions reference-page-actions">
              ${referenceActionButtons(item)}
            </div>
          </header>

          <section class="game-description-panel">
            ${referenceDescriptionMarkup(item)}
          </section>
        </article>
      </section>
    `;
    app.innerHTML = isNewUi() ? newReferenceMarkup(item, game, type) : classicMarkup();
    if (isNewUi()) setupDescriptionClamp();
    bindWishlistActions(app);
    bindReferenceActions(app);
    if (item.description) void loadReferenceDescription(item.bgg_id);
    document.title = `${item.name} · BoardGameCompanion`;
  } catch (error) {
    app.innerHTML = `
      ${detailBackLink("/bgg", "Torna al catalogo")}
      <div class="empty">Impossibile caricare il gioco: ${escapeHtml(error.message)}</div>
    `;
    showToast(error.message, true);
  }
}

function bindReferenceActions(root = document) {
  root.querySelectorAll?.("[data-reference-collection]").forEach((button) => {
    button.addEventListener("click", async (event) => {
      event.preventDefault();
      event.stopPropagation();
      button.disabled = true;
      try {
        const result = await api(`/api/reference/${encodeURIComponent(button.dataset.referenceCollection)}/collection`, {method: "POST"});
        if (window.location.pathname === `/bgg/${result.bgg_id}`) {
          history.replaceState(history.state, "", `/games/${result.bgg_id}`);
          await renderDetail(result.bgg_id);
          return;
        }
        button.classList.add("is-active");
        button.innerHTML = icon("check");
        button.setAttribute("aria-label", "In ludoteca");
        button.title = "In ludoteca";
        showToast("Aggiunto alla collezione.");
      } catch (error) {
        button.disabled = false;
        showToast(error.message, true);
      }
    });
  });
}

function setNotificationBadge(count) {
  const value = Math.max(0, Number(count) || 0);
  for (const badge of [notificationBadge, mobileNotificationBadge]) {
    if (!badge) continue;
    badge.hidden = value === 0;
    badge.textContent = value > 99 ? "99+" : String(value);
  }
}

async function refreshNotificationBadge() {
  try {
    const payload = await api("/api/notifications?unread_only=true&limit=1");
    setNotificationBadge(payload.unread_count || 0);
  } catch (_) {
    setNotificationBadge(0);
  }
}

async function openNotificationCenter() {
  if (!notificationDialog || !notificationList) return;
  openDialog(notificationDialog);
  notificationList.innerHTML = '<p class="muted">Caricamento…</p>';
  try {
    const payload = await api("/api/notifications?limit=100");
    setNotificationBadge(payload.unread_count || 0);
    const items = payload.items || [];
    notificationList.innerHTML = items.length
      ? items.map((item) => {
          const rawTarget = String(item.target_url || "");
          const internal = rawTarget.startsWith("/");
          const target = internal ? rawTarget : safeExternalHref(rawTarget);
          return `
            <a class="notification-item ${item.read ? "" : "is-unread"}"
               href="${escapeHtml(target)}"
               ${internal ? "data-nav" : 'target="_blank" rel="noopener noreferrer"'}
               data-notification-id="${escapeHtml(item.id)}">
              <span class="notification-kind" aria-hidden="true">${item.category === "expansion" ? '<svg class="icon" aria-hidden="true"><use href="/static/icons.svg#i-plus"/></svg>' : '<svg class="icon" aria-hidden="true"><use href="/static/icons.svg#i-megaphone"/></svg>'}</span>
              <span>
                <strong>${escapeHtml(item.title)}</strong>
                <small>${escapeHtml(item.body)}</small>
              </span>
            </a>
          `;
        }).join("")
      : '<div class="empty"><strong>Nessuna notifica.</strong><span>Le novità rilevanti compariranno qui.</span></div>';
    notificationList.querySelectorAll("[data-notification-id]").forEach((item) => {
      item.addEventListener("click", () => {
        void api(`/api/notifications/${encodeURIComponent(item.dataset.notificationId)}`, {
          method: "PATCH",
          headers: {"Content-Type": "application/json"},
          body: JSON.stringify({read: true}),
        }).then(() => refreshNotificationBadge()).catch(() => {});
      });
    });
  } catch (error) {
    notificationList.innerHTML = `<div class="empty">${escapeHtml(error.message)}</div>`;
  }
}

async function refreshDiagnostics() {
  if (!diagnosticsPanel) return;
  diagnosticsPanel.innerHTML = '<span class="muted">Aggiornamento diagnostica…</span>';
  try {
    const payload = await api("/api/diagnostics");
    const bgg = payload.bgg || {};
    const assistant = payload.assistant || {};
    const crowdfunding = payload.crowdfunding || {};
    const suggestions = payload.suggestions || {};
    const rulebooks = payload.rulebooks || {};
    const personal = payload.personal || {};
    const cacheLabel = (cache) => {
      if (!cache?.exists) return "Assente";
      const date = cache.updated_at
        ? new Date(cache.updated_at).toLocaleString("it-IT")
        : "data ignota";
      return `${date} · ${formatNumber(cache.bytes || 0, 0)} B`;
    };
    const statusSummary = (states = {}) => Object.entries(states)
      .map(([key, value]) => `${key}: ${value}`)
      .join(" · ") || "Nessun dato";

    diagnosticsPanel.innerHTML = `
      <div class="diagnostics-section">
        <h4>Sistema</h4>
        <dl class="diagnostics-grid">
          <div><dt>Schema DB</dt><dd>${escapeHtml(String(payload.schema_version ?? "—"))}</dd></div>
          <div><dt>BGG</dt><dd>${bgg.configured ? "Configurato" : "Non configurato"}</dd></div>
          <div><dt>Sync collezione</dt><dd>${bgg.collection_sync_configured ? "Configurata" : "Non configurata"}</dd></div>
          <div><dt>Ultima sync BGG</dt><dd>${escapeHtml(bgg.last_success_at || "Mai")}</dd></div>
          <div class="diagnostics-wide"><dt>Ultimo errore BGG</dt><dd>${escapeHtml(bgg.last_error || "Nessuno")}</dd></div>
        </dl>
      </div>
      <div class="diagnostics-section">
        <h4>Assistente e indicizzazione</h4>
        <dl class="diagnostics-grid">
          <div><dt>Generazione</dt><dd>${escapeHtml((assistant.generation_order || []).join(" → ") || "—")}</dd></div>
          <div><dt>Embedding</dt><dd>${escapeHtml((assistant.embedding_order || []).join(" → ") || "—")}</dd></div>
          <div><dt>YouTube</dt><dd>${assistant.youtube_configured ? "Configurato" : "Non configurato"}</dd></div>
          <div><dt>Job documenti</dt><dd>${escapeHtml(statusSummary(rulebooks.indexing))}</dd></div>
          <div class="diagnostics-wide"><dt>Discovery regolamenti</dt><dd>${escapeHtml(statusSummary(rulebooks.discovery))}</dd></div>
        </dl>
      </div>
      <div class="diagnostics-section">
        <h4>Cache e provider</h4>
        <dl class="diagnostics-grid">
          <div><dt>Suggerimenti</dt><dd>${escapeHtml(cacheLabel(suggestions.cache))}</dd></div>
          <div><dt>Editoriale suggerimenti</dt><dd>${escapeHtml(cacheLabel(suggestions.editorial_cache))}</dd></div>
          <div><dt>Crowdfunding</dt><dd>${escapeHtml(cacheLabel(crowdfunding.cache))}</dd></div>
          <div><dt>Kickstarter</dt><dd>${crowdfunding.kickstarter_configured ? "Configurato" : "Non configurato"}</dd></div>
        </dl>
      </div>
      <div class="diagnostics-section">
        <h4>Stato personale</h4>
        <dl class="diagnostics-grid">
          <div><dt>Liste</dt><dd>${formatNumber(personal.list_count || 0, 0)}</dd></div>
          <div><dt>Wishlist</dt><dd>${formatNumber(personal.wishlist_count || 0, 0)}</dd></div>
          <div><dt>Notifiche</dt><dd>${formatNumber(personal.notifications_total || 0, 0)}</dd></div>
          <div><dt>Non lette</dt><dd>${formatNumber(personal.notifications_unread || 0, 0)}</dd></div>
          <div><dt>Scan espansioni</dt><dd>${formatNumber(personal.expansion_scans || 0, 0)}</dd></div>
          <div><dt>Baseline espansioni</dt><dd>${formatNumber(personal.expansion_baselines || 0, 0)}</dd></div>
          <div><dt>Errori scan espansioni</dt><dd>${formatNumber(personal.expansion_scan_errors || 0, 0)}</dd></div>
        </dl>
      </div>
    `;
  } catch (error) {
    diagnosticsPanel.innerHTML = `<div class="empty">${escapeHtml(error.message)}</div>`;
  }
}

function resetImportDialog() {
  importForm.reset();
  fileName.textContent = "Nessun file selezionato";
  importResult.hidden = true;
  importResult.textContent = "";
  submitImport.disabled = false;
  submitImport.textContent = "Importa";
  cancelImport.disabled = false;
  closeImport.disabled = false;
  importInProgress = false;
}

function setImportBusy(busy) {
  importInProgress = busy;
  submitImport.disabled = busy;
  submitImport.textContent = busy ? "Importazione…" : "Importa";
  cancelImport.disabled = busy;
  closeImport.disabled = busy;
}

function closeImportDialog() {
  if (!importInProgress && importDialog.open) {
    importDialog.close();
  }
}

function setSettingsBusy(busy) {
  settingsBusy = busy;
  for (const control of [
    closeSettings,
    cancelSettings,
    ...sectionSaveButtons,
    saveTestSettings,
    verifyApifyToken,
  ]) {
    if (control) control.disabled = busy;
  }
  if (bggSyncSettingsNow) {
    bggSyncSettingsNow.disabled =
      busy || !currentBggSettings?.collection_sync_configured;
  }
  for (const button of sectionSaveButtons) button.disabled = busy || button.dataset.loaded !== "true";
}

function closeSettingsDialog() {
  if (!settingsBusy && settingsDialog.open) {
    settingsDialog.close();
  }
}

function setSettingsTab(name = "general") {
  activateSettingsTab({
    name,
    tabs: settingsTabs,
    panels: settingsPanels,
    onDiagnostics: () => void refreshDiagnostics(),
    onRulebooks: () => {
      void refreshRulebookCoverage();
      void refreshItalianRulebooks();
    },
  });
}

function rulebookSearchText(item) {
  if (!item.last_search_at) return "Mai cercato";
  const date = new Date(item.last_search_at).toLocaleDateString("it-IT", {day: "numeric", month: "short"});
  return `Ultima ricerca ${date}`;
}

async function refreshRulebookCoverage() {
  const list = document.querySelector("#rulebookMissingList");
  const stats = document.querySelector("#rulebookCoverageStats");
  const bulk = document.querySelector("#rulebookSearchMissing");
  if (!list || !stats) return;
  try {
    const data = await api("/api/rulebooks/missing");
    const missing = data.missing || [];
    stats.innerHTML = `
      <span><strong>${formatNumber(data.with_rulebook, 0)}</strong> su ${formatNumber(data.owned, 0)} con regolamento</span>
      <span><strong>${formatNumber(missing.length, 0)}</strong> da cercare</span>
      <span><strong>${formatNumber((data.resolved_elsewhere || []).length, 0)}</strong> con regole nei componenti</span>
      <a href="/reviews" data-nav class="${data.pending_reviews ? "has-pending" : ""}"><strong>${formatNumber(data.pending_reviews, 0)}</strong> fonti da verificare ${icon("arrow-right")}</a>
    `;
    list.innerHTML = missing.length
      ? missing.map((item) => `
          <li class="rulebook-missing-item" data-rulebook-missing="${item.bgg_id}">
            <img src="${coverSrc(item.bgg_id)}" alt="" loading="lazy" referrerpolicy="no-referrer">
            <span class="rulebook-missing-copy">
              <a href="/games/${item.bgg_id}" data-nav>${escapeHtml(item.title)}</a>
              <small>${escapeHtml([item.expansion ? "Espansione" : "", rulebookSearchText(item), item.pending_reviews ? `${item.pending_reviews} da verificare` : ""].filter(Boolean).join(" · "))}</small>
            </span>
            <button class="button button-ghost" type="button" data-rulebook-search="${item.bgg_id}">${icon("search")}<span>Cerca</span></button>
          </li>`).join("")
      : '<li class="muted">Tutti i giochi posseduti hanno un regolamento.</li>';
    if (bulk) {
      bulk.disabled = !missing.length;
      bulk.textContent = `Cerca ora (${Math.min(5, missing.length)} ${Math.min(5, missing.length) === 1 ? "gioco" : "giochi"})`;
      bulk.onclick = () => void searchMissingRulebooks(
        // Never searched first, then the oldest searches.
        [...missing].sort((a, b) => String(a.last_search_at || "").localeCompare(String(b.last_search_at || ""))).slice(0, 5),
      );
    }
    // Opening a game or the review queue leaves the settings dialog.
    document.querySelectorAll("#rulebookCoverage a[data-nav]").forEach((link) => {
      link.addEventListener("click", () => closeSettingsDialog());
    });
    list.querySelectorAll("[data-rulebook-search]").forEach((button) => {
      button.addEventListener("click", () => {
        const item = missing.find((entry) => String(entry.bgg_id) === button.dataset.rulebookSearch);
        if (item) void searchMissingRulebooks([item]);
      });
    });
  } catch (error) {
    list.innerHTML = `<li class="integration-error">${escapeHtml(error.message)}</li>`;
  }
}

// Giochi con regolamenti solo in altre lingue: ricerca mirata del regolamento italiano.
const LANGUAGE_NAMES = {en: "inglese", fr: "francese", de: "tedesco", es: "spagnolo", nl: "olandese", pl: "polacco", un: "lingua non indicata"};
let italianRulebookSearch = null;

function italianRulebookMeta(item) {
  const languages = (item.languages || []).map((code) => LANGUAGE_NAMES[code] || code).join(", ");
  const searched = item.last_italian_search_at
    ? `cercato in italiano il ${new Date(item.last_italian_search_at).toLocaleDateString("it-IT", {day: "numeric", month: "short"})}`
    : "mai cercato in italiano";
  return [item.expansion ? "Espansione" : "", languages ? `Solo ${languages}` : "", searched,
    item.pending_italian ? `${item.pending_italian} in italiano da verificare` : ""].filter(Boolean).join(" · ");
}

async function refreshItalianRulebooks() {
  const list = document.querySelector("#rulebookItalianList");
  const all = document.querySelector("#rulebookItalianSearchAll");
  if (!list) return;
  try {
    const data = await api("/api/rulebooks/without-italian");
    const items = data.items || [];
    list.innerHTML = items.length
      ? items.map((item) => `
          <li class="rulebook-missing-item" data-rulebook-italian="${item.bgg_id}">
            <img src="${coverSrc(item.bgg_id)}" alt="" loading="lazy" referrerpolicy="no-referrer">
            <span class="rulebook-missing-copy">
              <a href="/games/${item.bgg_id}" data-nav>${escapeHtml(item.italian_title || item.title)}</a>
              <small>${escapeHtml(italianRulebookMeta(item))}</small>
            </span>
            <button class="button button-ghost" type="button" data-rulebook-italian-search="${item.bgg_id}">${icon("search")}<span>Cerca IT</span></button>
          </li>`).join("")
      : '<li class="muted">Ogni gioco con regolamento ne ha uno in italiano.</li>';
    list.querySelectorAll("a[data-nav]").forEach((link) => link.addEventListener("click", () => closeSettingsDialog()));
    list.querySelectorAll("[data-rulebook-italian-search]").forEach((button) => {
      button.addEventListener("click", () => {
        const item = items.find((entry) => String(entry.bgg_id) === button.dataset.rulebookItalianSearch);
        if (item) void searchItalianRulebooks([item]);
      });
    });
    if (all && !italianRulebookSearch) {
      // Prima i giochi mai cercati, poi le ricerche più vecchie; al massimo 10 per giro.
      const queue = [...items]
        .filter((item) => !item.pending_italian)
        .sort((a, b) => String(a.last_italian_search_at || "").localeCompare(String(b.last_italian_search_at || "")))
        .slice(0, 10);
      all.disabled = !queue.length;
      all.textContent = queue.length ? `Cerca in italiano (${queue.length})` : "Cerca in italiano";
      all.onclick = () => void searchItalianRulebooks(queue);
    }
  } catch (error) {
    list.innerHTML = `<li class="integration-error">${escapeHtml(error.message)}</li>`;
  }
}

async function searchItalianRulebooks(items) {
  const all = document.querySelector("#rulebookItalianSearchAll");
  if (italianRulebookSearch) return;
  italianRulebookSearch = {stop: false};
  if (all) {
    all.disabled = false;
    all.onclick = () => {
      if (italianRulebookSearch) italianRulebookSearch.stop = true;
      all.disabled = true;
      all.textContent = "Interrompo…";
    };
  }
  let found = 0;
  try {
    for (const [index, item] of items.entries()) {
      if (italianRulebookSearch.stop) break;
      const row = document.querySelector(`[data-rulebook-italian="${item.bgg_id}"]`);
      const button = row?.querySelector("[data-rulebook-italian-search]");
      if (button) {
        button.disabled = true;
        button.querySelector("span").textContent = "Cerco…";
      }
      if (all && items.length > 1) all.textContent = `Ferma (${index + 1} di ${items.length})`;
      try {
        const result = await api(`/api/games/${item.bgg_id}/rulebook-italian-search`, {method: "POST"});
        const count = Number(result.candidates_found || 0);
        const downloaded = (result.acquisition || []).some((run) => run.outcome === "created" || run.outcome === "unchanged");
        found += count ? 1 : 0;
        if (row) row.querySelector("small").textContent = downloaded
          ? "Regolamento italiano ufficiale scaricato"
          : count
          ? `${count} ${count === 1 ? "fonte italiana trovata" : "fonti italiane trovate"} · da verificare`
          : "Nessun regolamento italiano trovato";
      } catch (error) {
        showToast(`${item.title}: ${error.message}`, true);
        if (/configurat/i.test(error.message)) break;
      }
    }
  } finally {
    italianRulebookSearch = null;
  }
  showToast(found
    ? `Regolamenti italiani trovati per ${found} ${found === 1 ? "gioco" : "giochi"}: gli ufficiali verificati si scaricano da soli, gli altri sono in Fonti da verificare.`
    : "Nessun regolamento italiano trovato.");
  await refreshItalianRulebooks();
}

async function searchMissingRulebooks(items) {
  const bulk = document.querySelector("#rulebookSearchMissing");
  if (bulk) bulk.disabled = true;
  let found = 0;
  for (const [index, item] of items.entries()) {
    const row = document.querySelector(`[data-rulebook-missing="${item.bgg_id}"]`);
    const button = row?.querySelector("[data-rulebook-search]");
    if (button) {
      button.disabled = true;
      button.querySelector("span").textContent = "Cerco…";
    }
    if (bulk) bulk.textContent = `Ricerca ${index + 1} di ${items.length}…`;
    try {
      const result = await api(`/api/games/${item.bgg_id}/rulebook-discovery/run`, {method: "POST"});
      found += Number(result.candidates_found || 0) > 0 ? 1 : 0;
    } catch (error) {
      showToast(`${item.title}: ${error.message}`, true);
    }
  }
  showToast(found
    ? `Fonti trovate per ${found} ${found === 1 ? "gioco" : "giochi"}: le ufficiali verificate si scaricano da sole, le altre sono in Fonti da verificare.`
    : "Nessuna nuova fonte trovata.");
  await refreshRulebookCoverage();
}

function applyBggSettingsToForm(data) {
  currentBggSettings = data;
  bggUsername.value = data.username || "";
  bggApplicationToken.value = "";
  bggClearToken.checked = false;

  const usernameOverridden = Boolean(data.overrides?.username);
  bggUsername.disabled = usernameOverridden;

  const overridden = Boolean(data.overrides?.application_token);
  bggApplicationToken.disabled = overridden;
  bggClearToken.disabled = overridden;

  if (overridden) {
    bggTokenHint.textContent =
      "Token configurato tramite BGC_BGG_APPLICATION_TOKEN. L'override runtime ha precedenza.";
    clearTokenRow.hidden = true;
  } else if (data.stored_application_token_configured) {
    bggTokenHint.textContent =
      "Token BGG configurato. Lascia vuoto per mantenerlo invariato.";
    clearTokenRow.hidden = false;
  } else {
    bggTokenHint.textContent =
      "Nessun Application Token BGG configurato.";
    clearTokenRow.hidden = true;
  }
}

function applyYoutubeSettingsToForm(data) {
  currentYoutubeSettings = data;
  youtubeApiKey.value = "";
  youtubeClearApiKey.checked = false;
  const overridden = Boolean(data.overrides?.api_key);
  youtubeApiKey.disabled = overridden;
  youtubeClearApiKey.disabled = overridden;
  if (overridden) {
    youtubeApiKeyHint.textContent =
      "Chiave configurata tramite BGC_YOUTUBE_API_KEY. L'override runtime ha precedenza.";
    clearYoutubeApiKeyRow.hidden = true;
  } else if (data.stored_api_key_configured) {
    youtubeApiKeyHint.textContent =
      "YouTube Data API key configurata. Lascia vuoto per mantenerla invariata.";
    clearYoutubeApiKeyRow.hidden = false;
  } else {
    youtubeApiKeyHint.textContent =
      "Nessuna YouTube Data API key configurata.";
    clearYoutubeApiKeyRow.hidden = true;
  }
}

function applyCrowdfundingSettingsToForm(data) {
  currentCrowdfundingSettings = data;
  apifyToken.value = "";
  apifyClearToken.checked = false;

  const overridden = Boolean(data.overrides?.apify_token);
  apifyToken.disabled = overridden;
  apifyClearToken.disabled = overridden;
  verifyApifyToken.disabled = settingsBusy;

  if (overridden) {
    apifyTokenHint.textContent =
      "Token configurato tramite BGC_APIFY_TOKEN. L'override runtime ha precedenza.";
    clearApifyTokenRow.hidden = true;
  } else if (data.stored_apify_token_configured) {
    apifyTokenHint.textContent =
      "Token Apify configurato. Lascia vuoto per mantenerlo invariato.";
    clearApifyTokenRow.hidden = false;
  } else {
    apifyTokenHint.textContent =
      "Nessun token Apify configurato. Crea un token dedicato in Apify Console → Settings → API & Integrations.";
    clearApifyTokenRow.hidden = true;
  }
  apifyProviderState.textContent = data.configured ? "Configurato" : "Configura";
}


async function saveCrowdfundingSettings() {
  const payload = {
    apify_token:
      apifyToken.disabled || apifyClearToken.checked || !apifyToken.value.trim()
        ? null
        : apifyToken.value.trim(),
    clear_apify_token:
      !apifyClearToken.disabled && apifyClearToken.checked,
  };
  const saved = await api("/api/settings/crowdfunding", {
    method: "PUT",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify(payload),
  });
  applyCrowdfundingSettingsToForm(saved);
  return saved;
}


function formatBggSyncTime(value) {
  if (!value) return "mai";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "mai";
  return date.toLocaleString("it-IT", {dateStyle: "short", timeStyle: "short"});
}

function renderBggSyncSettingsStatus(data) {
  if (!bggSyncSettingsStatus || !bggSyncSettingsNow) return;
  bggSyncSettingsNow.disabled = settingsBusy || !data?.configured;
  if (!data?.configured) {
    bggSyncSettingsStatus.textContent =
      "Configura username e token BGG per abilitare la sincronizzazione automatica.";
    return;
  }
  const everyHours = Math.round((data.interval_seconds || 21600) / 3600);
  const last = formatBggSyncTime(data.last_success_at);
  bggSyncSettingsStatus.textContent = data.last_error
    ? `Ultimo tentativo con errore · ${String(data.last_error).slice(0, 160)}`
    : `Automatica ogni ${everyHours} h · ultima riuscita: ${last}`;
}

async function runManualBggSync() {
  if (!bggSyncSettingsNow || bggSyncSettingsNow.disabled) return;
  const original = bggSyncSettingsNow.textContent;
  bggSyncSettingsNow.disabled = true;
  bggSyncSettingsNow.textContent = "Sincronizzazione…";
  try {
    const result = await api("/api/bgg-collection-sync/run", {method: "POST"});
    renderBggSyncSettingsStatus(result);
    const summary = result.result;
    if (summary) {
      showToast(
        `BGG sincronizzato: ${summary.created_count} nuovi, ${summary.updated_count} aggiornati.`,
      );
    } else {
      showToast("Sincronizzazione BGG già in corso.");
    }
    if (window.location.pathname === "/") {
      const stats = await api("/api/catalog/stats");
      renderStats(stats);
      state.offset = 0;
      await refreshCatalog();
    }
  } catch (error) {
    showToast(error.message, true);
  } finally {
    bggSyncSettingsNow.textContent = original;
    try {
      renderBggSyncSettingsStatus(await api("/api/bgg-collection-sync"));
    } catch (_) {
      bggSyncSettingsNow.disabled = false;
    }
  }
}

function applyRagSettingsToForm(data) {
  currentRagSettings = data;
  const providers = data.providers || {};
  const ollama = providers.ollama || {};
  const lmstudio = providers.lmstudio || {};
  const gemini = providers.gemini || {};

  renderProviderPriority(ragEmbeddingOrder, ["lmstudio", "ollama", "gemini"], data.embedding_provider_order);
  renderProviderPriority(ragGenerationOrder, ["deepseek", "groq", "lmstudio", "ollama", "gemini"], data.generation_provider_order);
  applyCloudProviderSettings(data);
  ollamaUrl.value = ollama.url || "";
  ollamaEmbeddingModel.value = ollama.embedding_model || "";
  ollamaGenerationModel.value = ollama.generation_model || "";
  lmstudioUrl.value = lmstudio.url || "";
  lmstudioEmbeddingModel.value = lmstudio.embedding_model || "";
  lmstudioGenerationModel.value = lmstudio.generation_model || "";
  lmstudioGenerationTimeout.value = lmstudio.generation_timeout_seconds ?? 300;
  lmstudioGenerationMaxTokens.value = lmstudio.generation_max_tokens ?? 512;
  lmstudioDisableThinking.checked = lmstudio.generation_disable_thinking !== false;
  lmstudioWolEnabled.checked = lmstudio.wol_enabled !== false;
  lmstudioWolMac.value = lmstudio.wol_mac || "";
  lmstudioWolBroadcast.value = lmstudio.wol_broadcast || "192.168.1.255";
  lmstudioWolPort.value = lmstudio.wol_port ?? 9;
  lmstudioApiKey.value = "";
  lmstudioClearApiKey.checked = false;
  clearLmstudioApiKeyRow.hidden = lmstudio.api_key_source !== "stored";
  lmstudioApiKeyHint.textContent = lmstudio.api_key_configured
    ? `API key configurata (${lmstudio.api_key_source || "runtime"}). Lascia vuoto per mantenerla invariata.`
    : "Nessuna API key LM Studio configurata.";

  geminiUrl.value = gemini.url || "";
  geminiEmbeddingModel.value = gemini.embedding_model || "";
  geminiGenerationModel.value = gemini.generation_model || "";
  geminiApiKey.value = "";
  geminiClearApiKey.checked = false;
  clearGeminiApiKeyRow.hidden = gemini.api_key_source !== "stored";
  geminiApiKeyHint.textContent = gemini.api_key_configured
    ? `API key configurata (${gemini.api_key_source || "runtime"}). Lascia vuoto per mantenerla invariata.`
    : "Nessuna Gemini API key configurata.";
}


function renderReferenceStatus(status) {
  if (!referenceStatus) return;
  const value = status.settings || {};
  referenceMinVotes.value = value.min_votes ?? 100;
  referenceIncludeExpansions.checked = value.include_expansions !== false;
  referenceMinWishing.value = value.min_wishing ?? 50;
  referenceDailyBudget.value = value.daily_budget ?? 1500;
  referenceCrowdfundingGrace.value = value.crowdfunding_grace_days ?? 540;
  const last = status.last_dump_import;
  const when = last?.imported_at ? formatBggSyncTime(last.imported_at) : "mai";
  const worker = status.worker || {};
  const sync = worker.last_error
    ? `aggiornamento API interrotto${worker.last_run ? ` (${formatBggSyncTime(worker.last_run)}, ${formatNumber(worker.budget_used || 0, 0)}/${formatNumber(worker.daily_budget || 0, 0)} richieste oggi)` : ""}: ${String(worker.last_error).slice(0, 120)}`
    : worker.last_run
      ? `aggiornamento API: ${formatBggSyncTime(worker.last_run)} · ${formatNumber(worker.budget_used || 0, 0)}/${formatNumber(worker.daily_budget || 0, 0)} richieste oggi`
      : "aggiornamento API: mai eseguito (richiede il token BGG)";
  const campaigns = worker.crowdfunding_matched
    ? ` · ${formatNumber(worker.crowdfunding_matched, 0)} campagne abbinate`
    : "";
  referenceStatus.textContent =
    `${formatNumber(status.visible, 0)} titoli visibili su ${formatNumber(status.total, 0)} · ultimo import: ${when} · ${sync}${campaigns}`;
}

function readIntegerField(input, label) {
  const value = Number.parseInt(input.value, 10);
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${label} deve essere un numero intero ≥ 0.`);
  }
  return value;
}

async function saveReferenceSettings() {
  await api("/api/reference/settings", {
    method: "PUT",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({
      min_votes: readIntegerField(referenceMinVotes, "I voti minimi"),
      include_expansions: referenceIncludeExpansions.checked,
      min_wishing: readIntegerField(referenceMinWishing, "Il wishing minimo"),
      daily_budget: readIntegerField(referenceDailyBudget, "Le richieste al giorno"),
      crowdfunding_grace_days: readIntegerField(referenceCrowdfundingGrace, "I giorni dopo la campagna"),
    }),
  });
  api("/api/reference/status").then(renderReferenceStatus).catch(() => {});
}

const settingsSections = {
  bgg: ["/api/settings/bgg", applyBggSettingsToForm, saveBggSection],
  youtube: ["/api/settings/youtube", applyYoutubeSettingsToForm, saveYoutubeSection],
  rag: ["/api/settings/rag", applyRagSettingsToForm, saveRagSection],
  reference: ["/api/reference/status", renderReferenceStatus, saveReferenceSettings],
  crowdfunding: ["/api/settings/crowdfunding", applyCrowdfundingSettingsToForm, saveCrowdfundingSettings],
};

const settingsFieldScopes = {
  bgg: "#bggSettings .settings-grid",
  youtube: "#youtubeSettings .settings-grid",
  reference: "#referenceSettings .settings-grid",
  crowdfunding: "#apifySettings .settings-grid",
  rag: '[data-settings-panel="providers"] .settings-core-card, [data-settings-panel="providers"] .settings-provider-stack',
};
const settingsLoadingFields = new Map();

function lockSettingsFields(name) {
  const sections = Array.from(settingsForm.querySelectorAll(settingsFieldScopes[name]));
  const controls = sections.flatMap((section) =>
    Array.from(section.querySelectorAll("input:enabled, select:enabled, textarea:enabled, button:enabled")));
  for (const section of sections) section.setAttribute("aria-busy", "true");
  for (const control of controls) control.disabled = true;
  settingsLoadingFields.set(name, {sections, controls});
}

function unlockSettingsFields(name) {
  const pending = settingsLoadingFields.get(name);
  if (!pending) return;
  for (const section of pending.sections) section.removeAttribute("aria-busy");
  for (const control of pending.controls) control.disabled = false;
  settingsLoadingFields.delete(name);
}

function settingsSectionStatus(name, message = "", failed = false) {
  const status = settingsForm.querySelector(`[data-settings-status="${name}"]`);
  status.textContent = message;
  status.classList.toggle("integration-error", failed);
}

async function openSettingsDialog(initialTab = "general") {
  settingsCollapseExpansions.checked = Boolean(state.collapseExpansions);
  settingsClassicUi.checked = !isNewUi();
  settingsDialog.querySelectorAll(".settings-provider").forEach((section) => { section.open = false; });
  sectionSaveButtons.forEach((button) => {
    button.dataset.loaded = "false";
    lockSettingsFields(button.dataset.saveSettings);
    settingsSectionStatus(button.dataset.saveSettings, "Caricamento…");
  });
  setSettingsTab(initialTab);
  setSettingsBusy(false);
  settingsDialog.showModal();
  const instance = {};
  settingsLoadInstance = instance;
  await Promise.all([
    ...sectionSaveButtons.map(async (button) => {
      const name = button.dataset.saveSettings;
      const [url, apply] = settingsSections[name];
      try {
        const data = await api(url);
        if (settingsLoadInstance !== instance) return;
        unlockSettingsFields(name);
        apply(data);
        button.dataset.loaded = "true";
        button.disabled = settingsBusy;
        settingsSectionStatus(name);
      } catch (error) {
        if (settingsLoadInstance === instance) {
          unlockSettingsFields(name);
          settingsSectionStatus(name, `Caricamento fallito. Riapri le impostazioni per riprovare. ${error.message}`, true);
        }
      }
    }),
    api("/api/bgg-collection-sync").then((status) => {
      if (settingsLoadInstance === instance) renderBggSyncSettingsStatus(status);
    }).catch(() => {}),
  ]);
}

let settingsLoadInstance;

async function persistSettingsSection(button) {
  if (settingsBusy || button.dataset.loaded !== "true") return;
  const name = button.dataset.saveSettings;
  const save = settingsSections[name][2];
  setSettingsBusy(true);
  settingsSectionStatus(name, "Salvataggio…");
  const verification = settingsForm.querySelector(`[data-verification-status="${name}"]`);
  if (verification) verification.textContent = "";
  try {
    await save();
    settingsSectionStatus(name, "Salvato.");
  } catch (error) {
    settingsSectionStatus(name, `Salvataggio fallito: ${error.message}`, true);
  } finally {
    setSettingsBusy(false);
  }
}

async function saveRagSection() {
    const ragPayload = {
      embedding_provider_order: readProviderPriority(ragEmbeddingOrder),
      generation_provider_order: readProviderPriority(ragGenerationOrder),
      ...cloudProviderPayload(),
      ollama_url: ollamaUrl.value.trim() || null,
      ollama_embedding_model: ollamaEmbeddingModel.value.trim() || null,
      ollama_generation_model: ollamaGenerationModel.value.trim() || null,
      lmstudio_url: lmstudioUrl.value.trim() || null,
      lmstudio_api_key:
        lmstudioClearApiKey.checked || !lmstudioApiKey.value.trim()
          ? null
          : lmstudioApiKey.value.trim(),
      clear_lmstudio_api_key: lmstudioClearApiKey.checked,
      lmstudio_embedding_model: lmstudioEmbeddingModel.value.trim() || null,
      lmstudio_generation_model: lmstudioGenerationModel.value.trim() || null,
      lmstudio_generation_timeout_seconds: Number(lmstudioGenerationTimeout.value || 300),
      lmstudio_generation_max_tokens: Number(lmstudioGenerationMaxTokens.value || 512),
      lmstudio_generation_disable_thinking: lmstudioDisableThinking.checked,
      lmstudio_wol_enabled: lmstudioWolEnabled.checked,
      lmstudio_wol_mac: lmstudioWolMac.value.trim() || "",
      lmstudio_wol_broadcast: lmstudioWolBroadcast.value.trim() || "192.168.1.255",
      lmstudio_wol_port: Number(lmstudioWolPort.value || 9),
      gemini_url: geminiUrl.value.trim() || null,
      gemini_api_key:
        geminiClearApiKey.checked || !geminiApiKey.value.trim()
          ? null
          : geminiApiKey.value.trim(),
      clear_gemini_api_key: geminiClearApiKey.checked,
      gemini_embedding_model: geminiEmbeddingModel.value.trim() || null,
      gemini_generation_model: geminiGenerationModel.value.trim() || null,
    };
    const savedRag = await api("/api/settings/rag", {
      method: "PUT",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify(ragPayload),
    });
    applyRagSettingsToForm(savedRag);
}

async function saveBggSection() {
    const bggPayload = {
      username: bggUsername.disabled ? currentBggSettings?.username || null : bggUsername.value.trim() || null,
      application_token:
        bggApplicationToken.disabled || !bggApplicationToken.value.trim()
          ? null
          : bggApplicationToken.value.trim(),
      clear_application_token:
        !bggClearToken.disabled && bggClearToken.checked,
    };
    const savedBgg = await api("/api/settings/bgg", {
      method: "PUT",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify(bggPayload),
    });
    applyBggSettingsToForm(savedBgg);
  api("/api/bgg-collection-sync").then(renderBggSyncSettingsStatus).catch(() => {});
}

async function saveYoutubeSection() {
    const youtubePayload = {
      api_key:
        youtubeClearApiKey.checked || !youtubeApiKey.value.trim()
          ? null
          : youtubeApiKey.value.trim(),
      clear_api_key: youtubeClearApiKey.checked,
    };
    const savedYoutube = await api("/api/settings/youtube", {
      method: "PUT",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify(youtubePayload),
    });
    applyYoutubeSettingsToForm(savedYoutube);
}

async function verifySavedSettings(name) {
  if (settingsBusy) return;
  setSettingsBusy(true);
  const status = settingsForm.querySelector(`[data-verification-status="${name}"]`);
  status.textContent = "Verifica delle credenziali salvate…";
  try {
    const data = await api(`/api/settings/${name}/verify`, {method: "POST"});
    status.textContent = name === "bgg" && !data.verified
      ? (data.reason === "catalog_empty" ? "Importa un gioco per verificare XML API2." : "Credenziali da configurare.")
      : "Credenziali salvate verificate.";
  } catch (error) {
    status.textContent = `Verifica fallita: ${error.message}`;
  } finally {
    setSettingsBusy(false);
  }
}

function setDocumentBusy(busy) {
  documentBusy = busy;
  for (const control of documentForm.querySelectorAll("input, select, button")) {
    control.disabled = busy;
  }
  saveDocument.textContent = busy ? "Caricamento…" : "Carica PDF";
}

function resetDocumentDialog() {
  documentForm.reset();
  documentLanguage.value = "it";
  documentFileName.textContent = "Nessun file selezionato";
  documentResult.hidden = true;
  documentResult.textContent = "";
  documentBggId = null;
  setDocumentBusy(false);
}

function openDocumentDialog(bggId, title) {
  resetDocumentDialog();
  documentBggId = bggId;
  documentDialogSubtitle.textContent = title || `BGG #${bggId}`;
  documentDialog.showModal();
}

function closeDocumentDialog() {
  if (!documentBusy && documentDialog.open) {
    documentDialog.close();
  }
}

async function saveDocumentUpload(event) {
  event.preventDefault();
  const file = documentFile.files?.[0];
  const bggId = documentBggId;
  if (!file || !bggId || documentBusy) return;

  setDocumentBusy(true);
  documentResult.hidden = true;
  documentResult.textContent = "";

  const formData = new FormData();
  formData.append("file", file);
  formData.append("document_type", documentType.value);
  formData.append("language", documentLanguage.value.trim() || "und");
  if (documentTitle.value.trim()) formData.append("title", documentTitle.value.trim());
  if (documentVersion.value.trim()) formData.append("version_label", documentVersion.value.trim());
  if (documentEdition.value.trim()) formData.append("edition", documentEdition.value.trim());
  if (documentSourceUrl.value.trim()) formData.append("source_url", documentSourceUrl.value.trim());
  formData.append("is_official", String(documentOfficial.checked));

  try {
    const result = await api(`/api/games/${encodeURIComponent(bggId)}/documents`, {
      method: "POST",
      body: formData,
    });
    const created = result.created === true;
    documentDialog.close();
    showToast(created ? "Documento caricato. Preparazione dell’assistente avviata." : "Documento già presente. Assistente verificato.");
    if (window.location.pathname === `/games/${bggId}`) {
      await renderDetail(bggId);
    }
  } catch (error) {
    documentResult.hidden = false;
    documentResult.textContent = error.message;
  } finally {
    setDocumentBusy(false);
  }
}

const SCANNER_NATIVE_FORMATS = ["ean_13", "ean_8", "upc_a", "upc_e"];

function scannerCameraUsable() {
  return Boolean(window.isSecureContext && navigator.mediaDevices?.getUserMedia);
}

function scannerVideoConstraints() {
  return {
    facingMode: {ideal: "environment"},
    width: {ideal: 1280},
    height: {ideal: 720},
  };
}

async function applyScannerFocus(stream) {
  const track = stream?.getVideoTracks?.()[0];
  if (!track?.getCapabilities || !track?.applyConstraints) return;
  try {
    const capabilities = track.getCapabilities();
    if (Array.isArray(capabilities.focusMode) && capabilities.focusMode.includes("continuous")) {
      await track.applyConstraints({advanced: [{focusMode: "continuous"}]});
    }
  } catch (_) {
    // Autofocus constraints are an optional enhancement, never a scan blocker.
  }
}

function stopScannerCamera() {
  scannerStartId += 1;
  if (scannerFrameHandle) {
    cancelAnimationFrame(scannerFrameHandle);
    scannerFrameHandle = null;
  }
  if (scannerFallbackControls) {
    try {
      void scannerFallbackControls.stop();
    } catch (_) {
      // Continue with direct track cleanup below.
    }
    scannerFallbackControls = null;
  }
  if (scannerStream) {
    for (const track of scannerStream.getTracks()) track.stop();
    scannerStream = null;
  }
  scannerDetector = null;
  scannerBackend = null;
  scannerVideo.srcObject = null;
  if (toggleCamera) toggleCamera.textContent = "Avvia fotocamera";
}

function acceptScannerDetection(rawValue) {
  const code = String(rawValue || "").trim();
  if (!code || scannerDetectionLocked || !scannerDialog.open) return;
  scannerDetectionLocked = true;
  scannerBarcode.value = code;
  stopScannerCamera();
  cameraHint.textContent = "Codice letto. Ricerca in corso…";
  void lookupScannerBarcode(code);
}

async function createNativeScannerDetector() {
  if (typeof window.BarcodeDetector !== "function") return null;
  try {
    let formats = SCANNER_NATIVE_FORMATS;
    if (typeof window.BarcodeDetector.getSupportedFormats === "function") {
      const supported = await window.BarcodeDetector.getSupportedFormats();
      formats = SCANNER_NATIVE_FORMATS.filter((format) => supported.includes(format));
      if (!formats.length) return null;
    }
    return new window.BarcodeDetector({formats});
  } catch (_) {
    return null;
  }
}

function configureZxingFormats(reader) {
  const formats = window.ZXingBrowser?.BarcodeFormat;
  if (!formats) return;
  reader.possibleFormats = [
    formats.EAN_13,
    formats.EAN_8,
    formats.UPC_A,
    formats.UPC_E,
  ].filter((value) => value !== undefined);
}


function scannerPhotoCanvas(bitmap, rotation = 0, highContrast = false) {
  const maxSide = 2600;
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const sourceWidth = Math.max(1, Math.round(bitmap.width * scale));
  const sourceHeight = Math.max(1, Math.round(bitmap.height * scale));
  const quarterTurn = Math.abs(rotation) % 180 === 90;
  const canvas = document.createElement("canvas");
  canvas.width = quarterTurn ? sourceHeight : sourceWidth;
  canvas.height = quarterTurn ? sourceWidth : sourceHeight;
  const context = canvas.getContext("2d", {willReadFrequently: highContrast});
  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate((rotation * Math.PI) / 180);
  context.drawImage(
    bitmap,
    -sourceWidth / 2,
    -sourceHeight / 2,
    sourceWidth,
    sourceHeight,
  );
  context.setTransform(1, 0, 0, 1, 0, 0);

  if (highContrast) {
    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    const data = image.data;
    for (let offset = 0; offset < data.length; offset += 4) {
      const gray = Math.round(
        (0.299 * data[offset]) +
        (0.587 * data[offset + 1]) +
        (0.114 * data[offset + 2]),
      );
      const value = gray < 145 ? 0 : 255;
      data[offset] = value;
      data[offset + 1] = value;
      data[offset + 2] = value;
    }
    context.putImageData(image, 0, 0);
  }
  return canvas;
}

async function decodeScannerPhoto(file) {
  if (!file || scannerBusy) return;
  const Reader = window.ZXingBrowser?.BrowserMultiFormatReader;
  if (!Reader) {
    cameraHint.textContent = "Lettore barcode non disponibile.";
    scannerManualFallback.open = true;
    return;
  }

  const objectUrl = URL.createObjectURL(file);
  let bitmap = null;
  scannerPhotoButton?.classList.add("is-busy");
  cameraHint.textContent = "Leggo il barcode dalla foto…";
  try {
    if (typeof createImageBitmap === "function") {
      try {
        bitmap = await createImageBitmap(file);
      } catch (_) {
        bitmap = null;
      }
    }

    if (bitmap && typeof window.BarcodeDetector === "function") {
      try {
        const detector = await createNativeScannerDetector();
        const nativeResults = detector ? await detector.detect(bitmap) : [];
        const nativeText = nativeResults?.[0]?.rawValue?.trim();
        if (nativeText) {
          acceptScannerDetection(nativeText);
          return;
        }
      } catch (_) {
        // Continue with the local ZXing multipass fallback.
      }
    }

    const reader = new Reader();
    configureZxingFormats(reader);
    try {
      const result = await reader.decodeFromImageUrl(objectUrl);
      const text = result?.getText?.() ?? result?.text;
      if (text) {
        acceptScannerDetection(text);
        return;
      }
    } catch (_) {
      // Continue with processed variants.
    }

    if (bitmap) {
      const variants = [];
      for (const rotation of [0, 90, -90, 180]) {
        for (const highContrast of [false, true]) {
          variants.push({rotation, highContrast});
        }
      }
      for (let index = 0; index < variants.length; index += 1) {
        const {rotation, highContrast} = variants[index];
        cameraHint.textContent =
          `Analisi barcode… tentativo ${index + 2}/${variants.length + 1}`;
        const canvas = scannerPhotoCanvas(bitmap, rotation, highContrast);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.94);
        try {
          const result = await reader.decodeFromImageUrl(dataUrl);
          const text = result?.getText?.() ?? result?.text;
          if (text) {
            acceptScannerDetection(text);
            return;
          }
        } catch (_) {
          // Try the next rotation/contrast variant.
        }
        canvas.width = 1;
        canvas.height = 1;
      }
    }
    throw new Error("Barcode non trovato");
  } catch (_) {
    cameraHint.textContent =
      "Non riesco a leggere il barcode dalla foto. Prova a riempire l'inquadratura col solo codice, senza riflessi, oppure inseriscilo manualmente.";
    scannerManualFallback.open = true;
  } finally {
    bitmap?.close?.();
    URL.revokeObjectURL(objectUrl);
    if (scannerPhoto) scannerPhoto.value = "";
    scannerPhotoButton?.classList.remove("is-busy");
  }
}

async function startZxingScanner(existingStream = null, startId = scannerStartId) {
  if (startId !== scannerStartId || !scannerDialog.open) {
    for (const track of existingStream?.getTracks?.() || []) track.stop();
    return;
  }

  const Reader = window.ZXingBrowser?.BrowserMultiFormatReader;
  if (!Reader) throw new Error("Fallback ZXing non caricato");
  const reader = new Reader(undefined, {
    delayBetweenScanAttempts: 180,
    delayBetweenScanSuccess: 500,
  });
  configureZxingFormats(reader);
  const callback = (result) => {
    const text = result?.getText?.() ?? result?.text;
    if (text) acceptScannerDetection(text);
  };

  let controls;
  if (existingStream) {
    controls = await reader.decodeFromStream(
      existingStream,
      scannerVideo,
      callback,
    );
  } else {
    controls = await reader.decodeFromConstraints(
      {video: scannerVideoConstraints(), audio: false},
      scannerVideo,
      callback,
    );
  }

  const stream = existingStream || scannerVideo.srcObject || null;
  if (
    startId !== scannerStartId ||
    scannerDetectionLocked ||
    !scannerDialog.open
  ) {
    try {
      void controls.stop();
    } catch (_) {
      for (const track of stream?.getTracks?.() || []) track.stop();
    }
    if (scannerVideo.srcObject === stream) scannerVideo.srcObject = null;
    return;
  }

  scannerBackend = "zxing";
  scannerStream = stream;
  scannerFallbackControls = controls;
  await applyScannerFocus(stream);
  if (startId !== scannerStartId || !scannerDialog.open) return;
  toggleCamera.textContent = "Ferma fotocamera";
  cameraHint.textContent = "Inquadra EAN/UPC. Scanner compatibile ZXing attivo.";
}

async function scanCameraFrame() {
  if (scannerBackend !== "native" || !scannerStream || !scannerDetector) return;
  if (scannerVideo.readyState < 2) {
    scannerFrameHandle = requestAnimationFrame(scanCameraFrame);
    return;
  }
  try {
    const barcodes = await scannerDetector.detect(scannerVideo);
    const rawValue = barcodes?.[0]?.rawValue?.trim();
    if (rawValue) {
      acceptScannerDetection(rawValue);
      return;
    }
  } catch (error) {
    const stream = scannerStream;
    scannerStream = null;
    scannerDetector = null;
    if (scannerFrameHandle) {
      cancelAnimationFrame(scannerFrameHandle);
      scannerFrameHandle = null;
    }
    scannerDetectionLocked = false;
    const fallbackStartId = scannerStartId;
    try {
      await startZxingScanner(stream, fallbackStartId);
      return;
    } catch (_) {
      for (const track of stream?.getTracks?.() || []) track.stop();
      stopScannerCamera();
      cameraHint.textContent = `Scanner non disponibile: ${error.message || "errore di rilevazione"}`;
      scannerManualFallback.open = true;
      return;
    }
  }
  if (scannerBackend === "native" && scannerStream) {
    scannerFrameHandle = requestAnimationFrame(scanCameraFrame);
  }
}

function scannerCameraErrorMessage(error) {
  if (!window.isSecureContext) {
    return "Il browser blocca la fotocamera live su HTTP. Usa “Scatta foto”: funziona anche nella LAN.";
  }
  if (error?.name === "NotAllowedError" || error?.name === "SecurityError") {
    return "Permesso fotocamera negato. Abilitalo nel browser oppure usa l’inserimento manuale.";
  }
  if (error?.name === "NotFoundError") {
    return "Nessuna fotocamera disponibile. Usa l’inserimento manuale.";
  }
  if (error?.name === "NotReadableError") {
    return "La fotocamera è occupata o non leggibile. Chiudi le altre app che la usano e riprova.";
  }
  return "Fotocamera non disponibile. Usa l’inserimento manuale.";
}

async function startScannerCamera() {
  if (scannerBackend || scannerStream || scannerFallbackControls) {
    stopScannerCamera();
    scannerDetectionLocked = false;
    cameraHint.textContent = "Fotocamera arrestata.";
    return;
  }
  scannerDetectionLocked = false;
  if (!scannerCameraUsable()) {
    cameraHint.textContent = scannerCameraErrorMessage();
    scannerManualFallback.open = true;
    return;
  }

  const startId = ++scannerStartId;
  try {
    const detector = await createNativeScannerDetector();
    if (startId !== scannerStartId || !scannerDialog.open) return;

    if (detector) {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: scannerVideoConstraints(),
        audio: false,
      });
      if (startId !== scannerStartId || !scannerDialog.open) {
        for (const track of stream.getTracks()) track.stop();
        return;
      }

      scannerDetector = detector;
      scannerBackend = "native";
      scannerStream = stream;
      scannerVideo.srcObject = stream;
      await scannerVideo.play();
      if (startId !== scannerStartId || !scannerDialog.open) return;

      await applyScannerFocus(stream);
      if (startId !== scannerStartId || !scannerDialog.open) return;

      toggleCamera.textContent = "Ferma fotocamera";
      cameraHint.textContent = "Inquadra EAN/UPC. Scanner nativo attivo.";
      scannerFrameHandle = requestAnimationFrame(scanCameraFrame);
      return;
    }

    await startZxingScanner(null, startId);
  } catch (error) {
    if (startId !== scannerStartId || !scannerDialog.open) return;
    stopScannerCamera();
    cameraHint.textContent = scannerCameraErrorMessage(error);
    scannerManualFallback.open = true;
    window.setTimeout(() => scannerBarcode.focus(), 0);
  }
}

function resetScanner() {
  stopScannerCamera();
  scannerBusy = false;
  scannerDetectionLocked = false;
  scannerImportCount = 0;
  scannerForm.reset();
  if (scannerPhoto) scannerPhoto.value = "";
  lookupBarcode.disabled = false;
  lookupBarcode.textContent = "Cerca";
  scannerResult.innerHTML =
    '<p class="muted">Digita o scansiona il barcode, oppure cerca il titolo.</p>';
  cameraSection.hidden = false;
  const cameraUsable = scannerCameraUsable();
  toggleCamera.disabled = !cameraUsable;
  scannerVideo.hidden = !cameraUsable;
  scannerManualFallback.open = false;
  cameraHint.textContent = cameraUsable
    ? "La fotocamera live partirà automaticamente; puoi anche scattare una foto."
    : scannerCameraErrorMessage();
}

function beginNextScannerImport() {
  stopScannerCamera();
  scannerBusy = false;
  scannerDetectionLocked = false;
  scannerBarcode.value = "";
  if (scannerPhoto) scannerPhoto.value = "";
  lookupBarcode.disabled = false;
  lookupBarcode.textContent = "Cerca";
  scannerResult.innerHTML =
    `<p class="muted">${scannerImportCount ? `${scannerImportCount} giochi aggiunti. ` : ""}Inquadra o fotografa il prossimo codice.</p>`;
  cameraSection.hidden = false;
  if (scannerCameraUsable()) {
    cameraHint.textContent = "Fotocamera pronta per il prossimo barcode.";
    void startScannerCamera();
  } else {
    cameraHint.textContent = scannerCameraErrorMessage();
  }
}

function scannerCoverImage(bggId, fallback = "") {
  const src = coverSrc(bggId, fallback);
  return src
    ? `<img class="scanner-cover" src="${escapeHtml(src)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">`
    : "";
}

function renderScannerOutcome(game, added) {
  if (added) scannerImportCount += 1;
  scannerResult.innerHTML = `
    <div class="scanner-success" role="status">
      ${scannerCoverImage(game.bgg_id, game.cover_url)}
      <div class="scanner-success-text">
        <strong>${added ? "Aggiunto alla ludoteca" : "Già nella tua ludoteca"}</strong>
        <span class="muted">${escapeHtml(game.title)}${game.year_published ? ` · ${escapeHtml(game.year_published)}` : ""}</span>
      </div>
    </div>
    <div class="dialog-actions scanner-next-actions">
      <button class="button button-primary" id="scannerNextBarcode" type="button">Scansiona prossimo</button>
    </div>`;
  const next = scannerResult.querySelector("#scannerNextBarcode");
  next.addEventListener("click", beginNextScannerImport);
  next.focus();
}

function confirmScannerGame(game, verified = false) {
  if (game.owned) {
    renderScannerOutcome(game, false);
    return;
  }
  scannerResult.innerHTML = `
    <div class="scanner-success">
      ${scannerCoverImage(game.bgg_id, game.cover_url)}
      <div class="scanner-success-text">
        <strong>${escapeHtml(game.title)}</strong>
        <span class="muted">${escapeHtml(game.year_published || "Anno sconosciuto")} · ${verified ? "Identificazione certa" : "Titolo da verificare"}</span>
      </div>
    </div>
    <p class="integration-error" role="alert" hidden></p>
    <div class="dialog-actions">
      <button class="button button-ghost" id="scannerChangeGame" type="button">Cerca un altro titolo</button>
      <button class="button button-primary" id="scannerConfirm" type="button">Aggiungi alla ludoteca</button>
    </div>`;
  const confirm = scannerResult.querySelector("#scannerConfirm");
  scannerResult.querySelector("#scannerChangeGame").addEventListener("click", () => {
    renderScannerSearch(scannerBarcode.value.trim(), {product: {title: game.title}});
  });
  confirm.addEventListener("click", async () => {
    if (confirm.disabled) return;
    const controls = scannerResult.querySelectorAll("button");
    controls.forEach((button) => { button.disabled = true; });
    try {
      const query = game.requires_barcode_confirmation ? `?barcode=${encodeURIComponent(scannerBarcode.value)}` : "";
      const saved = await api(`/api/reference/${encodeURIComponent(game.bgg_id)}/collection${query}`, {method: "POST"});
      if (confirm.isConnected && scannerDialog.open) renderScannerOutcome(game, saved.created_entry);
      else if (saved.created_entry && window.location.pathname === "/") void refreshCatalog();
    } catch (error) {
      if (!confirm.isConnected) return;
      const status = scannerResult.querySelector("[role=alert]");
      status.hidden = false;
      status.textContent = error.message;
      controls.forEach((button) => { button.disabled = false; });
    }
  });
  confirm.focus();
}

const tonightDialog = document.querySelector("#tonightDialog");
const tonightForm = document.querySelector("#tonightForm");
const tonightResults = document.querySelector("#tonightResults");

const excludedGames = new Set();
const restoreGames = document.querySelector("#restoreGames");
const eveningPeople = document.querySelector("#eveningPeople");

function startTable(game, names = [], count = 0) {
  openTable(game, names, count, {
    loadPlayerProfiles, openPlayDialog, ragConflictMarkup, ragReasonText,
    onSaved: () => location.pathname === `/games/${game.bgg_id}` ? renderDetail(game.bgg_id) : refreshCatalog(),
  });
}

async function openEvening() {
  tonightDialog.showModal();
  try {
    const profiles = await loadPlayerProfiles({force: true});
    const selected = new FormData(tonightForm).getAll("profile");
    eveningPeople.innerHTML = profiles.map(p => `<label><input type="checkbox" name="profile" value="${p.id}"
      ${selected.includes(String(p.id)) ? "checked" : ""}> ${escapeHtml(p.name)}</label>`).join("");
  } catch { eveningPeople.textContent = "Profili non disponibili. Indica il numero di giocatori."; }
}

tonightForm.addEventListener("change", event => {
  const count = tonightForm.elements.players;
  const n = new FormData(tonightForm).getAll("profile").length;
  if (event.target.name === "profile") {
    if (n > 20) { event.target.checked = false; return; }
    count.value = n || "";
  }
  count.min = Math.max(1, n);
  tonightForm.elements.minutes.required = tonightForm.elements.style.value === "pair";
  tonightResults.replaceChildren();
});
restoreGames.onclick = () => {
  excludedGames.clear();
  restoreGames.hidden = true;
  tonightForm.requestSubmit();
};

function tonightReason(game, players) {
  const fit = {
    ideal: `Ideale in ${players} secondo il sondaggio BGG`,
    recommended: `Consigliato in ${players} secondo il sondaggio BGG`,
    supported: "Numero supportato dalla scatola",
    box: "Consiglio dei giocatori non disponibile",
    unknown: "Numero di giocatori non disponibile",
  }[game.player_fit];
  const box = game.player_fit !== "unknown" ? `Scatola: ${playerText(game)}` : "";
  const duration = timeText(game);
  const weight = game.bgg.average_weight
    ? `Complessità ${formatNumber(game.bgg.average_weight, 2)} / 5` : "Complessità sconosciuta";
  const language = game.bgg.language_dependence ? languageDependenceText(game.bgg.language_dependence) : "Dipendenza dalla lingua sconosciuta";
  const past = game.history;
  const shared = past?.plays
    ? `${past.plays} ${past.plays === 1 ? "partita" : "partite"} con questi criteri · ultima il ${playDate(past.last)}`
    : game.last_play ? "Mai registrato con questi criteri" : "Nessuna partita nel diario";
  const timing = past?.timed ? `Media ${past.average} min su ${past.timed} ${past.timed === 1 ? "partita" : "partite"}` : "";
  return [timing, shared, fit, box, duration === "—" ? "Durata sconosciuta" : duration, weight, language].filter(Boolean).join(" · ");
}

async function showTonightSuggestions(event) {
  event.preventDefault();
  const button = tonightForm.querySelector('[type="submit"]');
  if (button.disabled) return;
  button.disabled = true;
  const params = new URLSearchParams();
  for (const [key, value] of new FormData(tonightForm)) if (value) params.append(key, value);
  for (const id of excludedGames) params.append("exclude", id);
  const names = params.getAll("profile").map(id => profileById(id)?.name).filter(Boolean);
  const count = Math.max(names.length, Number(params.get("players")));
  if (count) params.set("players", count);
  const pair = params.get("style") === "pair";
  tonightResults.innerHTML = '<p class="muted">Cerco nella ludoteca…</p>';
  try {
    const result = await api(`/api/library/tonight?${params}`);
    if (!tonightDialog.open || !tonightResults.firstChild) return;
    const labels = {mood: "serata", players: "giocatori", minutes: "minuti disponibili", weight: "complessità", language: "dipendenza dalla lingua"};
    const hint = !result.owned_standalone ? "Aggiungi un gioco base alla ludoteca."
      : pair && result.eligible ? "Non ci sono due giochi che rientrano nel tempo indicato."
      : !result.relaxable.length && !result.relax_together?.length ? "Ripristina i giochi esclusi."
      : result.relaxable.length
        ? `Puoi allentare il filtro ${result.relaxable.map((key) => labels[key]).join(" oppure ")}.`
        : `Puoi allentare insieme ${(result.relax_together || []).map((key) => labels[key]).join(" e ")}.`;
    tonightResults.innerHTML = result.items.length ? (pair ? `<strong>Totale stimato · ${result.items.reduce((sum,g) => sum + g.estimate, 0)} min</strong>` : "") + result.items.map((game) => `
      <article class="tonight-choice">
        ${game.bgg_metadata?.cover_url ? scannerCoverImage(game.bgg_id, game.bgg_metadata.cover_url) : ""}
        <div>
          <h3>${escapeHtml(game.title)}</h3>
          <p class="muted">${escapeHtml(tonightReason(game, params.get("players")))}</p>
          <div class="library-actions">
            <button type="button" class="button button-primary" data-table="${game.bgg_id}">Al tavolo</button>
            <button type="button" class="button button-ghost" data-skip="${game.bgg_id}">Escludi</button>
            <a class="button button-ghost" href="/games/${game.bgg_id}" data-nav>Apri scheda</a>
            ${game.rulebook_id ? `<a class="button button-ghost" href="/api/documents/${encodeURIComponent(game.rulebook_id)}/file" target="_blank" rel="noopener noreferrer">Apri regolamento</a>` : ""}
            <button class="button button-ghost" type="button" data-tonight-play="${game.bgg_id}">Registra partita</button>
          </div>
        </div>
      </article>`).join("") : `<p>Nessun gioco soddisfa i vincoli scelti. ${escapeHtml(hint)}</p>`;
    tonightResults.scrollIntoView({block: "nearest"});
    tonightResults.querySelectorAll("[data-skip]").forEach(b => b.onclick = () => {
      excludedGames.add(b.dataset.skip);
      restoreGames.hidden = false;
      tonightForm.requestSubmit();
    });
    tonightResults.querySelectorAll("[data-table]").forEach(b => b.onclick = () => {
      tonightDialog.close();
      startTable(result.items.find(g => g.bgg_id === Number(b.dataset.table)), names, count);
    });
    tonightResults.querySelectorAll("a[data-nav]").forEach((link) => link.addEventListener("click", () => tonightDialog.close()));
    tonightResults.querySelectorAll("[data-tonight-play]").forEach((control) => {
      control.addEventListener("click", () => {
        const game = result.items.find((item) => item.bgg_id === Number(control.dataset.tonightPlay));
        tonightDialog.close();
        void openPlayDialog({bggId: game.bgg_id, title: game.title, players: names.map(name => ({name})), count, onSaved: () => refreshCatalog()});
      });
    });
  } catch (error) {
    if (tonightDialog.open) tonightResults.innerHTML = `<p class="integration-error">Proposte indisponibili. Riprova. ${escapeHtml(error.message)}</p>`;
  } finally {
    button.disabled = false;
  }
}

tonightForm.addEventListener("submit", (event) => void showTonightSuggestions(event));
document.querySelector("#closeTonight").addEventListener("click", () => tonightDialog.close());

function openScannerDialog() {
  resetScanner();
  scannerDialog.showModal();
  cameraSection.hidden = true;
  scannerManualFallback.hidden = true;
  renderScannerSearch();
}

function startLibraryScan() {
  cameraSection.hidden = false;
  scannerManualFallback.hidden = false;
  if (scannerCameraUsable()) void startScannerCamera();
  else {
    scannerManualFallback.open = true;
    scannerPhotoButton.focus();
  }
}

function closeScannerDialog() {
  stopScannerCamera();
  if (scannerDialog.open) scannerDialog.close();
}

function scannerGameChoice(game) {
  return `
    <button class="scanner-game-choice" type="button" data-scanner-title="${escapeHtml(game.bgg_id)}">
      ${scannerCoverImage(game.bgg_id, game.cover_url)}
      <strong>${escapeHtml(game.title)}</strong>
      <span class="muted">${escapeHtml(game.year_published || "Anno sconosciuto")}
        ${game.owned ? " · Già nella tua ludoteca" : ""}</span>
    </button>`;
}

function scannerReferenceGame(item) {
  return {...item, title: item.name, cover_url: item.image_url || item.thumbnail_url};
}

function bindScannerChoices(root, games) {
  root.querySelectorAll("[data-scanner-title]").forEach((button) => {
    button.onclick = () => confirmScannerGame(games.get(Number(button.dataset.scannerTitle)));
  });
}

function renderScannerSearch(barcode = "", lookup = null) {
  const product = lookup?.product;
  const candidates = [...(lookup?.candidates || []), ...(lookup?.reference_candidates || []).map(scannerReferenceGame)];
  const games = new Map(candidates.map((game) => [Number(game.bgg_id), game]));
  scannerResult.innerHTML = `
    <div class="scanner-unmatched">
      ${barcode ? `<strong>${product ? "Prodotto identificato · verifica il titolo" : "Barcode non riconosciuto"}</strong>
        <p class="muted">${escapeHtml(barcode)}${product?.title ? ` · ${escapeHtml(product.title)}` : ""}
        ${lookup?.external_lookup === "failed" ? " · Servizio di identificazione indisponibile" : ""}</p>` : ""}
      ${games.size ? `<div class="scanner-game-results">${Array.from(games.values()).map(scannerGameChoice).join("")}</div>` : ""}
      <div class="inline-input-action">
        <input id="scannerGameSearch" type="search" autocomplete="off" aria-label="Cerca titolo"
               placeholder="Cerca un gioco da aggiungere…" value="${escapeHtml(product?.title || "")}">
        <button class="button button-ghost" id="scannerSearchGames" type="button">Cerca titolo</button>
      </div>
      <div id="scannerGameResults" class="scanner-game-results" aria-live="polite"></div>
    </div>`;
  bindScannerChoices(scannerResult, games);
  const searchInput = scannerResult.querySelector("#scannerGameSearch");
  const search = () => void searchScannerGames(searchInput.value);
  scannerResult.querySelector("#scannerSearchGames").addEventListener("click", search);
  searchInput.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    search();
  });
  if (!games.size && product?.title) search();
  searchInput.focus();
}

async function lookupScannerBarcode(rawBarcode = null) {
  const barcode = String(rawBarcode ?? scannerBarcode.value).trim();
  if (!barcode || scannerBusy) return;
  scannerBusy = true;
  scannerBarcode.value = barcode;
  lookupBarcode.disabled = true;
  lookupBarcode.textContent = "Ricerca…";
  scannerResult.innerHTML = '<p class="muted" role="status">Ricerca barcode…</p>';
  const request = scannerResult.firstElementChild;

  try {
    const result = await api("/api/barcodes/lookup", {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({barcode}),
    });
    if (!request.isConnected || !scannerDialog.open) return;
    if (result.auto_match && Number(result.auto_match.confidence) === 1 && !result.product?.requires_review) {
      confirmScannerGame(result.auto_match, true);
    } else {
      renderScannerSearch(barcode, result);
    }
  } catch (error) {
    if (request.isConnected && scannerDialog.open) {
      renderScannerSearch(barcode, {external_lookup: "failed"});
      showToast(error.message, true);
    }
  } finally {
    if (request.isConnected || !scannerResult.querySelector('[role=status]')) {
      scannerBusy = false;
      lookupBarcode.disabled = false;
      lookupBarcode.textContent = "Cerca";
    }
  }
}

async function searchScannerGames(query) {
  const results = scannerResult.querySelector("#scannerGameResults");
  if (!results) return;
  const value = String(query || "").trim();
  if (!value) {
    results.innerHTML = '<p class="muted">Inserisci almeno una parte del titolo.</p>';
    return;
  }
  results.innerHTML = '<p class="muted">Ricerca giochi…</p>';
  const isCurrent = () => results.isConnected && scannerResult.querySelector("#scannerGameSearch")?.value.trim() === value;
  try {
    const encoded = encodeURIComponent(value);
    const [local, reference] = await Promise.allSettled([
      api(`/api/games?q=${encoded}&limit=8`),
      api(`/api/reference/search?q=${encoded}&limit=8`),
    ]);
    if (!isCurrent()) return;
    if (local.status === "rejected" && reference.status === "rejected") throw local.reason;
    const games = new Map();
    for (const item of reference.value?.items || []) games.set(Number(item.bgg_id), scannerReferenceGame(item));
    for (const game of local.value?.items || []) {
      games.set(Number(game.bgg_id), {...game, owned: game.collection.own, cover_url: game.bgg_metadata?.cover_url});
    }
    results.innerHTML = `
      ${games.size ? Array.from(games.values()).map(scannerGameChoice).join("")
        : '<p class="muted">Nessun gioco trovato nel catalogo locale.</p>'}
      ${value.length >= 2 ? bggRemoteSearchMarkup(value, {auto: !games.size && value.length >= 3, heading: "", className: "scanner-bgg-remote"}) : ""}
    `;
    bindScannerChoices(results, games);
    bindBggRemoteSearch(results, {
      isCurrent,
      render: (items) => {
        const fresh = items.filter((item) => !games.has(Number(item.bgg_id))).map(scannerReferenceGame);
        for (const game of fresh) games.set(Number(game.bgg_id), game);
        window.setTimeout(() => bindScannerChoices(results, games));
        return fresh.length ? fresh.map(scannerGameChoice).join("")
          : '<p class="muted bgg-remote-status">Nessun altro titolo su BoardGameGeek.</p>';
      },
    });
  } catch (error) {
    if (isCurrent()) results.innerHTML = `<span class="integration-error">${escapeHtml(error.message)}</span>`;
  }
}

function normalizedGameTitle(value) {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("it")
    .replace(/\s+/g, " ")
    .trim();
}

function ageText(game) {
  const value = game.bgg?.recommended_age;
  if (!value) return "—";
  const text = String(value).trim();
  if (/^\d+$/.test(text)) return `${text}+`;
  return text;
}

function catalogMetric(label, value, kind = "", {html = ""} = {}) {
  const suffix = kind ? ` catalog-metric-${kind}` : "";
  const content = html || `<strong title="${escapeHtml(value)}">${escapeHtml(value)}</strong>`;
  return `<div class="catalog-metric${suffix}">${html ? `<strong>${content}</strong>` : content}<span>${escapeHtml(label)}</span></div>`;
}

function inferExpansionParent(expansion, standaloneGames) {
  const titles = [expansion.title, expansion.original_title]
    .filter(Boolean)
    .map(normalizedGameTitle);
  const candidates = standaloneGames.filter((base) => {
    const baseTitles = [base.title, base.original_title].filter(Boolean).map(normalizedGameTitle);
    return baseTitles.some((baseTitle) => titles.some((title) => {
      if (!baseTitle || title === baseTitle || !title.startsWith(baseTitle)) return false;
      const rest = title.slice(baseTitle.length);
      return /^(\s*[:–—-]\s*|\s+\(|\s+–\s+|\s+—\s+)/.test(rest);
    }));
  });
  candidates.sort((a, b) => normalizedGameTitle(b.title).length - normalizedGameTitle(a.title).length);
  return candidates[0] || null;
}

function groupCatalogItems(items) {
  if (!state.collapseExpansions || state.itemType === "expansion") {
    return items.map((game) => ({game, expansions: []}));
  }
  const standaloneGames = items.filter((game) => game.item_type !== "expansion");
  const byId = new Map(
    standaloneGames.map((game) => [Number(game.bgg_id), {game, expansions: []}]),
  );
  const orphanIds = new Set();

  for (const game of items) {
    if (game.item_type !== "expansion") continue;

    // The explicit BGG relationship is authoritative. If the base game is not
    // in this sorted/page slice, keep the expansion collapsed instead of
    // promoting it to a top-level card.
    const explicitParent = Number(game.parent_bgg_id || 0);
    if (explicitParent) {
      const group = byId.get(explicitParent);
      if (group) group.expansions.push(game);
      continue;
    }

    // Legacy metadata can still fall back to the conservative title matcher.
    const parent = inferExpansionParent(game, standaloneGames);
    if (parent) byId.get(Number(parent.bgg_id)).expansions.push(game);
    else orphanIds.add(game.bgg_id);
  }

  const emitted = new Set();
  const groups = [];
  for (const game of items) {
    if (game.item_type === "expansion") {
      if (!orphanIds.has(game.bgg_id)) continue;
      groups.push({game, expansions: []});
      continue;
    }
    if (!emitted.has(game.bgg_id)) {
      groups.push(byId.get(Number(game.bgg_id)));
      emitted.add(game.bgg_id);
    }
  }
  return groups;
}

function expansionMiniCard(game) {
  return `
    <a class="expansion-mini-card" href="/games/${game.bgg_id}" data-nav aria-label="Apri espansione ${escapeHtml(game.title)}">
      <span class="expansion-mini-cover">
        ${game.bgg_metadata?.cover_url
          ? `<img src="${coverSrc(game.bgg_id)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
          : `<span>${escapeHtml(initials(game.title))}</span>`}
      </span>
      <span class="expansion-mini-copy">
        <strong>${escapeHtml(game.title)}</strong>
        <small>${escapeHtml(playerText(game))} gioc. · ${escapeHtml(timeText(game))}</small>
      </span>
      ${game.collection?.own ? `<span class="owned-dot" title="Posseduta">${icon("check")}</span>` : ""}
    </a>
  `;
}

function compactCount(value) {
  const number = Number(value) || 0;
  if (number >= 1_000_000) return `${formatNumber(number / 1_000_000, number < 10_000_000 ? 1 : 0)}M`;
  if (number >= 1_000) return `${formatNumber(number / 1_000, number < 10_000 ? 1 : 0)}k`;
  return formatNumber(number, 0);
}

// BGG average on the cover: star, value and a discreet voter count.
function bggRatingBadge(bgg = {}) {
  if (!bgg.average) return "";
  const voters = Number(bgg.users_rated) || 0;
  const title = voters
    ? `Voto medio BGG · ${formatNumber(voters, 0)} votanti`
    : "Voto medio BGG";
  return `<span class="card-bgg-rating" title="${escapeHtml(title)}"><b aria-hidden="true">★</b>${formatNumber(bgg.average, 1)}${voters ? `<small aria-label="${formatNumber(voters, 0)} votanti">${compactCount(voters)}</small>` : ""}</span>`;
}

// Reference rows of the BGG catalog in the shape used by Ludoteca cards and rows.
function referenceAsGame(item) {
  return {
    bgg_id: Number(item.bgg_id),
    title: item.name,
    year_published: item.year_published,
    item_type: item.is_expansion ? "expansion" : "standalone",
    players: item.players || {},
    play_time: item.play_time || {},
    bgg: {
      average: Number(item.average) > 0 ? Number(item.average) : null,
      users_rated: item.users_rated,
      average_weight: item.average_weight,
      recommended_age: item.recommended_age,
      best_players: item.best_players,
      recommended_players: item.recommended_players,
      rank: item.rank,
      language_dependence: item.language_dependence,
    },
    bgg_metadata: {
      cover_url: item.image_url || item.thumbnail_url || "",
      categories: Array.isArray(item.categories) ? item.categories : [],
      mechanics: Array.isArray(item.mechanics) ? item.mechanics : [],
    },
    has_description: Boolean(item.has_description),
    collection: {own: Boolean(item.owned)},
    progress: {},
  };
}

// Owned titles open their Ludoteca page; the others open the BGG catalog sheet.
function gameOpenAttributes(game, reference) {
  if (!reference || game.collection?.own) {
    return {tag: "a", attrs: `href="/games/${game.bgg_id}" data-nav`};
  }
  return {tag: "a", attrs: `href="/bgg/${game.bgg_id}" data-nav`};
}

function gameCard(game, expansions = [], {reference = null} = {}) {
  const type = game.item_type === "expansion" ? "Espansione" : "Gioco base";
  const weight = game.bgg?.average_weight ? formatNumber(game.bgg.average_weight, 2) : "—";
  const ownedExpansionCount = expansions.filter((item) => item.collection?.own).length;
  const groupId = `game-group-${game.bgg_id}`;
  const expanded = state.expandedGameGroups.has(String(game.bgg_id));
  const open = gameOpenAttributes(game, reference);
  const rank = reference && Number(game.bgg?.rank) > 0 ? Number(game.bgg.rank) : 0;
  return `
    <article class="game-card-wrap ${expansions.length ? "has-expansions" : ""} ${reference ? "has-actions" : ""}" data-game-id="${game.bgg_id}">
      <${open.tag} class="game-card" ${open.attrs} aria-label="Apri ${escapeHtml(game.title)}">
        <div class="cover ${game.bgg_metadata?.cover_url ? "has-image" : ""}">
          ${rank || game.item_type === "expansion" ? `
            <span class="card-corner">
              ${rank ? `<span class="card-rank" title="Posizione nella classifica BGG">#${formatNumber(rank, 0)}</span>` : ""}
              ${game.item_type === "expansion" ? `<span class="badge card-badge">${type}</span>` : ""}
            </span>
          ` : ""}
          ${game.bgg_metadata?.cover_url
            ? `<img class="cover-image" src="${coverSrc(game.bgg_id)}" alt="Cover di ${escapeHtml(game.title)}" loading="lazy" referrerpolicy="no-referrer">`
            : `<span class="cover-initials">${escapeHtml(initials(game.title))}</span>`}
          ${bggRatingBadge(game.bgg)}
        </div>
        <div class="card-body">
          <h3 class="card-title" title="${escapeHtml(game.title)}">${escapeHtml(game.title)}</h3>
          <div class="catalog-metrics">
            ${catalogMetric("Giocatori", playerText(game), "players", {html: playerFitMarkup(game)})}
            ${catalogMetric("Età", ageText(game))}
            ${catalogMetric("Durata", timeText(game).replace(" min", ""), "duration")}
            ${catalogMetric("Peso", weight)}
          </div>
          ${game.progress?.rating ? `
            <div class="card-footer-meta">
              <span class="personal-card-rating">Il tuo voto ${starRatingMarkup(game.progress.rating, {compact: true})}</span>
            </div>
          ` : ""}
        </div>
      </${open.tag}>
      ${reference ? `<div class="card-actions">${referenceActionButtons(reference)}</div>` : ""}
      ${expansions.length ? `
        <button class="expansion-count-badge" type="button" data-expansion-toggle="${game.bgg_id}"
                aria-controls="${groupId}" aria-expanded="${expanded ? "true" : "false"}"
                aria-label="Espansioni: ${ownedExpansionCount} possedute su ${expansions.length}"
                title="${ownedExpansionCount} espansioni possedute su ${expansions.length}">${ownedExpansionCount}</button>
        <div class="expansion-drawer" id="${groupId}" ${expanded ? "" : "hidden"}>
          ${expansions.map(expansionMiniCard).join("")}
        </div>
      ` : ""}
    </article>
  `;
}

// Proporzioni reali della scatola: note solo quando la copertina è caricata.
document.addEventListener("load", (event) => {
  const image = event.target;
  if (!(image instanceof HTMLImageElement) || !image.naturalWidth || !image.closest(".nu-box")) return;
  const host = image.closest("[data-box-host]") || image.closest(".nu-box");
  host.style.setProperty("--ar", String(image.naturalWidth / image.naturalHeight));
}, true);

// «7 Wonders Duel: Pantheon» sotto 7 Wonders Duel diventa «Pantheon»: nella colonna stretta conta solo quello.
function shortExpansionTitle(title, baseTitle) {
  const text = String(title || "");
  if (!baseTitle || !text.toLowerCase().startsWith(String(baseTitle).toLowerCase())) return text;
  return text.slice(baseTitle.length).replace(/^[\s:–—-]+/, "") || text;
}

// Copertina nelle sue proporzioni, senza ritagli.
function boxMarkup(bggId, title, hasCover = true) {
  return `<span class="nu-box">${hasCover
    ? `<img src="${coverSrc(bggId)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
    : `<span class="cover-initials">${escapeHtml(initials(title))}</span>`}</span>`;
}

// Nuova Ludoteca: la scatola intera appoggiata sulla mensola, con voto ed espansioni sulla copertina.
function shelfCard(game, expansions = [], {reference = null} = {}) {
  const weight = Number(game.bgg?.average_weight) || 0;
  const ownedExpansionCount = expansions.filter((item) => item.collection?.own).length;
  const groupId = `game-group-${game.bgg_id}`;
  const expanded = state.expandedGameGroups.has(String(game.bgg_id));
  const duration = timeText(game);
  const open = gameOpenAttributes(game, reference);
  const rank = reference && Number(game.bgg?.rank) > 0 ? Number(game.bgg.rank) : 0;
  return `
    <article class="nu-cell ${reference ? "is-reference" : ""}" data-game-id="${game.bgg_id}" data-box-host>
      <${open.tag} class="nu-cell-link" ${open.attrs} aria-label="Apri ${escapeHtml(game.title)}">
        <span class="nu-stand"><span class="nu-box">
          ${game.bgg_metadata?.cover_url
            ? `<img src="${coverSrc(game.bgg_id)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
            : `<span class="cover-initials">${escapeHtml(initials(game.title))}</span>`}
          ${bggRatingBadge(game.bgg)}
          ${rank ? `<span class="card-rank" title="Posizione nella classifica BGG">#${formatNumber(rank, 0)}</span>`
            : game.item_type === "expansion" ? '<span class="badge card-badge">Espansione</span>' : ""}
        </span></span>
        <strong class="nu-cell-title" title="${escapeHtml(game.title)}">${escapeHtml(game.title)}</strong>
        <span class="nu-cell-data">
          ${playerFitMarkup(game)}
          ${duration === "—" ? "" : `<span title="Durata ${escapeHtml(duration)}">${escapeHtml(duration.replace(" min", "′"))}</span>`}
          ${weight ? `<span class="nu-weight" title="Peso ${formatNumber(weight, 2)} su 5">${icon("weight")}${formatNumber(weight, 2)}</span>` : ""}
        </span>
        ${game.progress?.rating ? `<span class="nu-cell-rating">Il tuo voto ${starRatingMarkup(game.progress.rating, {compact: true})}</span>` : ""}
      </${open.tag}>
      <div class="nu-stand nu-stand-over"><div class="nu-box-over">
        ${expansions.length ? `
          <button class="expansion-count-badge" type="button" data-expansion-toggle="${game.bgg_id}"
                  aria-controls="${groupId}" aria-expanded="${expanded ? "true" : "false"}"
                  aria-label="Espansioni: ${ownedExpansionCount} possedute su ${expansions.length}"
                  title="${ownedExpansionCount} espansioni possedute su ${expansions.length}">${ownedExpansionCount}</button>` : ""}
        ${reference
          ? `<span class="nu-reference-actions">${referenceActionButtons(reference)}</span>`
          : `<button class="nu-quick" type="button" data-quick-play="${game.bgg_id}" data-play-title="${escapeHtml(game.title)}"
                aria-label="Registra una partita a ${escapeHtml(game.title)}" title="Registra partita">${icon("plus")}</button>`}
      </div></div>
      ${expansions.length ? `
        <div class="expansion-drawer" id="${groupId}" ${expanded ? "" : "hidden"}>
          ${expansions.map((item) => expansionMiniCard({...item, title: shortExpansionTitle(item.title, game.title)})).join("")}
        </div>` : ""}
    </article>
  `;
}

// Griglia di giochi fuori dalla Ludoteca: mensola nella nuova UI, card in quella precedente.
function gameTile(game, options = {}) {
  return isNewUi() ? shelfCard(game, [], options) : gameCard(game, [], options);
}

function tileGridClass(classic) {
  return isNewUi() ? "catalog-results nu-shelf" : `catalog-results catalog-results-cards ${classic}`;
}

function bindQuickPlay(root, onSaved) {
  root.querySelectorAll("[data-quick-play]").forEach((button) => {
    button.addEventListener("click", () => void openPlayDialog({
      bggId: Number(button.dataset.quickPlay), title: button.dataset.playTitle, onSaved}));
  });
}

function gameListRow(game, expansions = [], isExpansion = false, {reference = null} = {}) {
  const rating = game.bgg?.average ? formatNumber(game.bgg.average, 1) : "—";
  const voters = Number(game.bgg?.users_rated) || 0;
  const weight = game.bgg?.average_weight ? formatNumber(game.bgg.average_weight, 2) : "—";
  const ownedExpansionCount = expansions.filter((item) => item.collection?.own).length;
  const expanded = state.expandedGameGroups.has(String(game.bgg_id));
  const open = gameOpenAttributes(game, reference);
  const rank = reference && Number(game.bgg?.rank) > 0 ? `#${formatNumber(game.bgg.rank, 0)}` : "";
  const subtitle = [
    rank,
    game.item_type === "expansion" ? "Espansione" : (game.year_published || (reference ? "" : "Gioco base")),
  ].filter(Boolean).join(" · ");
  return `
    <div class="catalog-list-row ${isExpansion ? "is-expansion-row" : ""} ${reference ? "is-reference-row" : ""}">
      <${open.tag} class="catalog-list-game" ${open.attrs} aria-label="Apri ${escapeHtml(game.title)}">
        <span class="catalog-list-cover">
          ${game.bgg_metadata?.cover_url
            ? `<img src="${coverSrc(game.bgg_id)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
            : `<span>${escapeHtml(initials(game.title))}</span>`}
        </span>
        <span class="catalog-list-title">
          <strong>${escapeHtml(game.title)}</strong>
          <small>${escapeHtml(subtitle || "—")}</small>
        </span>
      </${open.tag}>
      <span class="list-stat"><strong>${playerFitMarkup(game)}</strong><small>Giocatori</small></span>
      <span class="list-stat"><strong>${escapeHtml(ageText(game))}</strong><small>Età</small></span>
      <span class="list-stat"><strong>${escapeHtml(timeText(game).replace(" min", ""))}</strong><small>Minuti</small></span>
      <span class="list-stat"><strong>${weight}</strong><small>Peso</small></span>
      <span class="list-rating" ${voters ? `title="${formatNumber(voters, 0)} votanti"` : ""}><strong>${rating}</strong><small>${voters ? compactCount(voters) : "BGG"}</small></span>
      ${reference ? `<span class="list-actions">${referenceActionButtons(reference)}</span>` : `
      <span class="list-personal-rating">
        ${game.progress?.rating ? starRatingMarkup(game.progress.rating, {compact: true}) : "—"}
        <small>Tu</small>
      </span>
      ${expansions.length ? `
        <button class="list-expansion-toggle" type="button" data-expansion-toggle="${game.bgg_id}"
                aria-expanded="${expanded ? "true" : "false"}"
                aria-label="Espansioni: ${ownedExpansionCount} possedute su ${expansions.length}"
                title="${ownedExpansionCount} espansioni possedute su ${expansions.length}">
          <strong>${ownedExpansionCount}</strong><i aria-hidden="true">${icon(expanded ? "caret-up" : "caret-down")}</i>
        </button>
      ` : '<span class="list-expansion-placeholder"></span>'}`}
    </div>
    ${expansions.length ? `
      <div class="catalog-list-expansions" id="game-group-${game.bgg_id}" ${expanded ? "" : "hidden"}>
        ${expansions.map((item) => gameListRow(item, [], true)).join("")}
      </div>
    ` : ""}
  `;
}

function bindExpansionToggles() {
  document.querySelectorAll("[data-expansion-toggle]").forEach((button) => {
    button.addEventListener("click", () => {
      const id = String(button.dataset.expansionToggle);
      if (state.expandedGameGroups.has(id)) state.expandedGameGroups.delete(id);
      else state.expandedGameGroups.add(id);
      const panel = document.querySelector(`#game-group-${CSS.escape(id)}`);
      const expanded = state.expandedGameGroups.has(id);
      button.setAttribute("aria-expanded", expanded ? "true" : "false");
      if (panel) panel.hidden = !expanded;
      const caret = button.querySelector("i");
      if (caret) caret.innerHTML = icon(expanded ? "caret-up" : "caret-down");
    });
  });
}

function skeletons() {
  return Array.from({length: 12}, () => '<div class="skeleton"></div>').join("");
}

function syncCatalogViewControls() {
  for (const [id, view] of [
    ["cardViewButton", "cards"],
    ["listViewButton", "list"],
  ]) {
    const button = document.querySelector(`#${id}`);
    if (!button) continue;
    const active = state.catalogView === view;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", active ? "true" : "false");
  }
  const columnsField = document.querySelector("#cardsPerRowField");
  const columnsSelect = document.querySelector("#cardsPerRowFilter");
  const cardsVisible = state.catalogView === "cards";
  if (columnsField) columnsField.hidden = !cardsVisible;
  if (columnsSelect) columnsSelect.disabled = !cardsVisible;
  const coverSizeField = document.querySelector("#coverSizeField");
  if (coverSizeField) coverSizeField.hidden = !cardsVisible;
  syncCatalogSortControls();
}

function rerenderCurrentCatalog() {
  if (!currentCatalogData) {
    void refreshCatalog();
    return;
  }
  syncCatalogViewControls();
  renderCatalogData(currentCatalogData);
}

// Advanced search shared by Ludoteca and Catalogo: same fields, same API parameters.
const ADVANCED_FIELDS = [
  {key: "supportsPlayers", param: "supports_players", label: "Giocabile in", type: "number", min: 1, max: 30, placeholder: "giocatori"},
  {key: "idealPlayers", param: "ideal_players", label: "Ideale in", type: "number", min: 1, max: 30, placeholder: "giocatori"},
  {key: "playerAge", param: "player_age", label: "Età del giocatore", type: "number", min: 3, max: 99, placeholder: "anni"},
  {key: "maxMinutes", param: "max_minutes", label: "Durata massima", type: "number", min: 1, max: 1440, placeholder: "minuti"},
  {key: "weight", param: "weight", label: "Complessità", options: [
    ["", "Qualsiasi"], ["light", "Semplice (≤ 2,3)"], ["medium", "Media (2,3–3,5)"], ["heavy", "Impegnativa (> 3,5)"],
  ]},
  {key: "minRating", param: "min_rating", label: "Voto BGG minimo", type: "number", min: 0, max: 10, step: 0.1, placeholder: "es. 7"},
  {key: "language", param: "language", label: "Dipendenza dalla lingua", options: [
    ["", "Qualsiasi"], ["1", "Nessuna"], ["2", "Poca"], ["3", "Moderata"], ["4", "Alta"],
  ]},
  {key: "played", param: "played", label: "Partite", library: true, options: [
    ["", "Tutti"], ["false", "Mai giocati"], ["true", "Già giocati"],
  ]},
];

function advancedFields(library) {
  return ADVANCED_FIELDS.filter((field) => library || !field.library);
}

function advancedActiveCount(target, {library = true} = {}) {
  return advancedFields(library).filter((field) => String(target[field.key] || "")).length;
}

function advancedSearchToggleMarkup(target, {library = true} = {}) {
  const active = advancedActiveCount(target, {library});
  return `
    <button class="advanced-search-toggle ${active ? "has-filters" : ""}" id="advancedSearchToggle" type="button"
            aria-controls="advancedSearch" aria-expanded="${active ? "true" : "false"}"
            title="Ricerca avanzata">
      ${isNewUi() ? icon("filter") : ""}<span>Ricerca avanzata</span><span class="advanced-search-count" ${active ? "" : "hidden"}>${active}</span>
    </button>`;
}

function advancedSearchMarkup(target, {library = true} = {}) {
  const fields = advancedFields(library);
  // Nella nuova Ludoteca «Giocati / Mai giocati» ha già i suoi pulsanti: da solo non apre il pannello.
  const shownElsewhere = library && isNewUi() && target.played ? 1 : 0;
  const control = (field) => {
    const value = String(target[field.key] || "");
    if (field.options) {
      return `<select data-advanced-key="${field.key}">
        ${field.options.map(([optionValue, label]) => `<option value="${optionValue}" ${value === optionValue ? "selected" : ""}>${escapeHtml(label)}</option>`).join("")}
      </select>`;
    }
    return `<input data-advanced-key="${field.key}" type="number" inputmode="${field.step ? "decimal" : "numeric"}"
      min="${field.min}" max="${field.max}" ${field.step ? `step="${field.step}"` : ""}
      placeholder="${escapeHtml(field.placeholder || "")}" value="${escapeHtml(value)}">`;
  };
  return `
    <details class="advanced-search" id="advancedSearch" ${advancedActiveCount(target, {library}) > shownElsewhere ? "open" : ""}>
      <summary>Ricerca avanzata</summary>
      <div class="advanced-search-grid">
        ${fields.map((field) => `<label><span>${escapeHtml(field.label)}</span>${control(field)}</label>`).join("")}
        <div class="advanced-search-actions">
          <button class="button button-ghost" id="resetAdvancedSearch" type="button">Azzera filtri</button>
        </div>
      </div>
    </details>`;
}

function applyAdvancedParams(target, params, {library = true} = {}) {
  for (const field of advancedFields(library)) {
    const value = String(target[field.key] || "").trim();
    if (value) params.set(field.param, value);
  }
}

function bindAdvancedSearch(target, onChange, {library = true} = {}) {
  const panel = document.querySelector("#advancedSearch");
  const toggle = document.querySelector("#advancedSearchToggle");
  const syncToggle = () => {
    const active = advancedActiveCount(target, {library});
    const badge = toggle?.querySelector(".advanced-search-count");
    toggle?.classList.toggle("has-filters", active > 0);
    if (badge) {
      badge.textContent = String(active);
      badge.hidden = !active;
    }
  };
  toggle?.addEventListener("click", () => {
    panel.open = !panel.open;
  });
  panel?.addEventListener("toggle", () => {
    toggle?.setAttribute("aria-expanded", panel.open ? "true" : "false");
  });
  panel?.querySelectorAll("[data-advanced-key]").forEach((control) => {
    control.addEventListener("change", () => {
      target[control.dataset.advancedKey] = String(control.value ?? "").trim();
      syncToggle();
      onChange();
    });
  });
  document.querySelector("#resetAdvancedSearch")?.addEventListener("click", () => {
    if (!advancedActiveCount(target, {library})) return;
    for (const field of advancedFields(library)) target[field.key] = "";
    panel?.querySelectorAll("[data-advanced-key]").forEach((control) => {
      control.value = "";
    });
    syncToggle();
    onChange();
  });
}

function classicCatalogMarkup(activeFacet) {
  return `
    <section class="page-header catalog-page-header">
      <div class="page-header-copy">
        <div class="evening-row"><h1>Ludoteca</h1><button class="button button-ghost" type="button" id="tonightButton">Cosa giochiamo stasera?</button></div>
        <p class="muted catalog-page-summary">La tua collezione, le partite giocate e i regolamenti raccolti</p>
        ${activeFacet ? `
          <div class="catalog-hero-actions">
            <button class="active-facet-chip" id="clearFacet" type="button">
              ${escapeHtml(activeFacet)} <span aria-hidden="true">×</span>
            </button>
          </div>
        ` : ""}
      </div>
      <section class="catalog-stats" id="statsPanel" aria-label="Riepilogo ludoteca">
        <div class="stat"><strong>—</strong><span>Giochi base</span></div>
        <div class="stat"><strong>—</strong><span>Espansioni</span></div>
        <div class="stat"><strong>—</strong><span>Giocati</span></div>
        <div class="stat"><strong>—</strong><span>Regolamenti</span></div>
      </section>
    </section>

    <section class="catalog-workspace" aria-label="Ludoteca">
      <span id="resultCount" hidden></span>
      <section class="toolbar catalog-simple-search catalog-library-search" aria-label="Ricerca catalogo">
        <label class="field search-field">
          <input id="searchInput" type="search" aria-label="Cerca per titolo"
                 placeholder="Cerca un gioco…" value="${escapeHtml(state.q)}" autocomplete="off">
        </label>
        <label class="field catalog-type-field">
          <select id="typeFilter" aria-label="Tipo">
            <option value="">Tutti i tipi</option>
            <option value="standalone" ${state.itemType === "standalone" ? "selected" : ""}>Giochi base</option>
            <option value="expansion" ${state.itemType === "expansion" ? "selected" : ""}>Espansioni</option>
          </select>
        </label>
        <div class="catalog-sort-control">
          <select id="sortField" aria-label="Ordina per">
            ${Object.entries(catalogSortFieldLabels).map(([value, label]) => `<option value="${value}" ${currentCatalogSortField() === value ? "selected" : ""}>${label}</option>`).join("")}
          </select>
          <button class="catalog-sort-direction" id="sortDirection" type="button"
                  data-direction="${catalogSortAscending() ? "asc" : "desc"}"
                  aria-label="Ordinamento ${catalogSortAscending() ? "crescente" : "decrescente"}"
                  title="${catalogSortAscending() ? "Ordine crescente" : "Ordine decrescente"}">${icon(catalogSortAscending() ? "caret-up" : "caret-down")}</button>
        </div>
        <div class="catalog-view-switch catalog-filter-view" aria-label="Vista catalogo">
          <button class="view-switch-button ${state.catalogView === "cards" ? "is-active" : ""}" id="cardViewButton"
                  type="button" aria-label="Card" title="Card" aria-pressed="${state.catalogView === "cards" ? "true" : "false"}">${icon("catalog")}</button>
          <button class="view-switch-button ${state.catalogView === "list" ? "is-active" : ""}" id="listViewButton"
                  type="button" aria-label="Lista" title="Lista" aria-pressed="${state.catalogView === "list" ? "true" : "false"}">${icon("list")}</button>
        </div>
        ${advancedSearchToggleMarkup(state)}
        <div class="catalog-density-fields">
          <label class="catalog-density-field" id="cardsPerRowField" ${state.catalogView === "cards" ? "" : "hidden"}>
            <span class="catalog-density-label">Carte per riga</span>
            <select id="cardsPerRowFilter" aria-label="Carte per riga">
              ${[3, 4, 5].map((value) => `<option value="${value}" ${state.cardsPerRow === value ? "selected" : ""}>${value}</option>`).join("")}
            </select>
          </label>
          <label class="catalog-density-field">
            <span class="catalog-density-label">Pagina</span>
            <select id="pageSizeFilter" aria-label="Titoli per pagina">
              ${[["20", "20"], ["50", "50"], ["100", "100"], ["250", "250"], ["all", "Tutti"]].map(([value, label]) => `<option value="${value}" ${state.pageSize === value ? "selected" : ""}>${label}</option>`).join("")}
            </select>
          </label>
          <button class="button button-ghost catalog-add-button" id="scannerButton" type="button"
                  aria-label="Aggiungi gioco" title="Aggiungi gioco" aria-haspopup="dialog" aria-controls="scannerDialog">${icon("plus")}</button>
        </div>
      </section>
      ${advancedSearchMarkup(state, {library: true})}

      <section class="catalog-results ${state.catalogView === "list" ? "catalog-results-list" : `catalog-results-cards catalog-columns-${state.cardsPerRow}`}"
               id="catalogGrid">${skeletons()}</section>
      <nav class="pagination" id="pagination" aria-label="Paginazione"></nav>
    </section>
  `;
}

const PLAYED_TABS = [["", "Tutti"], ["true", "Giocati"], ["false", "Mai giocati"]];

function newCatalogMarkup(activeFacet) {
  const ascending = catalogSortAscending();
  const cards = state.catalogView === "cards";
  return `
    <section class="nu-head">
      <h1>Ludoteca</h1>
      <section class="nu-stats" id="statsPanel" aria-label="Riepilogo ludoteca"></section>
      ${activeFacet ? `<button class="active-facet-chip" id="clearFacet" type="button">${escapeHtml(activeFacet)} <span aria-hidden="true">×</span></button>` : ""}
    </section>
    <section class="catalog-workspace nu-workspace" aria-label="Ludoteca">
      <span id="resultCount" hidden></span>
      <section class="nu-tools nu-tools-library" aria-label="Ricerca catalogo">
        <label class="nu-search">${icon("search")}<input id="searchInput" type="search" aria-label="Cerca per titolo"
               placeholder="Cerca un gioco…" value="${escapeHtml(state.q)}" autocomplete="off"></label>
        <div class="nu-tools-row">
        <button class="nu-tonight" type="button" id="tonightButton">Cosa giochiamo stasera?</button>
        <div class="nu-tabs" role="group" aria-label="Partite registrate">
          ${PLAYED_TABS.map(([value, label]) => `<button type="button" data-played-tab="${value}" aria-pressed="${state.played === value}">${label}</button>`).join("")}
        </div>
        <select class="nu-select" id="typeFilter" aria-label="Tipo">
          <option value="">Tutti i tipi</option>
          <option value="standalone" ${state.itemType === "standalone" ? "selected" : ""}>Giochi base</option>
          <option value="expansion" ${state.itemType === "expansion" ? "selected" : ""}>Espansioni</option>
        </select>
        <div class="nu-sort">
          <select class="nu-select" id="sortField" aria-label="Ordina per">
            ${Object.entries(catalogSortFieldLabels).map(([value, label]) => `<option value="${value}" ${currentCatalogSortField() === value ? "selected" : ""}>${label}</option>`).join("")}
          </select>
          <button class="nu-icon catalog-sort-direction" id="sortDirection" type="button" data-direction="${ascending ? "asc" : "desc"}"
                  aria-label="Ordinamento ${ascending ? "crescente" : "decrescente"}"
                  title="${ascending ? "Ordine crescente" : "Ordine decrescente"}">${icon(ascending ? "caret-up" : "caret-down")}</button>
        </div>
        ${advancedSearchToggleMarkup(state)}
        ${coverSizeMarkup(cards)}
        <div class="catalog-view-switch nu-switch" role="group" aria-label="Vista catalogo">
          <button class="view-switch-button ${cards ? "is-active" : ""}" id="cardViewButton" type="button"
                  aria-label="Copertine" title="Copertine" aria-pressed="${cards}">${icon("catalog")}</button>
          <button class="view-switch-button ${cards ? "" : "is-active"}" id="listViewButton" type="button"
                  aria-label="Lista" title="Lista" aria-pressed="${!cards}">${icon("list")}</button>
        </div>
        </div>
        <button class="nu-icon nu-add" id="scannerButton" type="button" aria-label="Aggiungi gioco" title="Aggiungi gioco"
                aria-haspopup="dialog" aria-controls="scannerDialog">${icon("plus")}</button>
      </section>
      ${advancedSearchMarkup(state, {library: true})}
      <section class="${catalogGridClass()}" id="catalogGrid" style="--cover-size:${state.coverSize}px">${skeletons()}</section>
      <nav class="pagination nu-pagination" id="pagination" aria-label="Paginazione"></nav>
    </section>
  `;
}

function catalogGridClass() {
  if (state.catalogView === "list") return "catalog-results catalog-results-list";
  return isNewUi() ? "catalog-results nu-shelf" : `catalog-results catalog-results-cards catalog-columns-${state.cardsPerRow}`;
}

function syncPlayedTabs() {
  document.querySelectorAll("[data-played-tab]").forEach((tab) => {
    tab.setAttribute("aria-pressed", String(tab.dataset.playedTab === state.played));
  });
}

function bindNewCatalogControls() {
  document.querySelectorAll("[data-played-tab]").forEach((tab) => {
    tab.addEventListener("click", () => {
      if (tab.dataset.playedTab === state.played) return;
      // Stesso filtro della ricerca avanzata: passa dal suo campo, così conteggio e stato restano uno solo.
      const field = document.querySelector('[data-advanced-key="played"]');
      field.value = tab.dataset.playedTab;
      field.dispatchEvent(new Event("change"));
    });
  });
  bindCoverSize("#catalogGrid");
}

function coverSizeMarkup(visible) {
  return `<label class="nu-size" id="coverSizeField" title="Grandezza delle copertine" ${visible ? "" : "hidden"}>
    <input id="coverSize" type="range" min="${COVER_SIZE.min}" max="${COVER_SIZE.max}" step="${COVER_SIZE.step}" value="${state.coverSize}" aria-label="Grandezza delle copertine">
  </label>`;
}

function bindCoverSize(gridSelector) {
  const size = document.querySelector("#coverSize");
  size?.addEventListener("input", () => {
    state.coverSize = Number(size.value);
    document.querySelector(gridSelector)?.style.setProperty("--cover-size", `${state.coverSize}px`);
  });
  size?.addEventListener("change", () => window.localStorage.setItem("bgc.coverSize", String(state.coverSize)));
}

function bindPageSizeFilter() {
  document.querySelector("#pageSizeFilter")?.addEventListener("change", (event) => {
    const value = catalogPageSizeValues.has(event.target.value) ? event.target.value : "50";
    if (state.pageSize === value) return;
    state.pageSize = value;
    state.limit = value === "all" ? CATALOG_ALL_LIMIT : Number(value);
    state.offset = 0;
    window.localStorage.setItem("bgc.catalogPageSize", value);
    refreshCatalog();
  });
}

async function renderCatalog() {
  currentCatalogData = null;
  const activeFacet = state.category
    ? `Genere: ${state.category}`
    : state.mechanic
    ? `Meccanica: ${state.mechanic}`
    : "";

  app.innerHTML = isNewUi() ? newCatalogMarkup(activeFacet) : classicCatalogMarkup(activeFacet);
  document.querySelector("#tonightButton").addEventListener("click", openEvening);

  bindCatalogControls();
  const requestedPath = window.location.pathname;

  catalogRequestController?.abort();
  const controller = new AbortController();
  catalogRequestController = controller;
  try {
    const [stats, catalog] = await Promise.all([
      api("/api/catalog/stats", {signal: controller.signal}),
      loadCatalogData(controller.signal),
    ]);
    if (
      controller.signal.aborted
      || window.location.pathname !== requestedPath
    ) return;
    renderStats(stats);
    renderCatalogData(catalog);
    runWhenIdle(() => {
      void backfillMissingMetadata();
      void checkBggCollectionSyncOnOpen();
    });
  } catch (error) {
    if (error.name === "AbortError") return;
    const grid = document.querySelector("#catalogGrid");
    if (grid) {
      grid.innerHTML =
        `<div class="empty catalog-empty">Impossibile caricare il catalogo: ${escapeHtml(error.message)}</div>`;
    }
    showToast(error.message, true);
  } finally {
    if (catalogRequestController === controller) {
      catalogRequestController = undefined;
    }
  }
}

function bindCatalogControls() {
  document.querySelector("#scannerButton")?.addEventListener("click", openScannerDialog);

  const refreshFrom = (key, value) => {
    state[key] = String(value ?? "").trim();
    state.offset = 0;
    refreshCatalog();
  };

  document.querySelector("#searchInput")?.addEventListener("input", (event) => {
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => refreshFrom("q", event.target.value), 260);
  });
  document.querySelector("#typeFilter")?.addEventListener("change", (event) => refreshFrom("itemType", event.target.value));

  document.querySelector("#sortField")?.addEventListener("change", (event) => {
    const [primary] = catalogColumnSorts[event.target.value] || catalogColumnSorts.title;
    refreshFrom("sort", primary);
    syncCatalogSortControls();
  });

  document.querySelector("#sortDirection")?.addEventListener("click", () => {
    const field = currentCatalogSortField();
    const [primary, secondary] = catalogColumnSorts[field] || catalogColumnSorts.title;
    refreshFrom("sort", state.sort === primary ? secondary : primary);
    syncCatalogSortControls();
  });

  bindPageSizeFilter();
  bindNewCatalogControls();

  document.querySelector("#cardsPerRowFilter")?.addEventListener("change", (event) => {
    const value = Number(event.target.value);
    if (![3, 4, 5].includes(value) || state.cardsPerRow === value) return;
    state.cardsPerRow = value;
    window.localStorage.setItem("bgc.catalogColumns", String(value));
    rerenderCurrentCatalog();
  });

  bindAdvancedSearch(state, () => {
    state.offset = 0;
    syncPlayedTabs();
    refreshCatalog();
  });

  document.querySelector("#clearFacet")?.addEventListener("click", (event) => {
    state.category = "";
    state.mechanic = "";
    state.offset = 0;
    event.currentTarget.remove();
    refreshCatalog();
  });

  document.querySelector("#cardViewButton")?.addEventListener("click", () => {
    if (state.catalogView === "cards") return;
    state.catalogView = "cards";
    window.localStorage.setItem("bgc.catalogView", "cards");
    rerenderCurrentCatalog();
  });
  document.querySelector("#listViewButton")?.addEventListener("click", () => {
    if (state.catalogView === "list") return;
    state.catalogView = "list";
    window.localStorage.setItem("bgc.catalogView", "list");
    rerenderCurrentCatalog();
  });
}

function renderCatalogBggSyncStatus(data) {
  const button = document.querySelector("#catalogBggSync");
  const status = document.querySelector("#catalogBggSyncStatus");
  const dot = document.querySelector("#catalogBggSyncDot");
  if (!button || !status) return;
  button.disabled = Boolean(data?.running);
  dot?.classList.remove("is-running", "is-error");
  if (!data?.configured) {
    status.textContent = "BGG non configurato";
    dot?.classList.add("is-error");
    return;
  }
  if (data.running) {
    status.textContent = "BGG · sync…";
    dot?.classList.add("is-running");
    return;
  }
  if (data.last_error) {
    status.textContent = "BGG · errore";
    dot?.classList.add("is-error");
    return;
  }
  status.textContent = data.last_success_at
    ? `BGG · ${formatBggSyncTime(data.last_success_at)}`
    : "BGG · mai";
}

async function runCatalogBggSync() {
  const button = document.querySelector("#catalogBggSync");
  if (!button) return;
  button.disabled = true;
  renderCatalogBggSyncStatus({configured: true, running: true});
  try {
    const result = await api("/api/bgg-collection-sync/run", {method: "POST"});
    const summary = result.result;
    renderCatalogBggSyncStatus(result);
    if (summary) {
      showToast(
        `BGG sincronizzato: ${summary.created_count} nuovi, ${summary.updated_count} aggiornati.`,
      );
    }
    const stats = await api("/api/catalog/stats");
    renderStats(stats);
    state.offset = 0;
    await refreshCatalog();
  } catch (error) {
    if (error.status === 409) {
      showToast("Configura username e token BGG nelle impostazioni.", true);
      void openSettingsDialog();
    } else {
      showToast(error.message, true);
    }
    try {
      renderCatalogBggSyncStatus(await api("/api/bgg-collection-sync"));
    } catch (_) {}
  } finally {
    if (document.querySelector("#catalogBggSync")) {
      document.querySelector("#catalogBggSync").disabled = false;
    }
  }
}

async function checkBggCollectionSyncOnOpen() {
  if (navigator.webdriver || window.location.pathname !== "/") return;
  try {
    const before = await api("/api/bgg-collection-sync");
    renderCatalogBggSyncStatus(before);
    if (!before.configured) return;

    const check = await api("/api/bgg-collection-sync/check", {method: "POST"});
    renderCatalogBggSyncStatus({...check, running: check.scheduled});
    if (!check.scheduled) return;

    const previousSuccess = before.last_success_at;
    for (let attempt = 0; attempt < 12 && window.location.pathname === "/"; attempt += 1) {
      await new Promise((resolve) => window.setTimeout(resolve, 5000));
      const current = await api("/api/bgg-collection-sync");
      const finished =
        current.last_success_at &&
        current.last_success_at !== previousSuccess &&
        !current.due;
      renderCatalogBggSyncStatus({...current, running: !finished});
      if (finished) {
        const stats = await api("/api/catalog/stats");
        renderStats(stats);
        state.offset = 0;
        await refreshCatalog();
        showToast("Collezione BGG aggiornata automaticamente.");
        break;
      }
      if (current.last_error) break;
    }
  } catch (_) {
    // Automatic collection sync is opportunistic and must never block browsing.
  }
}

async function loadCatalogData(signal) {
  // Grouping base games with their expansions must happen before pagination.
  // Otherwise a page boundary can separate an expansion from its parent.
  const groupBeforePaginating = state.collapseExpansions;
  const params = new URLSearchParams({
    limit: String(groupBeforePaginating ? CATALOG_ALL_LIMIT : state.limit),
    offset: String(groupBeforePaginating ? 0 : state.offset),
    sort: state.sort,
  });
  if (state.q) params.set("q", state.q);
  if (state.itemType) params.set("item_type", state.itemType);
  if (state.owned) params.set("owned", state.owned);
  applyAdvancedParams(state, params, {library: true});
  if (state.category) params.set("category", state.category);
  if (state.mechanic) params.set("mechanic", state.mechanic);
  return api(`/api/games?${params}`, signal ? {signal} : undefined);
}

async function refreshCatalog() {
  const grid = document.querySelector("#catalogGrid");
  const count = document.querySelector("#resultCount");
  if (!grid || !count) return;

  catalogRequestController?.abort();
  const controller = new AbortController();
  catalogRequestController = controller;

  grid.classList.add("is-refreshing");
  grid.setAttribute("aria-busy", "true");
  count.textContent = currentCatalogData ? "Aggiornamento…" : "Caricamento…";
  if (!currentCatalogData) grid.innerHTML = skeletons();
  try {
    const [stats, catalog] = await Promise.all([
      api("/api/catalog/stats", {signal: controller.signal}),
      loadCatalogData(controller.signal),
    ]);
    if (controller.signal.aborted || !document.querySelector("#catalogGrid")) return;
    renderStats(stats);
    renderCatalogData(catalog);
  } catch (error) {
    if (error.name === "AbortError") return;
    if (document.querySelector("#catalogGrid")) {
      grid.innerHTML = `<div class="empty" style="grid-column:1/-1">${escapeHtml(error.message)}</div>`;
    }
    showToast(error.message, true);
  } finally {
    if (catalogRequestController === controller) {
      catalogRequestController = undefined;
      const liveGrid = document.querySelector("#catalogGrid");
      liveGrid?.classList.remove("is-refreshing");
      liveGrid?.removeAttribute("aria-busy");
    }
  }
}

async function backfillMissingMetadata() {
  if (navigator.webdriver || metadataBackfillRunning || window.location.pathname !== "/") return;
  metadataBackfillRunning = true;
  let updatedAny = false;
  try {
    for (let batch = 0; batch < 10 && window.location.pathname === "/"; batch += 1) {
      const result = await api("/api/catalog/bgg-metadata/refresh-missing?limit=20", {method: "POST"});
      updatedAny = updatedAny || Boolean(result.updated);
      if (!result.updated || !result.remaining) break;
    }
    if (updatedAny && window.location.pathname === "/") {
      await refreshCatalog();
    }
  } catch (_) {
    // Opportunistic enrichment must never block catalog browsing.
  } finally {
    metadataBackfillRunning = false;
  }
}

let lastLibraryOwned = 0;

function renderStats(stats) {
  lastLibraryOwned = Number(stats.owned) || 0;
  const values = [
    [stats.standalone_owned, "Giochi base"],
    [stats.expansions_owned, "Espansioni"],
    [stats.played ?? stats.completed, "Giocati"],
    [stats.rulebooks, "Regolamenti"],
  ];
  document.querySelector("#statsPanel").innerHTML = values.map(([value, label]) =>
    `<div class="stat"><strong>${formatNumber(value, 0)}</strong><span>${label}</span></div>`
  ).join("");
}

function renderCatalogData(catalog) {
  currentCatalogData = catalog;
  const grid = document.querySelector("#catalogGrid");
  const count = document.querySelector("#resultCount");
  if (!grid || !count) return;

  count.textContent = `${formatNumber(catalog.total, 0)} titoli`;
  grid.className = catalogGridClass();

  if (!catalog.items.length) {
    state.total = 0;
    if (!lastLibraryOwned) {
      grid.innerHTML = `<div class="empty catalog-empty">
        <strong>La tua ludoteca è vuota</strong>
        <div class="library-actions">
          <button class="button button-ghost" id="libraryImport" type="button">Importa CSV BGG</button>
          <button class="button button-primary" id="libraryFirstScan" type="button">Scansiona il primo gioco</button>
        </div>
      </div>`;
      grid.querySelector("#libraryImport").addEventListener("click", openImportDialog);
      grid.querySelector("#libraryFirstScan").addEventListener("click", () => {
        openScannerDialog();
        startLibraryScan();
      });
    } else {
      grid.innerHTML = `<div class="empty catalog-empty">
        <strong>Nessun gioco corrisponde ai filtri selezionati.</strong>
        <button class="button button-ghost" id="clearLibraryFilters" type="button">Azzera filtri</button>
      </div>`;
      grid.querySelector("#clearLibraryFilters").addEventListener("click", () => {
        window.clearTimeout(searchTimer);
        for (const key of ["q", "itemType", "category", "mechanic", ...advancedFields(true).map((field) => field.key)]) state[key] = "";
        state.offset = 0;
        void renderCatalog();
      });
    }
  } else {
    const allGroups = groupCatalogItems(catalog.items);
    state.total = state.collapseExpansions ? allGroups.length : catalog.total;
    const groups = state.collapseExpansions
      ? allGroups.slice(state.offset, state.offset + state.limit)
      : allGroups;
    if (state.catalogView === "list") {
      grid.innerHTML = `
        <div class="catalog-list-head" aria-label="Ordina la lista per colonna">
          ${catalogSortHeader("Gioco", "title")}
          ${catalogSortHeader("Giocatori", "players")}
          ${catalogSortHeader("Età", "age")}
          ${catalogSortHeader("Durata", "duration")}
          ${catalogSortHeader("Peso", "weight")}
          ${catalogSortHeader("BGG", "rating")}
          <span aria-hidden="true"></span>
        </div>
        ${groups.map(({game, expansions}) => gameListRow(game, expansions)).join("")}
      `;
    } else {
      const card = isNewUi() ? shelfCard : gameCard;
      grid.innerHTML = groups.map(({game, expansions}) => card(game, expansions)).join("");
      bindQuickPlay(grid, () => refreshCatalog());
    }
    bindExpansionToggles();
    bindCatalogSortHeaders();
  }
  renderPagination();
}

function renderPagination() {
  const container = document.querySelector("#pagination");
  if (!container) return;
  const page = Math.floor(state.offset / state.limit) + 1;
  const pages = Math.max(1, Math.ceil(state.total / state.limit));
  const newUi = isNewUi();
  if (newUi ? !state.total : pages <= 1) {
    container.innerHTML = "";
    container.hidden = true;
    return;
  }
  container.hidden = false;
  // Nella nuova UI la scelta dei titoli per pagina sta qui, non tra i filtri.
  const pageSize = newUi ? `
    <label class="nu-page-size">Titoli per pagina
      <select class="nu-select" id="pageSizeFilter">
        ${["20", "50", "100", "250", "all"].map((value) => `<option value="${value}" ${state.pageSize === value ? "selected" : ""}>${value === "all" ? "Tutti" : value}</option>`).join("")}
      </select>
    </label>` : "";
  if (pages <= 1) {
    container.innerHTML = pageSize;
    bindPageSizeFilter();
    return;
  }
  container.innerHTML = `
    <button class="button button-ghost" id="prevPage" ${page <= 1 ? "disabled" : ""}>← Precedente</button>
    <span class="muted">Pagina ${page} di ${pages}${newUi ? "" : ` · ${state.pageSize === "all" ? "tutti i titoli" : `${state.pageSize} per pagina`}`}</span>
    <button class="button button-ghost" id="nextPage" ${page >= pages ? "disabled" : ""}>Successiva →</button>${pageSize}
  `;
  if (newUi) bindPageSizeFilter();
  document.querySelector("#prevPage").addEventListener("click", () => {
    state.offset = Math.max(0, state.offset - state.limit);
    refreshCatalog();
    window.scrollTo({top: 0, behavior: "smooth"});
  });
  document.querySelector("#nextPage").addEventListener("click", () => {
    state.offset += state.limit;
    refreshCatalog();
    window.scrollTo({top: 0, behavior: "smooth"});
  });
}

function fact(label, value) {
  return `<div class="fact"><small>${escapeHtml(label)}</small><strong>${escapeHtml(value ?? "—")}</strong></div>`;
}

const documentTypeLabels = {
  rulebook: "Regolamento",
  reference: "Riferimento",
  faq: "FAQ",
  errata: "Errata",
  scenario_book: "Libro scenari",
  campaign_book: "Libro campagna",
  player_aid: "Player aid",
  other: "Altro",
};

function formatBytes(value) {
  const bytes = Number(value);
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${formatNumber(bytes / 1024, 1)} KB`;
  return `${formatNumber(bytes / (1024 * 1024), 1)} MB`;
}

function documentCard(document) {
  const typeLabel = documentTypeLabels[document.document_type] || document.document_type || "Documento";
  const source = document.source || {};
  const details = [
    document.version_label ? `Versione ${document.version_label}` : null,
    document.edition ? `Edizione ${document.edition}` : null,
    document.original_filename || null,
    formatBytes(document.size_bytes),
  ].filter(Boolean).join(" · ");
  const provenance = source.kind === "manual_upload" ? "Upload manuale" : (source.provider || source.kind || "Fonte registrata");
  const official = source.official === true;

  return `
    <article class="game-document-card" tabindex="-1" data-document-id="${escapeHtml(document.id)}">
      <div class="game-document-head">
        <div>
          <div class="document-badges">
            <span class="badge">${escapeHtml(typeLabel)}</span>
            <span class="badge">${escapeHtml((document.language || "und").toUpperCase())}</span>
            ${official ? '<span class="badge document-official">Ufficiale</span>' : '<span class="badge document-unofficial">Non ufficiale</span>'}
          </div>
          <strong class="game-document-title">${escapeHtml(document.title || document.original_filename || typeLabel)}</strong>
        </div>
        <a class="button button-ghost document-download"
           href="/api/documents/${encodeURIComponent(document.id)}/file"
           target="_blank" rel="noopener noreferrer">Apri PDF</a>
      </div>
      <p class="game-document-meta">${escapeHtml(details)}</p>
      <p class="game-document-source">${escapeHtml(provenance)}${source.url ? ` · ${escapeHtml(source.url)}` : ""}</p>
    </article>
  `;
}

function ragReasonText(reason) {
  const reasons = {
    index_incomplete: "L'indice dei documenti non è completo. Prepara o aggiorna l'indice prima di usare la risposta generata.",
    no_retrieved_evidence: "Non sono state trovate evidenze sufficientemente pertinenti nei documenti indicizzati.",
    retrieved_evidence_insufficient: "Le evidenze recuperate non supportano una risposta affidabile.",
  };
  return reasons[reason] || "Non è disponibile una risposta affidabile per questa domanda.";
}

function ragCohortText(cohort) {
  if (!cohort) return "non specificata";
  const parts = [
    cohort.version_label ? `Versione ${cohort.version_label}` : null,
    cohort.edition ? `Edizione ${cohort.edition}` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : "versione/edizione non specificata";
}

function ragTrustLabel(document) {
  if (document?.official === true) return "Ufficiale";
  if (document?.source_kind === "community") return "Community";
  if (document?.source_kind === "manual_upload") return "Caricato dall'utente";
  return "Non ufficiale";
}

function ragConflictMarkup(conflicts) {
  if (!conflicts?.has_conflict) return "";
  const selected = ragCohortText(conflicts.selected_cohort);
  const excluded = (conflicts.excluded_cohorts || [])
    .map((cohort) => `<li>${escapeHtml(ragCohortText(cohort))}</li>`)
    .join("");
  return `
    <aside class="rag-conflict" role="note">
      <strong>Conflitto di versione rilevato</strong>
      <p>La risposta usa solo ${escapeHtml(selected)}. Le altre coorti non sono state mescolate.</p>
      ${excluded ? `<ul>${excluded}</ul>` : ""}
    </aside>
  `;
}

function ragCitationCard(citation) {
  const document = citation.document || {};
  const page = citation.page || {};
  const pageNumber = Number.isFinite(Number(page.number))
    ? Math.max(1, Math.trunc(Number(page.number)))
    : 1;
  const documentId = String(document.id || "");
  const language = String(document.language || "und").toUpperCase();
  const version = ragCohortText(document);
  const trust = ragTrustLabel(document);
  const source = document.source_provider || document.source_kind || "Fonte registrata";
  const evidenceCount = Array.isArray(citation.evidence) ? citation.evidence.length : 0;

  return `
    <article class="rag-citation-card" id="ragCitation${Number(citation.index) || 0}">
      <div class="rag-citation-head">
        <div>
          <p class="eyebrow">Citazione ${Number(citation.index) || "?"}</p>
          <strong>Pagina ${pageNumber}</strong>
        </div>
        <div class="document-badges">
          <span class="badge">${escapeHtml(language)}</span>
          <span class="badge ${document.official === true ? "document-official" : "document-unofficial"}">${escapeHtml(trust)}</span>
        </div>
      </div>
      <p class="rag-citation-meta">${escapeHtml(version)} · ${escapeHtml(document.document_type || "documento")} · ${escapeHtml(source)}</p>
      <p class="rag-citation-meta">${evidenceCount} ${evidenceCount === 1 ? "passaggio" : "passaggi"} usati per questa pagina</p>
      <div class="rag-citation-actions">
        <a class="button button-ghost"
           href="/api/documents/${encodeURIComponent(documentId)}/file#page=${pageNumber}"
           target="_blank" rel="noopener noreferrer">Apri PDF · pag. ${pageNumber}</a>
        <button class="button button-ghost rag-document-jump" type="button"
                data-document-id="${escapeHtml(documentId)}">Vai al documento</button>
      </div>
    </article>
  `;
}

function renderRagResult(payload) {
  if (!payload || !["answer", "not_found"].includes(payload.status)) {
    return `
      <section class="rag-state rag-state-error">
        <p class="eyebrow">Risposta non valida</p>
        <h3>Il backend ha restituito un formato inatteso</h3>
        <p>La risposta non viene mostrata perché non rispetta il contratto P7D.</p>
      </section>
    `;
  }
  const conflict = ragConflictMarkup(payload.conflicts);
  if (payload.status === "not_found") {
    const prepare = payload.reason === "index_incomplete"
      ? '<button class="button button-primary rag-prepare-index" type="button">Prepara indice</button>'
      : "";
    return `
      <section class="rag-state rag-state-not-found">
        <p class="eyebrow">Risposta non disponibile</p>
        <h3>Nessuna risposta affidabile</h3>
        <p>${escapeHtml(ragReasonText(payload.reason))}</p>
        ${prepare}
      </section>
      ${conflict}
    `;
  }

  const claims = (payload.claims || []).map((claim) => {
    const refs = (claim.citations || []).map((index) => `
      <button class="rag-citation-ref" type="button"
              data-citation-index="${Number(index)}"
              aria-label="Vai alla citazione ${Number(index)}">[${Number(index)}]</button>
    `).join("");
    const supports = (claim.supports || []).map((support) => `
      <blockquote class="rag-support">
        <span>Supporto [${Number(support.citation)}]</span>
        “${escapeHtml(support.quote)}”
      </blockquote>
    `).join("");
    return `
      <article class="rag-claim">
        <p>${escapeHtml(claim.text)} <span class="rag-claim-refs">${refs}</span></p>
        ${supports}
      </article>
    `;
  }).join("");

  const citations = (payload.citations || []).map(ragCitationCard).join("");
  const tier = payload.retrieval?.selected_tier?.name
    ? `Fonte selezionata: ${payload.retrieval.selected_tier.name}`
    : "Fonte selezionata dal retrieval";
  const generation = payload.generation || {};

  return `
    <section class="rag-answer">
      <div class="rag-answer-head">
        <div>
          <p class="eyebrow">Risposta dai documenti</p>
          <h3>Risposta</h3>
        </div>
        <span class="rag-answer-model">${escapeHtml(generation.model || "modello locale")}</span>
      </div>
      <div class="rag-claims">${claims}</div>
      <p class="rag-retrieval-meta">${escapeHtml(tier)}</p>
    </section>
    ${conflict}
    <section class="rag-citations" aria-label="Citazioni">
      <div class="rag-citations-head">
        <h3>Citazioni e pagine</h3>
        <span>${(payload.citations || []).length}</span>
      </div>
      <div class="rag-citation-list">${citations}</div>
    </section>
  `;
}

function bindRagResultActions(bggId, documentItems) {
  document.querySelectorAll(".rag-citation-ref").forEach((button) => {
    button.addEventListener("click", () => {
      const target = document.querySelector(`#ragCitation${button.dataset.citationIndex}`);
      if (!target) return;
      const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth";
      target.scrollIntoView({behavior, block: "center"});
      target.classList.add("rag-highlight");
      window.setTimeout(() => target.classList.remove("rag-highlight"), 1400);
    });
  });

  document.querySelectorAll(".rag-document-jump").forEach((button) => {
    button.addEventListener("click", () => {
      const target = Array.from(document.querySelectorAll(".game-document-card"))
        .find((card) => card.dataset.documentId === button.dataset.documentId);
      if (!target) {
        showToast("Documento non presente nell'elenco corrente.", true);
        return;
      }
      const disclosure = target.closest("details");
      if (disclosure) disclosure.open = true;
      target.focus({preventScroll: true});
      const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth";
      target.scrollIntoView({behavior, block: "center"});
      target.classList.add("rag-highlight");
      window.setTimeout(() => target.classList.remove("rag-highlight"), 1400);
    });
  });

  document.querySelectorAll(".rag-prepare-index").forEach((button) => {
    button.addEventListener("click", () => {
      void prepareRagIndex(bggId, documentItems);
    });
  });
}

function ragIndexFailureText(_item) {
  return "Preparazione interrotta · riprova a indicizzare i PDF.";
}

async function refreshRagIndexStatus(bggId, documentItems, {poll = true} = {}) {
  const status = document.querySelector("#ragIndexStatus");
  const retry = document.querySelector(".rag-prepare-index");
  const currentPath = window.location.pathname.replace(/\/+$/, "");
  if (!status || currentPath !== "/games/" + bggId) return;

  if (!documentItems.length) {
    status.className = "rag-index-status muted";
    status.textContent = "Carica o cerca un PDF per abilitare le domande sulle regole.";
    if (retry) retry.hidden = true;
    return;
  }

  try {
    const jobs = await Promise.all(
      documentItems.map((item) =>
        api("/api/document-index-jobs?document_id=" + encodeURIComponent(item.id) + "&limit=1")
      ),
    );
    if (!status.isConnected) return;
    const rows = jobs.flatMap((payload) => payload.items || []);
    if (rows.length < documentItems.length) {
      status.className = "rag-index-status";
      status.textContent = "Assistente in preparazione · indicizzazione dei PDF in corso.";
      if (retry) retry.hidden = true;
      if (poll) window.setTimeout(() => void refreshRagIndexStatus(bggId, documentItems), 3000);
      return;
    }

    const failed = rows.filter((item) => item.status === "failed");
    const running = rows.filter((item) => item.status === "pending" || item.status === "running");
    const ready = rows.filter((item) => item.status === "succeeded");

    if (failed.length) {
      status.className = "rag-index-status error";
      status.textContent = ragIndexFailureText(failed[0]);
      if (retry) {
        retry.hidden = false;
        retry.disabled = false;
        retry.textContent = "Riprova preparazione";
      }
      return;
    }

    if (running.length) {
      status.className = "rag-index-status";
      status.textContent = "Assistente in preparazione · indicizzazione dei PDF in corso.";
      if (retry) retry.hidden = true;
      if (poll) window.setTimeout(() => void refreshRagIndexStatus(bggId, documentItems), 3000);
      return;
    }

    if (ready.length === documentItems.length) {
      status.className = "rag-index-status success";
      status.textContent = "✓ Puoi fare una domanda sui documenti";
      for (const control of status.closest("#gameRules").querySelectorAll("#ragQuestion, #ragAsk")) control.disabled = false;
      if (retry) retry.hidden = true;
      return;
    }

    status.className = "rag-index-status";
    status.textContent = "Assistente in preparazione · indicizzazione dei PDF in corso.";
    if (retry) retry.hidden = true;
  } catch (_) {
    status.className = "rag-index-status error";
    status.textContent = "Assistente temporaneamente non disponibile.";
    if (retry) {
      retry.hidden = false;
      retry.disabled = false;
      retry.textContent = "Riprova preparazione";
    }
  }
}

async function prepareRagIndex(bggId, documentItems) {
  const panel = document.querySelector("#ragPanel");
  const status = document.querySelector("#ragIndexStatus");
  const retry = document.querySelector(".rag-prepare-index");
  if (!panel || !status || panel.dataset.indexBusy === "true") return;
  if (!documentItems.length) {
    showToast("Aggiungi prima un regolamento PDF.", true);
    return;
  }

  panel.dataset.indexBusy = "true";
  if (retry) {
    retry.disabled = true;
    retry.textContent = "Riprovo…";
  }
  status.className = "rag-index-status";
  status.textContent = "Riprovo la preparazione dell’assistente…";
  try {
    for (const item of documentItems) {
      try {
        await api(
          "/api/documents/" + encodeURIComponent(item.id) + "/auto-index/run",
          {method: "POST"},
        );
      } catch (error) {
        if (error.status !== 409) throw error;
      }
    }
    showToast("Richiesta di preparazione completata.");
  } catch (error) {
    showToast(error.message, true);
  } finally {
    panel.dataset.indexBusy = "false";
    if (retry) retry.disabled = false;
    await refreshRagIndexStatus(bggId, documentItems, {poll: false});
  }
}

async function submitRagQuestion(bggId, documentItems) {
  const form = document.querySelector("#ragQueryForm");
  const result = document.querySelector("#ragResult");
  const submit = document.querySelector("#ragAsk");
  if (!form || !result || !submit || submit.disabled) return;

  const query = document.querySelector("#ragQuestion")?.value.trim() || "";
  if (!query) return;
  const payload = {
    query,
    language: document.querySelector("#ragLanguage")?.value || null,
    document_type: document.querySelector("#ragDocumentType")?.value || null,
    version_label: document.querySelector("#ragVersion")?.value.trim() || null,
    edition: document.querySelector("#ragEdition")?.value.trim() || null,
  };

  submit.disabled = true;
  submit.textContent = "Cerco…";
  result.innerHTML = '<div class="rag-loading" role="status">Cerco nei documenti e verifico le fonti…</div>';
  try {
    const answer = await api(`/api/games/${encodeURIComponent(bggId)}/answer`, {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify(payload),
    });
    if (window.location.pathname.replace(/\/+$/, "") !== `/games/${bggId}`) return;
    result.innerHTML = renderRagResult(answer);
    bindRagResultActions(bggId, documentItems);
  } catch (error) {
    if (window.location.pathname.replace(/\/+$/, "") !== `/games/${bggId}`) return;
    result.innerHTML = `
      <section class="rag-state rag-state-error">
        <p class="eyebrow">Errore RAG</p>
        <h3>La domanda non può essere elaborata</h3>
        <p>${escapeHtml(error.message)}</p>
      </section>
    `;
  } finally {
    if (document.querySelector("#ragAsk")) {
      submit.disabled = false;
      submit.textContent = "Chiedi";
    }
  }
}

function setupRagPanel(bggId, documentItems) {
  const form = document.querySelector("#ragQueryForm");
  form?.addEventListener("submit", (event) => {
    event.preventDefault();
    void submitRagQuestion(bggId, documentItems);
  });
  document.querySelectorAll(".rag-prepare-index").forEach((button) => {
    button.disabled = !documentItems.length;
    button.addEventListener("click", () => {
      void prepareRagIndex(bggId, documentItems);
    });
  });
  void refreshRagIndexStatus(bggId, documentItems);
}

function descriptionSourcesText(description) {
  if (!description?.text) return "";
  const sources = description.sources || {};
  const parts = ["descrizione dell'editore e dati BGG"];
  if (sources.rulebook?.pages?.length) parts.push(`regolamento (pp. ${sources.rulebook.pages.join(", ")})`);
  if (sources.community?.comments_sampled) {
    parts.push(`sintesi di ${sources.community.comments_sampled} commenti BGG su ${sources.community.comments_total}`);
  }
  const author = [description.provider, description.model].filter(Boolean).join(" · ");
  return `Fonti: ${parts.join(" · ")}.${author ? ` Scritta da ${author}.` : ""}`;
}

function showDescriptionSources(description) {
  const node = document.querySelector("#gameDescriptionSources");
  const text = descriptionSourcesText(description);
  if (!node?.isConnected || !text) return;
  node.textContent = text;
  node.hidden = false;
}

// The description (and the AI text built from it) needs the BGG publisher text:
// fetch the BGG metadata first when it is not stored yet.
async function ensureDescriptionSource(bggId) {
  const status = await api(`/api/games/${bggId}/description-it`);
  if (status.source_available) return status;
  const metadata = await api(`/api/games/${bggId}/bgg-metadata/refresh`, {method: "POST"});
  const cover = document.querySelector(".game-summary-cover .detail-cover");
  if (cover?.isConnected && metadata.cover_url) {
    const placeholder = cover.querySelector(".cover-image, .cover-initials");
    if (placeholder) placeholder.outerHTML = `<img class="cover-image" src="${coverSrc(bggId)}" alt="" referrerpolicy="no-referrer">`;
  }
  return api(`/api/games/${bggId}/description-it`);
}

async function loadItalianTranslation(bggId) {
  const status = await ensureDescriptionSource(bggId);
  if (status.translation?.translated_text) return status.translation.translated_text;
  if (!status.source_available) return "";
  const translated = await api(`/api/games/${bggId}/description-it/translate`, {method: "POST"});
  return translated.translation?.translated_text || "";
}

function setDescriptionBusy(busy) {
  const button = document.querySelector("#regenerateDescription");
  if (!button?.isConnected) return;
  button.disabled = busy;
  const label = button.querySelector("span");
  if (label) label.textContent = busy ? "Scrittura in corso…" : "Rigenera descrizione";
}

async function regenerateGameDescription(bggId) {
  const node = document.querySelector("#gameDescriptionText");
  if (!node?.isConnected) return;
  setDescriptionBusy(true);
  node.setAttribute("aria-busy", "true");
  try {
    const result = await api(`/api/games/${bggId}/description-ai/generate?force=true`, {method: "POST"});
    const text = result.description?.text;
    if (text && node.isConnected) {
      node.textContent = text;
      node.dataset.source = "ai";
      showDescriptionSources(result.description);
      showToast("Descrizione rigenerata.");
    }
  } catch (error) {
    // The current text stays on screen: it is only replaced once a new one exists.
    showToast(`Rigenerazione non riuscita: ${error.message}`, true);
  } finally {
    node.removeAttribute("aria-busy");
    setDescriptionBusy(false);
  }
}

// The AI description is written the first time a game page is opened. Until it is
// ready the stored translation of the publisher text (if any) stays on screen; the
// translation is only produced as a fallback when the AI text cannot be written.
async function ensureGameDescription(bggId) {
  const node = document.querySelector("#gameDescriptionText");
  if (!node?.isConnected || navigator.webdriver || node.dataset.source === "ai") return;
  if (!node.dataset.source) {
    node.textContent = "Sto scrivendo la descrizione di questo gioco… può richiedere fino a un minuto.";
  }
  setDescriptionBusy(true);
  try {
    await ensureDescriptionSource(bggId);
    const generated = await api(`/api/games/${bggId}/description-ai/generate`, {method: "POST"});
    const text = generated.description?.text;
    if (text && node.isConnected) {
      node.textContent = text;
      node.dataset.source = "ai";
      showDescriptionSources(generated.description);
    }
  } catch (_) {
    try {
      const text = await loadItalianTranslation(bggId);
      if (text && node.isConnected && !["ai", "previous"].includes(node.dataset.source)) {
        node.textContent = text;
        node.dataset.source = "translation";
      }
    } catch (__) {
      // Nothing more to try: the message below covers it.
    }
    if (node.isConnected && !node.dataset.source) {
      node.textContent = "Descrizione non disponibile al momento.";
    }
  } finally {
    setDescriptionBusy(false);
  }
}

function relevantExpansionCard(item) {
  return `
    <article class="relevant-expansion-card ${item.owned ? "is-owned" : "is-missing"}"
             data-expansion-id="${Number(item.bgg_id)}">
      <a class="relevant-expansion-cover" href="${escapeHtml(item.url)}"
         target="_blank" rel="noopener noreferrer">
        ${item.cover_url
          ? `<img src="${escapeHtml(coverSrc(item.bgg_id, item.cover_url))}" alt="Cover di ${escapeHtml(item.title)}" loading="lazy" referrerpolicy="no-referrer">`
          : `<span class="cover-initials">${escapeHtml(initials(item.title))}</span>`}
      </a>
      <div class="relevant-expansion-copy">
        <div class="relevant-expansion-title-row">
          <strong>${escapeHtml(item.title)}</strong>
          <span class="badge ${item.owned ? "is-owned" : "is-missing"}">
            ${item.owned ? "✓ Posseduta" : "Non posseduta"}
          </span>
        </div>
        <small>${item.year_published || "Anno —"}</small>
        <a class="external-link" href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer">
          Apri su BGG ${icon("external")}
        </a>
      </div>
    </article>
  `;
}

async function loadRelevantExpansions(bggId) {
  const section = document.querySelector("#relevantExpansionsSection");
  const grid = document.querySelector("#relevantExpansionsGrid");
  if (!section || !grid) return;
  try {
    const payload = await api(`/api/games/${bggId}/expansions`);
    if (!section.isConnected || !grid.isConnected) return;
    const items = Array.isArray(payload.items) ? payload.items : [];
    setGameTabCount("espansioni", items.length, {hideEmpty: true});
    if (!items.length) {
      section.hidden = true;
      return;
    }
    section.hidden = false;
    grid.innerHTML = items.map(relevantExpansionCard).join("");
    const selected = new URLSearchParams(window.location.search).get("expansion");
    if (selected) {
      const card = grid.querySelector(`[data-expansion-id="${CSS.escape(selected)}"]`);
      if (card) {
        card.classList.add("is-highlighted");
        card.scrollIntoView({behavior: "smooth", block: "center"});
      }
    }
  } catch (_) {
    section.hidden = true;
    setGameTabCount("espansioni", 0, {hideEmpty: true});
  }
}

// ---------------------------------------------------------------------------
// Nuova scheda gioco: testata con copertina e dati, poi le schede.
// ---------------------------------------------------------------------------
const GAME_TABS = [
  ["panoramica", "Panoramica"],
  ["regole", "Regole"],
  ["partite", "Partite"],
  ["espansioni", "Espansioni"],
  ["video", "Video"],
];
// La scheda aperta resta tale quando la pagina dello stesso gioco si ridisegna (voto, partita, documento).
const openGameTab = {bggId: null, tab: "panoramica"};

function newHeroCover(cover, title) {
  return `
      <div class="nu-ambient" aria-hidden="true" ${cover ? `style="--cover:url('${escapeHtml(cover)}')"` : ""}></div>
      <div class="nu-game-cover game-summary-cover">
        <div class="detail-cover nu-box">
          ${cover
            ? `<img class="cover-image" src="${cover}" alt="Cover di ${escapeHtml(title)}" referrerpolicy="no-referrer">`
            : `<span class="cover-initials">${escapeHtml(initials(title))}</span>`}
        </div>
      </div>`;
}

function newFactsMarkup(game, poll) {
  const bgg = game.bgg || {};
  const voters = Number(bgg.users_rated) || 0;
  return `
        <dl class="nu-facts">
          ${playerChartMarkup(game, poll)}
          <div><dt>Durata</dt><dd>${escapeHtml(timeText(game))}</dd></div>
          <div><dt>Complessità</dt><dd>${bgg.average_weight ? `${formatNumber(bgg.average_weight, 2)} <small>/ 5</small>` : "—"}</dd></div>
          <div class="nu-fact-rating"><dt>Voto BGG</dt><dd>${bgg.average ? `<b aria-hidden="true">★</b> ${formatNumber(bgg.average, 1)}${voters ? ` <small title="${formatNumber(voters, 0)} votanti">${compactCount(voters)}</small>` : ""}` : "—"}</dd></div>
          <div class="nu-fact-minor"><dt>Età ufficiale</dt><dd>${escapeHtml(ageText(game))}</dd></div>
          ${bgg.language_dependence ? `<div class="nu-fact-minor"><dt>Dipendenza lingua</dt><dd title="${escapeHtml(bgg.language_dependence)}">${escapeHtml(languageDependenceText(bgg.language_dependence))}</dd></div>` : ""}
        </dl>`;
}

function newGameMore(game, categories = [], mechanics = []) {
  return `
      <aside class="nu-game-more" aria-label="Dettagli">
        <dl>
          <div class="nu-only-mobile"><dt>Età ufficiale</dt><dd>${escapeHtml(ageText(game))}</dd></div>
          <div class="nu-only-mobile"><dt>Dipendenza lingua</dt><dd>${escapeHtml(languageDependenceText(game.bgg?.language_dependence))}</dd></div>
          ${categories.length ? `<div><dt>Generi</dt><dd class="bgg-term-list">${bggTermChips(categories, {kind: "category"})}</dd></div>` : ""}
          ${mechanics.length ? `<div><dt>Meccaniche</dt><dd class="bgg-term-list">${bggTermChips(mechanics, {limit: 8, kind: "mechanic"})}</dd></div>` : ""}
        </dl>
        <a class="external-link game-bgg-link" href="https://boardgamegeek.com/boardgame/${game.bgg_id}"
           target="_blank" rel="noopener noreferrer">Apri su BoardGameGeek ${icon("external")}</a>
      </aside>`;
}

function newDetailMarkup(detail) {
  const {game, type, collection, metadata, categories, mechanics} = detail;
  const cover = metadata.cover_url ? coverSrc(game.bgg_id) : "";
  const meta = [game.year_published, type, collection.own ? "In ludoteca" : "Nel catalogo locale"].filter(Boolean);
  const panels = {
    panoramica: `
      <div class="nu-overview">
        ${detail.descriptionPanel}
        <section class="nu-recent" aria-labelledby="gameRecentTitle">
          <h2 id="gameRecentTitle">Ultime partite</h2>
          <div id="gameRecentPlays"><p class="muted" role="status">Caricamento…</p></div>
        </section>
      </div>`,
    regole: detail.rulesSection,
    partite: `<section class="nu-game-plays" id="gamePlaysPanel" aria-label="Partite registrate"><p class="muted" role="status">Caricamento…</p></section>`,
    espansioni: detail.expansionsSection,
    video: detail.tutorialsSection,
  };
  return `
    ${detailBackLink("/", "Torna alla ludoteca")}
    <section class="nu-game" data-box-host>
      ${newHeroCover(cover, game.title)}
      <header class="nu-game-head">
        <div class="nu-game-title">
          <h1>${escapeHtml(game.title)}</h1>
          <p class="nu-game-meta">${meta.map((item) => `<span>${escapeHtml(item)}</span>`).join("")}</p>
          <div class="game-title-rating" role="group" aria-label="Valutazione personale">
            ${starRatingMarkup(game.progress?.rating, {interactive: true})}
          </div>
        </div>
        ${newFactsMarkup(game, metadata.metadata?.player_poll)}
        <div class="nu-actions">
          <button class="button button-primary" id="gameAddPlay" type="button"
                  title="Registra una partita: il gioco risulterà giocato">${icon("plus")}<span>Registra partita</span></button>
          <button class="button button-ghost" id="gameAskRule" type="button">Chiedi una regola</button>
          <button class="button button-ghost" id="gameTable" type="button">Al tavolo</button>
        </div>
        <div class="nu-actions-minor game-primary-actions">
          <a class="game-quick-rulebook" id="gameQuickRulebook" target="_blank" rel="noopener noreferrer" hidden title="Apri regolamento">${icon("book")}<span>Apri regolamento</span></a>
          ${collection.own ? "" : `<button class="button button-ghost" id="addToLibrary" type="button">${icon("plus")} Aggiungi alla ludoteca</button>`}
          ${detail.stateActions}
        </div>
      </header>
      ${newGameMore(game, categories, mechanics)}
      <div class="nu-game-tabs" role="tablist" aria-label="Sezioni della scheda">
        ${GAME_TABS.map(([key, label]) => `<button type="button" role="tab" id="gameTab-${key}" data-game-tab="${key}"
          aria-controls="gamePanel-${key}" aria-selected="false" tabindex="-1">${label}<small></small></button>`).join("")}
      </div>
      <div class="nu-game-panels">
        ${GAME_TABS.map(([key]) => `<div role="tabpanel" id="gamePanel-${key}" aria-labelledby="gameTab-${key}" hidden>${panels[key]}</div>`).join("")}
      </div>
    </section>
  `;
}

function showGameTab(key, {reveal = false} = {}) {
  const tabs = [...document.querySelectorAll("[data-game-tab]")];
  const target = tabs.find((tab) => tab.dataset.gameTab === key && !tab.hidden) || tabs[0];
  if (!target) return;
  openGameTab.tab = target.dataset.gameTab;
  for (const tab of tabs) {
    const selected = tab === target;
    tab.setAttribute("aria-selected", String(selected));
    tab.tabIndex = selected ? 0 : -1;
    document.querySelector(`#gamePanel-${tab.dataset.gameTab}`).hidden = !selected;
  }
  const bar = target.parentElement;
  if (bar.scrollWidth > bar.clientWidth) bar.scrollTo({left: target.offsetLeft - 16});
  if (!reveal) return;
  // Con la barra agganciata in alto, il nuovo contenuto parte dal suo inizio.
  const hidden = document.querySelector(".nu-game-panels").getBoundingClientRect().top - bar.getBoundingClientRect().bottom;
  if (hidden < 0) window.scrollBy({top: hidden, behavior: "instant"});
}

// Conteggio accanto al nome della scheda; una scheda senza contenuti possibili sparisce.
function setGameTabCount(key, count, {hideEmpty = false} = {}) {
  const tab = document.querySelector(`[data-game-tab="${key}"]`);
  if (!tab) return;
  tab.querySelector("small").textContent = count ? formatNumber(count, 0) : "";
  tab.hidden = hideEmpty && !count;
  if (tab.hidden && openGameTab.tab === key) showGameTab("panoramica");
}

function bindGameTabs(bggId) {
  if (openGameTab.bggId !== Number(bggId)) Object.assign(openGameTab, {bggId: Number(bggId), tab: "panoramica"});
  if (new URLSearchParams(window.location.search).has("expansion")) openGameTab.tab = "espansioni";
  const tabs = [...document.querySelectorAll("[data-game-tab]")];
  for (const tab of tabs) {
    tab.addEventListener("click", () => showGameTab(tab.dataset.gameTab, {reveal: true}));
    tab.addEventListener("keydown", (event) => {
      const visible = tabs.filter((item) => !item.hidden);
      const index = visible.indexOf(tab);
      const next = {ArrowRight: visible[(index + 1) % visible.length], ArrowLeft: visible.at(index - 1),
        Home: visible[0], End: visible.at(-1)}[event.key];
      if (!next) return;
      event.preventDefault();
      showGameTab(next.dataset.gameTab, {reveal: true});
      next.focus({preventScroll: true});
    });
  }
  showGameTab(openGameTab.tab);
  document.querySelector("#gameAskRule").addEventListener("click", () => {
    showGameTab("regole");
    const question = document.querySelector("#ragQuestion");
    if (question && !question.disabled) question.focus();
    else document.querySelector("#gameTab-regole").focus();
  });
}

async function loadGamePlays(game, imported = 0) {
  const recent = document.querySelector("#gameRecentPlays");
  const panel = document.querySelector("#gamePlaysPanel");
  try {
    const [plays] = await Promise.all([api(`/api/plays?bgg_id=${game.bgg_id}&limit=100`), loadPlayerProfiles()]);
    if (!panel.isConnected) return;
    setGameTabCount("partite", plays.total);
    if (!plays.items.length) {
      const empty = `<p class="muted">Nessuna partita registrata${imported
        ? `; BoardGameGeek ne riporta ${formatNumber(imported, 0)}` : ""}.</p>`;
      recent.innerHTML = empty;
      panel.innerHTML = empty;
      return;
    }
    recent.innerHTML = groupPlaysByDay(plays.items).slice(0, 3).map(recentPlayLine).join("");
    panel.innerHTML = `<div class="plays-log">${playDiaryMarkup(plays.items, {showGame: false})}</div>
      <a class="nu-link" href="/plays?game=${game.bgg_id}" data-nav>Apri nel diario delle partite</a>`;
    bindPlayDiary(panel, plays.items, () => renderDetail(game.bgg_id));
  } catch (error) {
    if (!panel.isConnected) return;
    for (const node of [recent, panel]) showSectionError(node, `Partite: ${error.message}`, () => void loadGamePlays(game, imported));
  }
}

function recentPlayLine(day) {
  const game = day.games[0];
  return `<div class="nu-recent-line">
    <time datetime="${escapeHtml(day.date)}">${escapeHtml(playDate(day.date, {day: "numeric", month: "short"}))}</time>
    <div class="nu-play-result">${playScoresMarkup(game) || playResultSummary(game) || `<span class="muted">${game.plays.length === 1 ? "Esito non indicato" : `${game.plays.length} partite`}</span>`}</div>
    ${playAvatarsMarkup(game)}
  </div>`;
}

async function renderDetail(bggId) {
  app.innerHTML = `
    ${detailBackLink("/", "Torna alla ludoteca")}
    <section class="game-page game-page-loading ${isNewUi() ? "nu-game-loading" : ""}">
      <div class="game-summary-rail"><div class="skeleton"></div></div>
      <div class="game-main"><div class="skeleton"></div></div>
    </section>
  `;
  const loading = app.querySelector(".game-page-loading");
  try {
    const game = await api(`/api/games/${bggId}`);
    if (!loading.isConnected) return;

    const type = game.item_type === "expansion" ? "Espansione" : "Gioco base";
    const collection = game.collection || {};
    const bgg = game.bgg || {};
    const metadata = game.bgg_metadata || {};
    const italianDescription = String(game.description_it || "").trim();
    const aiDescription = String(game.description_ai?.text || "").trim();
    // An outdated AI text (e.g. after a prompt change) stays visible while the new one is written.
    const previousDescription = aiDescription ? "" : String(game.description_ai_previous || "").trim();
    const descriptionSource = aiDescription ? "ai" : previousDescription ? "previous" : italianDescription ? "translation" : "";
    const description = aiDescription || previousDescription || italianDescription
      ? escapeHtml(aiDescription || previousDescription || italianDescription)
      : escapeHtml(metadata.description || "Descrizione in preparazione…");
    const categories = [metadata.categories, metadata.metadata?.categories].find((value) => Array.isArray(value) && value.length) || [];
    const mechanics = Array.isArray(metadata.metadata?.mechanics) ? metadata.metadata.mechanics : [];
    const importedPlays = Number(game.progress?.imported_num_plays || 0);

    // Frammenti uguali nelle due interfacce: stessi id, quindi stesse funzioni.
    const stateActions = `
              <button class="game-state-icon ${game.progress?.completed ? "completion-button is-completed" : "completion-button"}"
                      id="toggleCompleted" type="button"
                      aria-pressed="${game.progress?.completed ? "true" : "false"}"
                      aria-label="${game.progress?.completed ? "Rimuovi completamento" : "Segna come completato"}"
                      title="${game.progress?.completed ? "Completato" : "Segna come completato"}">
                <span aria-hidden="true"><svg class="icon" aria-hidden="true"><use href="/static/icons.svg#i-crown"/></svg></span>
              </button>
              ${game.progress?.completed ? `
                <label class="completion-date-editor" for="completionDate">
                  <span>Completato il</span>
                  <input id="completionDate" type="date"
                         value="${escapeHtml(game.progress.completed_at || "")}"
                         max="${new Date().toISOString().slice(0, 10)}">
                </label>
                <button class="button button-ghost completion-date-save" id="saveCompletionDate" type="button">Salva data</button>
              ` : ""}
              ${collection.own ? `
                <button class="game-state-icon game-remove-library" id="removeFromLibrary" type="button"
                        aria-label="Rimuovi dalla ludoteca" title="Rimuovi dalla ludoteca">
                  ${icon("trash")}
                </button>
              ` : ""}
    `;
    const descriptionPanel = `
          <section class="game-description-panel">
            <div class="game-description-text" id="gameDescriptionText" data-source="${descriptionSource}">${description}</div>
            <p class="game-description-sources" id="gameDescriptionSources" ${aiDescription ? "" : "hidden"}>${escapeHtml(descriptionSourcesText(game.description_ai))}</p>
            <div class="game-description-actions">
              <button class="game-description-toggle" id="toggleDescription" type="button" aria-expanded="false" aria-controls="gameDescriptionText" hidden>Leggi tutto</button>
              <button class="button button-ghost" id="regenerateDescription" type="button" aria-label="Rigenera descrizione"
                      title="Riscrive la descrizione con il prompt e i provider attuali">${icon("refresh")}<span>Rigenera descrizione</span></button>
            </div>
          </section>
    `;
    const expansionsSection = `
          <section class="game-section relevant-expansions-section" id="relevantExpansionsSection" aria-labelledby="relevantExpansionsTitle">
            <div class="simple-rulebook-head">
              <h2 class="eyebrow section-eyebrow" id="relevantExpansionsTitle">Espansioni</h2>
            </div>
            <div class="relevant-expansions-grid" id="relevantExpansionsGrid">
              <div class="skeleton"></div><div class="skeleton"></div>
            </div>
          </section>
    `;
    const tutorialsSection = `
          <section class="game-section tutorial-videos-section" id="gameTutorials" aria-label="Video tutorial">
            <p class="muted" role="status">Caricamento video tutorial…</p>
          </section>`;
    const rulesSection = `
          <section class="game-section rules-workspace rules-simple" id="gameRules" aria-label="Regolamento">
            <p class="muted" role="status">Caricamento documenti…</p>
          </section>`;
    const mediaSections = tutorialsSection + rulesSection;

    const classicMarkup = () => `
      ${detailBackLink("/", "Torna alla ludoteca")}

      <section class="game-page game-centric-detail">
        <aside class="game-summary-rail" aria-label="Riepilogo gioco">
          <div class="game-summary-cover">
            <div class="detail-cover">
              ${metadata.cover_url
                ? `<img class="cover-image" src="${coverSrc(game.bgg_id)}" alt="Cover di ${escapeHtml(game.title)}" referrerpolicy="no-referrer">`
                : `<span class="cover-initials">${escapeHtml(initials(game.title))}</span>`}
              <div class="cover-rating-overlay" aria-label="Valutazione personale"
                   title="${game.progress?.rating ? `Il tuo voto: ${String(game.progress.rating).replace(".", ",")}/5` : "Non valutato"}">
                ${starRatingMarkup(game.progress?.rating, {interactive: true})}
              </div>
              ${bggRatingBadge(bgg)}
            </div>
          </div>

          <div class="game-summary-card">
            <div class="game-summary-badges">
              <span class="badge">${type}</span>
              ${collection.own ? '<span class="badge">✓ In ludoteca</span>' : '<span class="badge">Nel catalogo locale</span>'}
              ${game.year_published ? `<span class="badge">${game.year_published}</span>` : ""}
            </div>
            <dl class="game-summary-list game-facts-primary">
              ${playerChartMarkup(game, metadata.metadata?.player_poll)}
              <div><dt>Età ufficiale</dt><dd>${escapeHtml(ageText(game))}</dd></div>
              <div><dt>Durata</dt><dd>${escapeHtml(timeText(game))}</dd></div>
              <div><dt>Complessità</dt><dd>${bgg.average_weight ? `${formatNumber(bgg.average_weight, 2)} / 5` : "—"}</dd></div>
              <div><dt>Dipendenza lingua</dt><dd ${bgg.language_dependence ? `title="${escapeHtml(bgg.language_dependence)}"` : ""}>${escapeHtml(languageDependenceText(bgg.language_dependence))}</dd></div>
              ${categories.length ? `<div class="game-term-row"><dt>Generi</dt><dd class="bgg-term-list">${bggTermChips(categories, {kind: "category"})}</dd></div>` : ""}
              ${mechanics.length ? `<div class="game-term-row"><dt>Meccaniche</dt><dd class="bgg-term-list">${bggTermChips(mechanics, {limit: 8, kind: "mechanic"})}</dd></div>` : ""}
            </dl>
            <a class="external-link game-bgg-link"
               href="https://boardgamegeek.com/boardgame/${game.bgg_id}"
               target="_blank" rel="noopener noreferrer">Apri su BoardGameGeek ${icon("external")}</a>
          </div>
        </aside>

        <article class="game-main detail-main">
          <header class="game-header game-header-player">
            <div class="game-title-block">
              <h1>${escapeHtml(game.title)}</h1>
              <span class="game-title-meta">BGG #${game.bgg_id}</span>
              <div class="game-title-rating" aria-label="Valutazione personale">
                ${starRatingMarkup(game.progress?.rating, {interactive: true})}
              </div>
            </div>
            <div class="game-primary-actions">
              <div class="game-play-log-group ${game.progress?.played ? "is-played" : ""}">
                <button class="game-play-log" id="gameAddPlay" type="button"
                        title="Registra una partita: il gioco risulterà giocato">
                  ${icon("plus")}<span>Registra partita</span>
                </button>
                <a class="game-play-count" id="gamePlaysCount" href="/plays?game=${game.bgg_id}" data-nav hidden
                   title="Apri il diario delle partite di questo gioco"></a>
              </div>
              <button type="button" class="button button-ghost" id="gameTable">Al tavolo</button>
              <a class="game-quick-rulebook" id="gameQuickRulebook" target="_blank" rel="noopener noreferrer" hidden aria-label="Apri regolamento" title="Apri regolamento">${icon("book")}<span>Apri regolamento</span></a>
              ${collection.own ? "" : `<button class="button button-ghost" id="addToLibrary" type="button">${icon("plus")} Aggiungi alla ludoteca</button>`}
${stateActions}            </div>
          </header>

${descriptionPanel}
${expansionsSection}
${mediaSections}        </article>
      </section>
    `;
    const detail = {game, type, collection, bgg, metadata, categories, mechanics,
      stateActions, descriptionPanel, expansionsSection, tutorialsSection, rulesSection};
    app.innerHTML = isNewUi() ? newDetailMarkup(detail) : classicMarkup();
    if (isNewUi()) bindGameTabs(game.bgg_id);

    setupDescriptionClamp();
    document.querySelectorAll(".cover-rating-overlay .personal-stars, .game-title-rating .personal-stars").forEach((group) => {
      const preview = (value) => {
        group.classList.toggle("is-previewing", value !== null);
        group.querySelectorAll(".personal-star-control").forEach((control, index) => {
          const star = index + 1;
          control.classList.toggle("is-preview", value !== null && value >= star);
          control.classList.toggle("is-preview-half", value !== null && value === star - 0.5);
        });
      };
      group.querySelectorAll("[data-personal-rating]").forEach((button) => {
        button.addEventListener("mouseenter", () => preview(Number(button.dataset.personalRating)));
        button.addEventListener("focus", () => preview(Number(button.dataset.personalRating)));
      });
      group.addEventListener("mouseleave", () => preview(null));
      group.addEventListener("focusout", (event) => {
        if (!group.contains(event.relatedTarget)) preview(null);
      });
    });
    document.querySelectorAll("[data-personal-rating]").forEach((button) => {
      button.addEventListener("click", async () => {
        const selected = Number(button.dataset.personalRating);
        const next = Number(game.progress?.rating || 0) === selected ? null : selected;
        try {
          await api(`/api/games/${game.bgg_id}/personal-state`, {
            method: "PATCH",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({rating: next}),
          });
          showToast(next ? `Valutazione personale: ${next}/5.` : "Valutazione personale rimossa.");
          await renderDetail(game.bgg_id);
        } catch (error) {
          showToast(error.message, true);
        }
      });
    });
    document.querySelector("#toggleCompleted")?.addEventListener("click", async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        const next = !Boolean(game.progress?.completed);
        await api(`/api/games/${game.bgg_id}/completion`, {
          method: "PUT",
          headers: {"Content-Type": "application/json"},
          body: JSON.stringify({completed: next}),
        });
        showToast(next ? "Gioco segnato come completato." : "Completamento rimosso; resta giocato se applicabile.");
        await renderDetail(game.bgg_id);
      } catch (error) {
        showToast(error.message, true);
        button.disabled = false;
      }
    });
    document.querySelector("#removeFromLibrary")?.addEventListener("click", async (event) => {
      if (!window.confirm(`Rimuovere "${game.title}" dalla ludoteca? Regolamenti e partite restano salvati.`)) return;
      const button = event.currentTarget;
      button.disabled = true;
      try {
        await api(`/api/games/${game.bgg_id}/collection`, {method: "DELETE"});
        showToast("Gioco rimosso dalla ludoteca.");
        history.pushState({}, "", "/");
        await route();
      } catch (error) {
        showToast(error.message, true);
        button.disabled = false;
      }
    });
    document.querySelector("#saveCompletionDate")?.addEventListener("click", async (event) => {
      const button = event.currentTarget;
      const input = document.querySelector("#completionDate");
      const completedAt = String(input?.value || "").trim();
      if (!completedAt) {
        showToast("Seleziona una data di completamento.", true);
        input?.focus();
        return;
      }
      button.disabled = true;
      try {
        await api(`/api/games/${game.bgg_id}/completion`, {
          method: "PUT",
          headers: {"Content-Type": "application/json"},
          body: JSON.stringify({completed: true, completed_at: completedAt}),
        });
        showToast("Data di completamento aggiornata.");
        await renderDetail(game.bgg_id);
      } catch (error) {
        showToast(error.message, true);
        button.disabled = false;
      }
    });
    document.querySelector("#addToLibrary")?.addEventListener("click", async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        await api(`/api/reference/${game.bgg_id}/collection`, {method: "POST"});
        if (button.isConnected) await renderDetail(game.bgg_id);
      } catch (error) {
        showToast(error.message, true);
        button.disabled = false;
      }
    });
    void loadGameDocuments(document.querySelector("#gameRules"), game);
    void loadGameTutorials(document.querySelector("#gameTutorials"), game.bgg_id);
    document.querySelector("#regenerateDescription")?.addEventListener("click", () => {
      void regenerateGameDescription(game.bgg_id);
    });
    ensureGameDescription(game.bgg_id);
    void loadRelevantExpansions(game.bgg_id);
    if (isNewUi()) void loadGamePlays(game, importedPlays);
    else void refreshGamePlayCount(game, importedPlays);
    document.querySelector("#gameTable").onclick = () => startTable(game);
    document.querySelector("#gameAddPlay")?.addEventListener("click", () => {
      void openPlayDialog({
        bggId: game.bgg_id,
        title: game.title,
        // Logging a play can mark the game played or completed: reload the header too.
        onSaved: () => renderDetail(game.bgg_id),
      });
    });

    document.title = `${game.title} · BoardGameCompanion`;
  } catch (error) {
    if (!loading.isConnected) return;
    app.innerHTML = `
      ${detailBackLink("/", "Torna alla ludoteca")}
      <div class="empty">Impossibile caricare il gioco: ${escapeHtml(error.message)}</div>
    `;
    showToast(error.message, true);
  }
}

// Su mobile la descrizione è accorciata: «Leggi tutto» la apre per intero.
function setupDescriptionClamp() {
  const text = document.querySelector("#gameDescriptionText, #referenceDescriptionText");
  const toggle = document.querySelector("#toggleDescription");
  if (!text || !toggle) return;
  const update = () => {
    if (!toggle.isConnected) return;
    const expanded = text.classList.contains("is-expanded");
    toggle.hidden = !expanded && text.scrollHeight <= text.clientHeight + 4;
  };
  toggle.addEventListener("click", () => {
    const expanded = text.classList.toggle("is-expanded");
    toggle.setAttribute("aria-expanded", String(expanded));
    toggle.textContent = expanded ? "Riduci" : "Leggi tutto";
    if (!expanded) text.closest(".game-description-panel")?.scrollIntoView({block: "nearest"});
  });
  new MutationObserver(update).observe(text, {childList: true, characterData: true, subtree: true});
  window.addEventListener("resize", update, {passive: true});
  requestAnimationFrame(update);
}

function showSectionError(section, message, retry) {
  section.innerHTML = `<p class="integration-error" role="alert">${escapeHtml(message)}</p>
    <button class="button button-ghost" type="button">Riprova</button>`;
  section.querySelector("button").addEventListener("click", retry);
}

async function loadGameDocuments(section, game) {
  section.innerHTML = '<p class="muted" role="status">Caricamento documenti…</p>';
  let documents;
  try {
    const response = await api(`/api/games/${game.bgg_id}/documents`);
    documents = response.items || [];
  } catch (error) {
    if (section.isConnected) showSectionError(section, `Documenti: ${error.message}`, () => void loadGameDocuments(section, game));
    return;
  }
  if (!section.isConnected) return;
  setGameTabCount("regole", documents.length);
  const rulebooks = documents.filter((item) => item.document_type === "rulebook");
  const first = rulebooks.find((item) => item.source?.official && /^it(?:-|$)/i.test(item.language))
    || rulebooks.find((item) => item.source?.official) || rulebooks[0];
  const quick = document.querySelector("#gameQuickRulebook");
  if (first) {
    quick.href = `/api/documents/${encodeURIComponent(first.id)}/file`;
    quick.hidden = false;
  }
  section.innerHTML = `
    <div class="simple-rulebook-head">
      <h2 class="eyebrow section-eyebrow">Regolamento</h2>
    </div>
    <div class="simple-rulebook-actions">
      <button class="button ${rulebooks.length ? "button-ghost" : "button-primary"}" id="rulebookSearchAction" type="button">Cerca regolamento</button>
      ${rulebooks.length && !rulebooks.some((item) => /^it(?:-|$)/i.test(item.language))
        ? `<button class="button button-ghost" id="rulebookItalianAction" type="button">${icon("search")}<span>Cerca in italiano</span></button>` : ""}
      <button class="button button-ghost" id="addDocument" type="button">Carica PDF</button>
    </div>
    <p id="gameDiscoveryStatus" hidden></p>
    ${documents.length ? `<details id="gameDocumentsDisclosure" ${isNewUi() ? "open" : ""}>
      <summary>Documenti del gioco (${documents.length})</summary>
      <div class="game-document-list" id="gameDocumentList">${documents.map(documentCard).join("")}</div>
    </details>` : ""}
    <div class="simple-rulebook-status">
      <span class="rag-index-status" id="ragIndexStatus" role="status">Controllo disponibilità assistente…</span>
      <button class="button button-ghost rag-prepare-index" type="button" hidden>Riprova preparazione</button>
    </div>
    ${documents.length ? `<section class="rag-panel rag-panel-secondary simple-rag" id="ragPanel" data-index-busy="false">
      <form class="rag-query-form" id="ragQueryForm">
        <label class="rag-question-field">
          <span>Domanda sulle regole</span>
          <textarea id="ragQuestion" rows="3" maxlength="4000" required
            placeholder="Scrivi qui la tua domanda sulle regole…" disabled></textarea>
        </label>
        <select id="ragLanguage" hidden><option value="it">Italiano</option></select>
        <div class="rag-query-actions simple-rag-actions">
          <button class="button button-primary" id="ragAsk" type="submit" disabled>Chiedi</button>
        </div>
      </form>
      <div class="rag-result" id="ragResult" aria-live="polite"></div>
    </section>` : ""}
  `;
  section.querySelector("#addDocument").addEventListener("click", () => openDocumentDialog(game.bgg_id, game.title));
  setupRagPanel(game.bgg_id, documents);
  void setupGameDiscovery(game.bgg_id, game.title, documents);
}

async function loadGameTutorials(section, bggId) {
  section.innerHTML = '<p class="muted" role="status">Caricamento video tutorial…</p>';
  try {
    const tutorials = await api(`/api/games/${bggId}/tutorial-videos`);
    if (!section.isConnected) return;
    const items = tutorials.items || [];
    setGameTabCount("video", items.length);
    section.innerHTML = `
      <div class="simple-rulebook-head">
        <h2 class="eyebrow section-eyebrow">Video tutorial</h2>
        <button class="button button-ghost" id="tutorialDiscoveryAction" type="button">
          ${tutorials.configured ? (items.length ? "Aggiorna video" : "Cerca video") : "Configura YouTube API"}
        </button>
      </div>
      ${items.length ? `<div class="tutorial-video-grid">${items.map(tutorialVideoCard).join("")}</div>`
        : `<p class="tutorial-video-empty">${tutorials.configured ? "Nessun tutorial selezionato." : "Configura una chiave YouTube per cercare i tutorial."}</p>`}
      <p class="integration-error" role="alert" hidden></p>`;
    setupTutorialDiscovery(section, bggId, Boolean(tutorials.configured));
  } catch (error) {
    if (section.isConnected) showSectionError(section, `Video tutorial: ${error.message}`, () => void loadGameTutorials(section, bggId));
  }
}

function setupTutorialDiscovery(section, bggId, configured) {
  const button = section.querySelector("#tutorialDiscoveryAction");
  if (!button) return;
  button.addEventListener("click", async () => {
    if (!configured) {
      void openSettingsDialog("general");
      return;
    }
    button.disabled = true;
    button.textContent = "Ricerca video…";
    try {
      const result = await api(`/api/games/${bggId}/tutorial-videos/discover`, {
        method: "POST",
      });
      showToast(
        result.count
          ? `Tutorial aggiornati: ${result.count} video selezionati.`
          : "Nessun tutorial pertinente trovato.",
      );
      if (section.isConnected) await loadGameTutorials(section, bggId);
    } catch (error) {
      const status = section.querySelector("[role=alert]");
      status.hidden = false;
      status.textContent = error.message;
      button.disabled = false;
      button.textContent = "Riprova";
    }
  });
}

async function setupGameDiscovery(bggId, gameTitle, documentItems) {
  const status = document.querySelector("#gameDiscoveryStatus");
  const button = document.querySelector("#rulebookSearchAction");
  const gamePath = window.location.pathname;
  const googleUrl = googleRulebookSearchUrl(gameTitle);

  const setButtonState = (item) => {
    if (!button?.isConnected) return;
    const candidates = Number(item?.candidates_found || 0);
    const failures = Number(item?.provider_failures || 0);
    const completed = Boolean(item?.last_finished_at);
    const availability = item?.availability || null;
    const knownSourceMiss = completed && candidates === 0;
    const externalUrl = availability?.external_url || "";
    if (availability?.action === "open_external" && externalUrl) {
      button.dataset.mode = "external";
      button.dataset.externalUrl = externalUrl;
      button.innerHTML = `Apri manuale esterno ${icon("external")}`;
      return;
    }
    button.dataset.mode = knownSourceMiss && !availability ? "google" : "discovery";
    button.dataset.googleUrl = googleUrl;
    if (knownSourceMiss && availability) {
      button.textContent = "Riprova fonti ufficiali";
    } else if (knownSourceMiss) {
      button.innerHTML = `Cerca su Google ${icon("external")}`;
    } else if (failures > 0) {
      button.textContent = "Riprova ricerca automatica";
    } else if (candidates > 0) {
      button.textContent = "Aggiorna ricerca automatica";
    } else {
      button.textContent = "Cerca regolamento";
    }
  };

  const refresh = async () => {
    if (!status?.isConnected || window.location.pathname !== gamePath) return;
    try {
      const item = await api(`/api/games/${bggId}/rulebook-discovery`);
      if (!status.isConnected || window.location.pathname !== gamePath) return;
      const stored = documentItems.filter((value) => value.document_type === "rulebook");
      const italian = stored.filter((value) => String(value.language || "").split("-")[0] === "it");
      const fetched = stored.filter((value) => value.provenance?.ingest === "scheduled_rulebook_fetch");
      const candidates = Number(item.candidates_found || 0);
      const failures = Number(item.provider_failures || 0);
      const availability = item.availability || null;
      const availabilityText = availability?.label ? ` · Stato: ${availability.label}` : "";
      status.textContent = `PDF archiviati: ${stored.length} (${italian.length} IT; ${fetched.length} acquisiti automaticamente) · Fonti trovate: ${candidates} · Errori di ricerca: ${failures} · Ultima ricerca: ${item.last_finished_at || "mai"}${availabilityText}.`;
      if (availability?.detail) status.title = availability.detail;
      else status.removeAttribute("title");
      setButtonState(item);
    } catch (error) {
      if (status.isConnected) status.textContent = error.message;
      if (button?.isConnected) {
        button.dataset.mode = "discovery";
        button.textContent = error.status === 404 ? "Cerca regolamento" : "Riprova ricerca automatica";
      }
    }
  };

  const italianButton = document.querySelector("#rulebookItalianAction");
  italianButton?.addEventListener("click", async () => {
    italianButton.disabled = true;
    const label = italianButton.querySelector("span");
    label.textContent = "Cerco in italiano…";
    try {
      const result = await api(`/api/games/${bggId}/rulebook-italian-search`, {method: "POST"});
      const found = Number(result.candidates_found || 0);
      const downloaded = (result.acquisition || []).some((run) => run.outcome === "created" || run.outcome === "unchanged");
      showToast(downloaded
        ? "Regolamento italiano ufficiale scaricato dal sito dell'editore."
        : found
        ? `${found === 1 ? "Trovato un regolamento italiano: controllalo" : `Trovati ${found} regolamenti italiani: controllali`} in Fonti da verificare.`
        : "Nessun regolamento italiano trovato.");
      label.textContent = downloaded ? "Scaricato" : found ? "Trovato: da verificare" : "Riprova in italiano";
      if (downloaded) await renderDetail(bggId);
    } catch (error) {
      showToast(error.message, true);
      label.textContent = "Cerca in italiano";
    } finally {
      italianButton.disabled = false;
    }
  });

  button?.addEventListener("click", async () => {
    if (button.dataset.mode === "google") {
      const target = button.dataset.googleUrl || googleUrl;
      const opened = window.open(target, "_blank", "noopener,noreferrer");
      if (opened) opened.opener = null;
      return;
    }
    if (button.dataset.mode === "external") {
      const target = button.dataset.externalUrl;
      if (target) {
        const opened = window.open(target, "_blank", "noopener,noreferrer");
        if (opened) opened.opener = null;
      }
      return;
    }

    button.disabled = true;
    button.textContent = "Ricerca e acquisizione…";
    try {
      const result = await api(`/api/games/${bggId}/rulebook-acquire/run`, {method: "POST"});
      const discovery = result.discovery || {};
      const acquisition = result.acquisition || {};
      const found = Number(discovery.candidates_found || 0);
      const failures = Number(discovery.provider_failures || 0);
      const pending = (discovery.review_items || []).filter((value) => value.status === "pending").length;
      const runs = acquisition.results || [];
      const created = runs.filter((value) => value.outcome === "created").length;
      const unchanged = runs.filter((value) => value.outcome === "unchanged").length;
      const acquisitionFailed = runs.filter((value) => value.outcome === "failed").length;
      const availability = result.availability || discovery.availability || null;
      if (created) {
        showToast("Regolamento ufficiale acquisito. Indicizzazione avviata automaticamente.");
      } else if (unchanged) {
        showToast("Il regolamento ufficiale è già archiviato ed è stato verificato.");
      } else if (pending) {
        showToast(`Trovata ${pending === 1 ? "una fonte da verificare" : `${pending} fonti da verificare`}. Nessun PDF dubbio è stato scaricato automaticamente.`);
      } else if (acquisitionFailed) {
        showToast("Fonte ufficiale trovata, ma l'acquisizione del PDF non è riuscita. Puoi riprovare.", true);
      } else if (found) {
        showToast("Fonti trovate, ma nessuna soddisfa i criteri per l'acquisizione automatica.");
      } else if (availability?.label) {
        showToast(availability.label);
      } else if (failures) {
        showToast("Nessuna fonte trovata; alcune fonti note non hanno risposto. Premi di nuovo per cercare il PDF su Google.");
      } else {
        showToast("Nessuna fonte nota trovata. Premi di nuovo per cercare il PDF su Google.");
      }
      if (created && button.isConnected) await loadGameDocuments(button.closest("#gameRules"), {bgg_id: bggId, title: gameTitle});
      else await refresh();
    } catch (error) {
      showToast(error.message, true);
      await refresh();
    } finally {
      button.disabled = false;
    }
  });
  await refresh();
}
async function renderDiscovery() {
  app.innerHTML = '<div class="empty">Caricamento discovery…</div>';
  try {
    const data = await api("/api/rulebook-discovery?limit=500");
    app.innerHTML = `
      <section class="admin-page review-page">
        <div class="review-page-head admin-page-head">
          <div><h1>Ricerca regolamenti</h1><p class="muted catalog-page-summary">Cerca fonti per i giochi del catalogo e segui gli esiti delle acquisizioni</p></div>
          <button class="button button-primary" id="runDiscoveryBatch" type="button">Cerca su 5 giochi</button>
        </div>
        <div class="update-list">
          ${data.items.map((item) => `<article class="update-card">
            <div><strong>${escapeHtml(item.title)}</strong> <span class="badge">BGG #${item.bgg_id}</span></div>
            <p class="muted">${escapeHtml(item.status)} · ultimo: ${escapeHtml(item.last_finished_at || "mai")} · fonti trovate: ${item.candidates_found} · da verificare: ${item.review_items_created}</p>
            <p class="muted">${(item.providers || []).map((value) => `${escapeHtml(value.provider)}: ${escapeHtml(value.outcome)} (${value.candidate_count})`).join(" · ") || "Nessun provider ancora interrogato"}</p>
            ${item.last_error ? `<p class="integration-error">${escapeHtml(item.last_error)}</p>` : ""}
            <a class="external-link" href="/games/${item.bgg_id}" data-nav>Apri gioco ${icon("arrow-right")}</a>
          </article>`).join("") || '<div class="empty">Nessun gioco nel catalogo.</div>'}
        </div>
      </section>`;
    document.querySelector("#runDiscoveryBatch")?.addEventListener("click", async (event) => {
      event.currentTarget.disabled = true;
      try {
        const result = await api("/api/rulebook-discovery/run?limit=5", {method: "POST"});
        showToast(`Ricerca completata per ${result.attempted} giochi.`);
        await renderDiscovery();
      } catch (error) {
        showToast(error.message, true);
        event.currentTarget.disabled = false;
      }
    });
    document.title = "Ricerca regolamenti · BoardGameCompanion";
  } catch (error) {
    app.innerHTML = `<div class="empty">Impossibile caricare la ricerca regolamenti: ${escapeHtml(error.message)}</div>`;
  }
}

const REVIEW_PAGE_SIZE = 50;
let reviewPendingOffset = 0;
let reviewDecidedOffset = 0;


function reviewPager(data, section) {
  if (data.total <= data.limit) return "";
  const start = data.total ? data.offset + 1 : 0;
  const end = Math.min(data.offset + data.limit, data.total);
  const previousOffset = Math.max(0, data.offset - data.limit);
  const nextOffset = data.offset + data.limit;

  return `
    <div class="review-pagination">
      <span>${start}–${end} di ${data.total}</span>
      <div>
        <button class="button button-ghost review-page-button"
          data-review-section="${section}"
          data-review-offset="${previousOffset}"
          type="button" ${data.offset === 0 ? "disabled" : ""}>Precedente</button>
        <button class="button button-ghost review-page-button"
          data-review-section="${section}"
          data-review-offset="${nextOffset}"
          type="button" ${nextOffset >= data.total ? "disabled" : ""}>Successiva</button>
      </div>
    </div>
  `;
}


function reviewCard(item) {
  const candidate = item.candidate || {};
  const pending = item.status === "pending";
  const statusLabel = item.status === "approved"
    ? (item.decision_source === "policy" ? "Auto-approvato" : "Approvato")
    : item.status === "rejected" ? "Rifiutato" : "Da verificare";
  const source = String(candidate.source_kind || "unknown").replaceAll("_", " ");
  const reasons = (item.policy_reasons || [])
    .map((reason) => `<span class="review-reason">${escapeHtml(reason)}</span>`)
    .join("");

  return `
    <article class="review-card">
      <div class="review-card-head">
        <div>
          <p class="eyebrow">${escapeHtml(source)} · confidenza ${escapeHtml(candidate.confidence ?? "—")}</p>
          <h3><a href="/games/${item.bgg_id}" data-nav>${escapeHtml(item.game_title)}</a></h3>
        </div>
        <span class="review-status review-status-${escapeHtml(item.status)}">${statusLabel}</span>
      </div>
      <div class="review-meta">
        <span>${escapeHtml(candidate.language || "und")}</span>
        <span>${escapeHtml(candidate.document_type || "rulebook")}</span>
        <span>${candidate.official ? "ufficiale" : "non ufficiale"}</span>
      </div>
      <a class="review-url" href="${escapeHtml(candidate.url || "#")}" target="_blank" rel="noopener noreferrer">
        ${escapeHtml(candidate.url || "URL non disponibile")}
      </a>
      <div class="review-reasons">${reasons}</div>
      ${item.decision_note ? `<p class="review-note">${escapeHtml(item.decision_note)}</p>` : ""}
      ${pending ? `
        <div class="review-actions">
          <button class="button button-ghost review-decision" data-review-id="${item.id}" data-decision="rejected" type="button">Rifiuta</button>
          <button class="button button-primary review-decision" data-review-id="${item.id}" data-decision="approved" type="button">Approva</button>
        </div>
      ` : ""}
    </article>
  `;
}


async function decideReviewItem(reviewId, decision) {
  const buttons = document.querySelectorAll(`.review-decision[data-review-id="${reviewId}"]`);
  buttons.forEach((button) => { button.disabled = true; });
  try {
    await api(`/api/rulebook-reviews/${reviewId}/decision`, {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({decision}),
    });
    showToast(decision === "approved" ? "Candidato approvato." : "Candidato rifiutato.");
    await renderReviews();
  } catch (error) {
    showToast(error.message, true);
    if (error.status === 409) {
      await renderReviews();
      return;
    }
    buttons.forEach((button) => { button.disabled = false; });
  }
}


async function renderReviews({reset = false} = {}) {
  if (reset) {
    reviewPendingOffset = 0;
    reviewDecidedOffset = 0;
  }
  app.innerHTML = '<div class="empty">Caricamento fonti da verificare…</div>';
  try {
    const [pendingData, decidedData] = await Promise.all([
      api(`/api/rulebook-reviews?status=pending&limit=${REVIEW_PAGE_SIZE}&offset=${reviewPendingOffset}`),
      api(`/api/rulebook-reviews?status=decided&limit=${REVIEW_PAGE_SIZE}&offset=${reviewDecidedOffset}`),
    ]);

    if (pendingData.total === 0) {
      reviewPendingOffset = 0;
    } else if (reviewPendingOffset >= pendingData.total) {
      reviewPendingOffset = Math.floor((pendingData.total - 1) / REVIEW_PAGE_SIZE) * REVIEW_PAGE_SIZE;
      return renderReviews();
    }
    if (decidedData.total === 0) {
      reviewDecidedOffset = 0;
    } else if (reviewDecidedOffset >= decidedData.total) {
      reviewDecidedOffset = Math.floor((decidedData.total - 1) / REVIEW_PAGE_SIZE) * REVIEW_PAGE_SIZE;
      return renderReviews();
    }

    const corruptCount = (pendingData.corrupt_count || 0) + (decidedData.corrupt_count || 0);
    const corruptWarning = corruptCount
      ? `<div class="review-warning">${corruptCount} record corrotti sono stati esclusi da questa pagina.</div>`
      : "";

    app.innerHTML = `
      <section class="admin-page review-page">
        <div class="review-page-head admin-page-head">
          <div>
            <h1>Fonti da verificare</h1>
            <p class="muted catalog-page-summary">Esamina i candidati ai regolamenti e conferma quali fonti sono affidabili</p>
          </div>
          <span class="review-counter">${pendingData.total} da verificare</span>
        </div>

        ${corruptWarning}

        <h2 class="section-title">In attesa di decisione</h2>
        <div class="review-list">
          ${pendingData.items.length ? pendingData.items.map(reviewCard).join("") : '<div class="empty">Nessun candidato in attesa.</div>'}
        </div>
        ${reviewPager(pendingData, "pending")}

        <h2 class="section-title review-decided-title">Decisioni recenti</h2>
        <div class="review-list">
          ${decidedData.items.length ? decidedData.items.map(reviewCard).join("") : '<div class="empty">Nessuna decisione registrata.</div>'}
        </div>
        ${reviewPager(decidedData, "decided")}
      </section>
    `;

    document.querySelectorAll(".review-decision").forEach((button) => {
      button.addEventListener("click", () => {
        void decideReviewItem(button.dataset.reviewId, button.dataset.decision);
      });
    });
    document.querySelectorAll(".review-page-button").forEach((button) => {
      button.addEventListener("click", () => {
        const offset = Number(button.dataset.reviewOffset || 0);
        if (button.dataset.reviewSection === "pending") {
          reviewPendingOffset = offset;
        } else {
          reviewDecidedOffset = offset;
        }
        void renderReviews();
      });
    });
    document.title = "Fonti da verificare · BoardGameCompanion";
  } catch (error) {
    app.innerHTML = `<div class="empty">Impossibile caricare la coda: ${escapeHtml(error.message)}</div>`;
    showToast(error.message, true);
  }
}



const UPDATE_PAGE_SIZE = 50;
const UPDATE_REFRESH_MS = 30_000;
let updateOffset = 0;
let updateRefreshTimer = null;


function clearUpdateRefresh() {
  if (updateRefreshTimer !== null) {
    window.clearTimeout(updateRefreshTimer);
    updateRefreshTimer = null;
  }
}


function scheduleUpdateRefresh() {
  clearUpdateRefresh();
  if (!/^\/updates\/?$/.test(window.location.pathname)) return;
  updateRefreshTimer = window.setTimeout(() => {
    updateRefreshTimer = null;
    void renderUpdates();
  }, UPDATE_REFRESH_MS);
}


function formatUpdateTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("it-IT", {
    dateStyle: "short",
    timeStyle: "short",
  });
}


function formatUpdateInterval(seconds) {
  const value = Number(seconds || 0);
  if (value < 3600) {
    const minutes = Math.max(1, Math.round(value / 60));
    return minutes === 1 ? "1 minuto" : `${minutes} minuti`;
  }
  if (value % 86400 === 0) {
    const days = value / 86400;
    return days === 1 ? "1 giorno" : `${days} giorni`;
  }
  const hours = Math.max(1, Math.round(value / 3600));
  return hours === 1 ? "1 ora" : `${hours} ore`;
}


function updateIntervalOptions(current) {
  const presets = [
    [86400, "Ogni giorno"],
    [604800, "Ogni 7 giorni"],
    [2592000, "Ogni 30 giorni"],
    [7776000, "Ogni 90 giorni"],
  ];
  const values = new Set(presets.map(([value]) => value));
  const options = presets.map(([value, label]) => (
    `<option value="${value}" ${Number(current) === value ? "selected" : ""}>${label}</option>`
  ));
  if (!values.has(Number(current))) {
    options.unshift(
      `<option value="${Number(current)}" selected>${escapeHtml(formatUpdateInterval(current))}</option>`
    );
  }
  return options.join("");
}


function updateStatus(target) {
  if (target.leased) return ["In esecuzione", "running"];
  if (!target.enabled) return ["In pausa", "paused"];
  if (target.last_outcome === "failed") return ["Errore", "failed"];
  if (target.last_outcome === "created") return ["Nuova versione", "created"];
  if (target.last_outcome === "unchanged") return ["Invariato", "unchanged"];
  return ["In attesa", "pending"];
}


function updateCard(target) {
  const [statusLabel, statusClass] = updateStatus(target);
  const source = String(target.source_kind || "unknown").replaceAll("_", " ");
  const failure = target.last_outcome === "failed" && target.last_failure_message
    ? `<div class="update-failure">${escapeHtml(target.last_failure_message)}</div>`
    : "";
  const hash = target.last_sha256
    ? `<span>SHA ${escapeHtml(target.last_sha256.slice(0, 12))}…</span>`
    : "";

  return `
    <article class="update-card" data-update-review-id="${escapeHtml(target.review_item_id)}">
      <div class="update-card-head">
        <div>
          <p class="eyebrow">${escapeHtml(source)} · ${escapeHtml(target.provider || "provider")}</p>
          <h3><a href="/games/${target.bgg_id}" data-nav>${escapeHtml(target.game_title)}</a></h3>
        </div>
        <span class="update-status update-status-${statusClass}">${statusLabel}</span>
      </div>
      <a class="review-url" href="${escapeHtml(target.url || "#")}" target="_blank" rel="noopener noreferrer">
        ${escapeHtml(target.url || "URL non disponibile")}
      </a>
      <div class="update-facts">
        <span>Prossimo check: <strong>${formatUpdateTime(target.next_check_at)}</strong></span>
        <span>Ultimo check: <strong>${formatUpdateTime(target.last_checked_at)}</strong></span>
        <span>Fallimenti consecutivi: <strong>${Number(target.consecutive_failures || 0)}</strong></span>
        ${hash}
      </div>
      ${failure}
      <div class="update-actions">
        <label class="update-interval-field">
          <span>Intervallo</span>
          <select class="update-interval" data-review-id="${escapeHtml(target.review_item_id)}" ${target.leased ? "disabled" : ""}>
            ${updateIntervalOptions(target.interval_seconds)}
          </select>
        </label>
        <button
          class="button button-ghost update-toggle"
          data-review-id="${escapeHtml(target.review_item_id)}"
          data-enabled="${target.enabled ? "true" : "false"}"
          type="button"
          ${target.leased ? "disabled" : ""}
        >${target.enabled ? "Pausa" : "Riprendi"}</button>
        <button
          class="button button-primary update-run"
          data-review-id="${escapeHtml(target.review_item_id)}"
          type="button"
          ${target.leased ? "disabled" : ""}
        >Controlla ora</button>
      </div>
    </article>
  `;
}


function updatePager(data) {
  if (data.total <= data.limit) return "";
  const start = data.total ? data.offset + 1 : 0;
  const end = Math.min(data.offset + data.limit, data.total);
  return `
    <div class="review-pagination">
      <span>${start}–${end} di ${data.total}</span>
      <div>
        <button class="button button-ghost update-page-button"
          data-update-offset="${Math.max(0, data.offset - data.limit)}"
          type="button" ${data.offset === 0 ? "disabled" : ""}>Precedente</button>
        <button class="button button-ghost update-page-button"
          data-update-offset="${data.offset + data.limit}"
          type="button" ${data.offset + data.limit >= data.total ? "disabled" : ""}>Successiva</button>
      </div>
    </div>
  `;
}


async function runUpdateNow(reviewId) {
  const button = document.querySelector(`.update-run[data-review-id="${reviewId}"]`);
  if (button) {
    button.disabled = true;
    button.textContent = "Controllo…";
  }
  try {
    const result = await api(`/api/rulebook-updates/${reviewId}/run`, {
      method: "POST",
    });
    const message = result.outcome === "failed"
      ? `Controllo completato con errore: ${result.failure_code || "errore"}.`
      : result.outcome === "created"
        ? "Nuova versione archiviata."
        : "Documento invariato.";
    showToast(message, result.outcome === "failed");
    await renderUpdates();
  } catch (error) {
    showToast(error.message, true);
    await renderUpdates();
  }
}


async function toggleUpdate(reviewId, enabled) {
  try {
    await api(`/api/rulebook-updates/${reviewId}`, {
      method: "PATCH",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({enabled: !enabled}),
    });
    showToast(enabled ? "Aggiornamenti regolamenti in pausa." : "Aggiornamenti regolamenti riattivati.");
    await renderUpdates();
  } catch (error) {
    showToast(error.message, true);
  }
}


async function changeUpdateInterval(reviewId, intervalSeconds) {
  try {
    await api(`/api/rulebook-updates/${reviewId}`, {
      method: "PATCH",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({interval_seconds: Number(intervalSeconds)}),
    });
    showToast("Intervallo aggiornato.");
    await renderUpdates();
  } catch (error) {
    showToast(error.message, true);
    await renderUpdates();
  }
}


async function renderUpdates({reset = false} = {}) {
  clearUpdateRefresh();
  if (reset) updateOffset = 0;
  app.innerHTML = '<div class="empty">Caricamento aggiornamenti rulebook…</div>';
  try {
    const data = await api(
      `/api/rulebook-updates?limit=${UPDATE_PAGE_SIZE}&offset=${updateOffset}`
    );
    if (data.total === 0) {
      updateOffset = 0;
    } else if (updateOffset >= data.total) {
      updateOffset = Math.floor((data.total - 1) / UPDATE_PAGE_SIZE) * UPDATE_PAGE_SIZE;
      return renderUpdates();
    }

    const worker = data.worker || {};
    const workerLabel = worker.enabled
      ? `Controllo automatico attivo · coda ogni ${escapeHtml(formatUpdateInterval(worker.poll_seconds || 60))}`
      : "Controllo automatico disattivato";
    const corruptWarning = data.corrupt_count
      ? `<div class="review-warning">${data.corrupt_count} target collegati a review corrotte sono stati esclusi da questa pagina.</div>`
      : "";

    app.innerHTML = `
      <section class="admin-page update-page">
        <div class="review-page-head admin-page-head">
          <div>
            <h1>Aggiornamenti regolamenti</h1>
            <p class="muted catalog-page-summary">Monitora le fonti approvate e controlla quando sono disponibili nuove versioni</p>
          </div>
          <span class="review-counter">${data.total} monitorati</span>
        </div>
        <div class="update-worker-state ${worker.enabled ? "" : "disabled"}">
          ${workerLabel}
        </div>
        ${corruptWarning}
        <div class="update-list">
          ${data.items.length
            ? data.items.map(updateCard).join("")
            : '<div class="empty">Nessun candidato approvato da monitorare.</div>'}
        </div>
        ${updatePager(data)}
      </section>
    `;

    document.querySelectorAll(".update-run").forEach((button) => {
      button.addEventListener("click", () => {
        void runUpdateNow(button.dataset.reviewId);
      });
    });
    document.querySelectorAll(".update-toggle").forEach((button) => {
      button.addEventListener("click", () => {
        void toggleUpdate(
          button.dataset.reviewId,
          button.dataset.enabled === "true",
        );
      });
    });
    document.querySelectorAll(".update-interval").forEach((select) => {
      select.addEventListener("change", () => {
        void changeUpdateInterval(select.dataset.reviewId, select.value);
      });
    });
    document.querySelectorAll(".update-page-button").forEach((button) => {
      button.addEventListener("click", () => {
        updateOffset = Number(button.dataset.updateOffset || 0);
        void renderUpdates();
      });
    });
    document.title = "Aggiornamenti regolamenti · BoardGameCompanion";
    scheduleUpdateRefresh();
  } catch (error) {
    app.innerHTML = `<div class="empty">Impossibile caricare gli aggiornamenti: ${escapeHtml(error.message)}</div>`;
    showToast(error.message, true);
    scheduleUpdateRefresh();
  }
}



// Assistente AI: conversation kept for the browser session, never on the server.
const ASSISTANT_STORAGE_KEY = "bgc.assistant";
const ASSISTANT_CONVERSATIONS_KEY = "bgc.assistant.conversations";
const ASSISTANT_MAX_CONVERSATIONS = 30;
// Example pool: four are drawn each time the page opens. The scope is the one the question needs.
const assistantExamplePool = [
  ["Un gioco semplice per 2 persone, massimo 45 minuti.", "library"],
  ["Suggeriscimi un cooperativo per 3-4 persone, non troppo impegnativo.", "library"],
  ["Crea una lista di giochi adatti a una serata con amici che non giocano spesso.", "library"],
  ["Cosa posso giocare stasera in 5, in meno di un'ora?", "library"],
  ["Quali giochi della mia ludoteca sono adatti a un bambino di 8 anni?", "library"],
  ["Un gioco impegnativo da solitario per un pomeriggio libero.", "library"],
  ["Prepara una lista di party game per gruppi numerosi.", "library"],
  ["Quale gioco non ho ancora giocato e vale la pena provare per primo?", "library"],
  ["Un gioco con poco testo da giocare con amici che non parlano italiano.", "library"],
  ["Che differenze ci sono tra Brass: Birmingham e Ark Nova? Quale mi consigli?", "all"],
  ["Cosa somiglia ai miei giochi preferiti ma non è ancora nella ludoteca?", "all"],
  ["Un gioco di piazzamento lavoratori da comprare che manca nella mia collezione.", "catalog"],
  ["Quale gioco cooperativo per 2 comprare come regalo?", "catalog"],
  ["Un gioco da 2 giocatori molto apprezzato su BGG che non possiedo.", "catalog"],
  ["Mi consigli un gioco leggero ma profondo da portare in vacanza?", "all"],
  ["Spiegami in breve come funziona Spirit Island e a chi piace.", "all"],
];

function assistantScopeFromSources(library, catalog) {
  if (library && catalog) return "all";
  return catalog ? "catalog" : "library";
}

function assistantRandomExamples(count = 4) {
  const pool = [...assistantExamplePool];
  for (let index = pool.length - 1; index > 0; index -= 1) {
    const other = Math.floor(Math.random() * (index + 1));
    [pool[index], pool[other]] = [pool[other], pool[index]];
  }
  // Keep the mix: mostly library questions, at least one about titles not owned.
  const notOwned = pool.find(([, scope]) => scope !== "library");
  const picked = pool.filter((item) => item !== notOwned).slice(0, count - 1);
  return [...picked, notOwned].filter(Boolean);
}

function loadAssistantConversations() {
  try {
    const stored = JSON.parse(window.localStorage.getItem(ASSISTANT_CONVERSATIONS_KEY) || "[]");
    return Array.isArray(stored) ? stored.filter((item) => item && item.id && Array.isArray(item.turns)) : [];
  } catch (_) {
    return [];
  }
}

const assistantState = (() => {
  const conversations = loadAssistantConversations();
  try {
    const stored = JSON.parse(window.sessionStorage.getItem(ASSISTANT_STORAGE_KEY) || "{}");
    const current = conversations.find((item) => item.id === stored.conversationId);
    return {
      scope: ["all", "catalog"].includes(stored.scope) ? stored.scope : "library",
      conversationId: current ? current.id : "",
      turns: current ? current.turns.slice(-20) : (Array.isArray(stored.turns) ? stored.turns.slice(-20) : []),
      busy: false,
      examples: assistantRandomExamples(),
    };
  } catch (_) {
    return {scope: "library", conversationId: "", turns: [], busy: false, examples: assistantRandomExamples()};
  }
})();

function saveAssistantState() {
  try {
    window.sessionStorage.setItem(
      ASSISTANT_STORAGE_KEY,
      JSON.stringify({scope: assistantState.scope, conversationId: assistantState.conversationId}),
    );
    const turns = assistantState.turns.filter((turn) => !turn.pending);
    if (!turns.some((turn) => turn.role === "user")) return;
    const conversations = loadAssistantConversations();
    if (!assistantState.conversationId) {
      assistantState.conversationId = `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      window.sessionStorage.setItem(
        ASSISTANT_STORAGE_KEY,
        JSON.stringify({scope: assistantState.scope, conversationId: assistantState.conversationId}),
      );
    }
    const firstQuestion = turns.find((turn) => turn.role === "user")?.text || "Conversazione";
    const entry = {
      id: assistantState.conversationId,
      title: firstQuestion.slice(0, 90),
      scope: assistantState.scope,
      updatedAt: new Date().toISOString(),
      turns: turns.slice(-20),
    };
    const existing = conversations.find((item) => item.id === entry.id);
    // Opening an old conversation or changing scope must not move it to the top.
    const next = existing && JSON.stringify(existing.turns) === JSON.stringify(entry.turns)
      ? conversations.map((item) => (item.id === entry.id ? {...existing, scope: entry.scope} : item))
      : [entry, ...conversations.filter((item) => item.id !== entry.id)].slice(0, ASSISTANT_MAX_CONVERSATIONS);
    window.localStorage.setItem(ASSISTANT_CONVERSATIONS_KEY, JSON.stringify(next));
  } catch (_) {
    // Storage full or disabled: the conversation just won't survive a reload.
  }
}

function renderAssistantConversations() {
  const target = document.querySelector("#assistantConversations");
  if (!target) return;
  const conversations = loadAssistantConversations();
  const count = document.querySelector("#assistantConversationCount");
  if (count) count.textContent = conversations.length ? String(conversations.length) : "";
  target.innerHTML = conversations.length
    ? conversations.map((item) => {
        const when = new Date(item.updatedAt);
        const date = Number.isNaN(when.getTime()) ? "" : when.toLocaleDateString("it-IT", {day: "numeric", month: "short"});
        const answers = item.turns.filter((turn) => turn.role === "user").length;
        return `
          <li class="assistant-conversation ${item.id === assistantState.conversationId ? "is-active" : ""}">
            <button class="assistant-conversation-open" type="button" data-assistant-conversation="${escapeHtml(item.id)}"
                    aria-current="${item.id === assistantState.conversationId ? "true" : "false"}">
              <strong>${escapeHtml(item.title)}</strong>
              <small>${escapeHtml([date, `${answers} ${answers === 1 ? "domanda" : "domande"}`].filter(Boolean).join(" · "))}</small>
            </button>
            <button class="assistant-conversation-delete" type="button" data-assistant-conversation-delete="${escapeHtml(item.id)}"
                    aria-label="Elimina la conversazione «${escapeHtml(item.title)}»" title="Elimina">${icon("close")}</button>
          </li>`;
      }).join("")
    : '<li class="assistant-conversations-empty">Le conversazioni si salvano qui automaticamente.</li>';
  target.querySelectorAll("[data-assistant-conversation]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (assistantState.busy) return;
      const conversation = loadAssistantConversations().find((item) => item.id === button.dataset.assistantConversation);
      if (!conversation) return;
      assistantState.conversationId = conversation.id;
      assistantState.turns = conversation.turns.slice(-20);
      setAssistantScope(conversation.scope || "library");
      await refreshAssistantRecommendations();
      renderAssistantThread();
      renderAssistantConversations();
      document.querySelector("#assistantQuestion")?.focus();
    });
  });
  target.querySelectorAll("[data-assistant-conversation-delete]").forEach((button) => {
    button.addEventListener("click", () => {
      const id = button.dataset.assistantConversationDelete;
      const next = loadAssistantConversations().filter((item) => item.id !== id);
      window.localStorage.setItem(ASSISTANT_CONVERSATIONS_KEY, JSON.stringify(next));
      if (id === assistantState.conversationId && !assistantState.busy) {
        assistantState.conversationId = "";
        assistantState.turns = [];
        saveAssistantState();
        renderAssistantThread();
      }
      renderAssistantConversations();
      showToast("Conversazione eliminata.");
    });
  });
}

function assistantHistoryPayload() {
  return assistantState.turns
    .filter((turn) => !turn.error)
    .slice(-8)
    .map((turn) => {
      if (turn.role === "user") return {role: "user", text: turn.text};
      const titles = (turn.payload?.recommendations || []).map((item) => item.title);
      return {
        role: "assistant",
        text: [turn.payload?.answer || "", titles.length ? `Titoli proposti: ${titles.join(", ")}` : ""]
          .filter(Boolean).join("\n").slice(0, 3500),
      };
    });
}

function assistantRecommendationCard(item) {
  const game = {
    bgg_id: Number(item.bgg_id),
    title: item.title,
    players: item.players || {},
    play_time: item.minutes || {},
    collection: {own: Boolean(item.owned)},
  };
  const open = gameOpenAttributes(game, item.in_catalog || item.owned ? null : item);
  const facts = [
    playerText(game) !== "—" ? `${playerText(game)} gioc.` : "",
    timeText(game) !== "—" ? timeText(game) : "",
    item.weight ? `peso ${formatNumber(item.weight, 1)}` : "",
    item.rating ? `★ ${formatNumber(item.rating, 1)}` : "",
  ].filter(Boolean).join(" · ");
  const reference = {
    bgg_id: item.bgg_id, name: item.title, year_published: "", thumbnail_url: "", owned: Boolean(item.owned),
  };
  return `
    <article class="assistant-game">
      <${open.tag} class="assistant-game-open" ${open.attrs} aria-label="Apri ${escapeHtml(item.title)}">
        <span class="assistant-game-cover"><img src="${coverSrc(item.bgg_id)}" alt="" loading="lazy" referrerpolicy="no-referrer"><span>${escapeHtml(initials(item.title))}</span></span>
        <span class="assistant-game-copy">
          <strong>${escapeHtml(item.title)}</strong>
          ${facts ? `<small>${escapeHtml(facts)}</small>` : ""}
          <span class="assistant-game-reason">${escapeHtml(item.reason)}</span>
        </span>
      </${open.tag}>
      <span class="assistant-game-actions">${referenceActionButtons(reference)}</span>
    </article>
  `;
}

function assistantTurnMarkup(turn, index) {
  if (turn.role === "user") {
    return `<div class="assistant-message is-user"><p>${escapeHtml(turn.text)}</p></div>`;
  }
  if (turn.error) {
    return `<div class="assistant-message is-assistant"><div class="integration-error">${escapeHtml(turn.error)}</div></div>`;
  }
  const payload = turn.payload || {};
  const items = payload.recommendations || [];
  const owned = items.filter((item) => item.owned);
  const missing = items.filter((item) => !item.owned);
  const listBar = payload.list_name ? `
    <div class="assistant-list-bar">
      <span>${icon("list")}<span>Lista proposta: <strong>${escapeHtml(payload.list_name)}</strong> · ${items.length} ${items.length === 1 ? "gioco" : "giochi"}</span></span>
      <span class="assistant-list-actions">
        ${owned.length ? `<button class="button button-primary" type="button" data-assistant-create-list="${index}" ${turn.listCreated ? "disabled" : ""}>${turn.listCreated ? "Lista creata" : `Crea lista (${owned.length})`}</button>` : ""}
        ${missing.length ? `<button class="button button-ghost" type="button" data-assistant-wishlist="${index}" ${turn.wishlistAdded ? "disabled" : ""}>${turn.wishlistAdded ? "In wishlist" : `Non posseduti in wishlist (${missing.length})`}</button>` : ""}
        ${turn.listCreated ? `<a class="button button-ghost" href="/lists" data-nav>Apri Liste</a>` : ""}
      </span>
      ${owned.length && missing.length ? '<small class="muted">Le liste contengono solo giochi posseduti: gli altri possono andare in wishlist.</small>' : ""}
    </div>
  ` : "";
  return `
    <div class="assistant-message is-assistant">
      <p class="assistant-answer">${escapeHtml(payload.answer || "")}</p>
      ${items.length ? `<div class="assistant-games">${items.map(assistantRecommendationCard).join("")}</div>` : ""}
      ${listBar}
      ${payload.provider ? `<small class="assistant-provider">${escapeHtml({all: "Ludoteca + catalogo BGG", catalog: "Solo catalogo BGG"}[payload.scope] || "Solo ludoteca")} · ${escapeHtml(payload.provider)}${payload.model ? ` · ${escapeHtml(payload.model)}` : ""}</small>` : ""}
    </div>
  `;
}

async function refreshAssistantRecommendations() {
  const turns = assistantState.turns;
  const recommendations = turns.flatMap((turn) => turn.payload?.recommendations || []);
  if (!recommendations.length) return;
  const params = new URLSearchParams();
  const ids = new Set(recommendations.map((item) => Number(item.bgg_id)).filter((id) => id > 0));
  [...ids].slice(0, 250).forEach((id) => params.append("bgg_id", id));
  const [ownership] = await Promise.all([
    api(`/api/library/ownership?${params}`).catch(() => null),
    refreshWishlistIndex().catch(() => null),
  ]);
  if (!ownership || turns !== assistantState.turns) return;
  for (const item of recommendations) {
    item.in_catalog = Object.hasOwn(ownership, item.bgg_id);
    item.owned = item.in_catalog && ownership[item.bgg_id];
  }
}

function renderAssistantThread() {
  const thread = document.querySelector("#assistantThread");
  if (!thread) return;
  if (!assistantState.turns.length && !assistantState.busy) {
    thread.innerHTML = `
      <div class="assistant-empty">
        <p>Chiedi un consiglio per la prossima partita, fai domande su un gioco, posseduto o no, o fatti preparare una lista.</p>
        <div class="assistant-examples" aria-label="Esempi">
          ${assistantState.examples.map(([text, scope]) => `<button type="button" data-assistant-example="${escapeHtml(text)}" data-assistant-example-scope="${scope}">${escapeHtml(text)}</button>`).join("")}
        </div>
      </div>
    `;
  } else {
    thread.innerHTML = assistantState.turns.map(assistantTurnMarkup).join("")
      + (assistantState.busy ? '<div class="assistant-message is-assistant"><p class="assistant-thinking">Sto pensando…</p></div>' : "");
  }
  bindWishlistActions(thread);
  bindReferenceActions(thread);
  thread.querySelectorAll("[data-assistant-example]").forEach((button) => {
    button.addEventListener("click", () => {
      setAssistantScope(button.dataset.assistantExampleScope || "library");
      const input = document.querySelector("#assistantQuestion");
      if (!input) return;
      input.value = button.dataset.assistantExample || "";
      input.focus();
    });
  });
  thread.querySelectorAll("[data-assistant-create-list]").forEach((button) => {
    button.addEventListener("click", () => void createAssistantList(Number(button.dataset.assistantCreateList), button));
  });
  thread.querySelectorAll("[data-assistant-wishlist]").forEach((button) => {
    button.addEventListener("click", () => void addAssistantWishlist(Number(button.dataset.assistantWishlist), button));
  });
  const last = thread.lastElementChild;
  if (assistantState.turns.length) last?.scrollIntoView({block: "nearest", behavior: "smooth"});
}

function setAssistantScope(scope) {
  assistantState.scope = ["all", "catalog"].includes(scope) ? scope : "library";
  saveAssistantState();
  const active = {
    library: assistantState.scope !== "catalog",
    catalog: assistantState.scope !== "library",
  };
  document.querySelectorAll("[data-assistant-source]").forEach((box) => {
    const on = active[box.dataset.assistantSource];
    box.classList.toggle("is-active", on);
    box.setAttribute("aria-checked", String(on));
  });
}

async function createAssistantList(index, button) {
  const turn = assistantState.turns[index];
  const owned = (turn?.payload?.recommendations || []).filter((item) => item.owned);
  if (!turn || !owned.length) return;
  button.disabled = true;
  try {
    const created = await api("/api/lists", {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({name: turn.payload.list_name, kind: "manual"}),
    });
    for (const item of owned) {
      await api(`/api/lists/${encodeURIComponent(created.id)}/items/${encodeURIComponent(item.bgg_id)}`, {method: "PUT"});
    }
    turn.listCreated = true;
    saveAssistantState();
    renderAssistantThread();
    showToast(`Lista «${turn.payload.list_name}» creata.`);
  } catch (error) {
    button.disabled = false;
    showToast(error.message, true);
  }
}

async function addAssistantWishlist(index, button) {
  const turn = assistantState.turns[index];
  const missing = (turn?.payload?.recommendations || []).filter((item) => !item.owned);
  if (!turn || !missing.length) return;
  button.disabled = true;
  try {
    await refreshWishlistIndex();
    for (const item of missing) {
      if (wishlistEntry("bgg", String(item.bgg_id))) continue;
      await api("/api/wishlist", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({
          source_kind: "bgg",
          source_key: String(item.bgg_id),
          title: item.title,
          bgg_id: Number(item.bgg_id),
          target_url: `https://boardgamegeek.com/boardgame/${Number(item.bgg_id)}`,
          metadata: {},
        }),
      });
    }
    await refreshWishlistIndex();
    turn.wishlistAdded = true;
    saveAssistantState();
    renderAssistantThread();
    showToast("Giochi aggiunti alla Wishlist.");
  } catch (error) {
    button.disabled = false;
    showToast(error.message, true);
  }
}

async function submitAssistantQuestion() {
  const input = document.querySelector("#assistantQuestion");
  const ask = document.querySelector("#assistantAsk");
  const query = String(input?.value || "").trim();
  if (!query || assistantState.busy) return;
  const history = assistantHistoryPayload();
  assistantState.turns.push({role: "user", text: query});
  assistantState.busy = true;
  input.value = "";
  if (ask) ask.disabled = true;
  renderAssistantThread();
  try {
    const payload = await api("/api/catalog/assistant", {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({query, scope: assistantState.scope, history}),
    });
    assistantState.turns.push({role: "assistant", payload});
  } catch (error) {
    assistantState.turns.push({role: "assistant", error: error.message});
  } finally {
    assistantState.busy = false;
    assistantState.turns = assistantState.turns.slice(-20);
    saveAssistantState();
    if (ask) ask.disabled = false;
    renderAssistantThread();
    renderAssistantConversations();
    if (input?.isConnected) input.focus();
  }
}

async function renderAssistant() {
  document.title = "Assistente AI · BoardGameCompanion";
  app.innerHTML = `
    <section class="page-header catalog-page-header">
      <div class="page-header-copy">
        <h1>Assistente AI</h1>
        <p class="muted catalog-page-summary">Consigli, domande e liste sui giochi da tavolo</p>
      </div>
      <div class="explore-sources" role="group" aria-label="Dove cercare">
        <button class="explore-source-box is-active" type="button" role="checkbox" aria-checked="true"
                data-assistant-source="library" title="Giochi base posseduti: deselezionalo per cercare solo nel catalogo">
          <span class="explore-source-icon" aria-hidden="true">${icon("shelf")}</span>
          <strong>Ludoteca</strong>
          <span class="explore-source-check" aria-hidden="true">${icon("check")}</span>
        </button>
        <button class="explore-source-box" type="button" role="checkbox" aria-checked="false"
                data-assistant-source="catalog" title="Catalogo BGG non posseduto">
          <span class="explore-source-icon" aria-hidden="true">${icon("globe")}</span>
          <strong>Catalogo</strong>
          <span class="explore-source-check" aria-hidden="true">${icon("check")}</span>
        </button>
      </div>
    </section>
    <div class="assistant-layout">
      <section class="catalog-workspace assistant-workspace" aria-label="Conversazione con l'assistente">
        <div class="assistant-thread" id="assistantThread" aria-live="polite"></div>
        <form class="assistant-composer" id="assistantForm">
          <label class="field assistant-question-field">
            <textarea id="assistantQuestion" rows="4" maxlength="2000" required aria-label="La tua domanda"
                      placeholder="Es. Un cooperativo per 2–3 persone, con deckbuilding e non troppo impegnativo. Invio per chiedere, Maiusc+Invio per andare a capo."></textarea>
          </label>
          <div class="assistant-composer-actions">
            <button class="button button-ghost" id="assistantReset" type="button">${icon("plus")}<span>Nuova conversazione</span></button>
            <button class="button button-primary" id="assistantAsk" type="submit">Chiedi</button>
          </div>
        </form>
      </section>
      <aside class="assistant-history" aria-labelledby="assistantHistoryTitle">
        <details class="assistant-history-details" open>
          <summary><h2 id="assistantHistoryTitle">Conversazioni</h2><span class="assistant-history-count" id="assistantConversationCount"></span></summary>
          <ul class="assistant-conversations" id="assistantConversations"></ul>
        </details>
      </aside>
    </div>
  `;
  assistantState.examples = assistantRandomExamples();
  setAssistantScope(assistantState.scope);
  // Each box can be switched off as long as the other stays on.
  document.querySelectorAll("[data-assistant-source]").forEach((box) => {
    box.addEventListener("click", () => {
      const library = assistantState.scope !== "catalog";
      const catalog = assistantState.scope !== "library";
      const isLibrary = box.dataset.assistantSource === "library";
      const nextLibrary = isLibrary ? !library : library;
      const nextCatalog = isLibrary ? catalog : !catalog;
      if (!nextLibrary && !nextCatalog) {
        showToast("Lascia attiva almeno una fonte tra Ludoteca e Catalogo.");
        return;
      }
      setAssistantScope(assistantScopeFromSources(nextLibrary, nextCatalog));
    });
  });
  const input = document.querySelector("#assistantQuestion");
  document.querySelector("#assistantForm")?.addEventListener("submit", (event) => {
    event.preventDefault();
    void submitAssistantQuestion();
  });
  input?.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      void submitAssistantQuestion();
    }
  });
  document.querySelector("#assistantReset")?.addEventListener("click", () => {
    if (assistantState.busy) return;
    assistantState.turns = [];
    assistantState.conversationId = "";
    assistantState.examples = assistantRandomExamples();
    saveAssistantState();
    renderAssistantThread();
    renderAssistantConversations();
    input?.focus();
  });
  await refreshAssistantRecommendations();
  renderAssistantThread();
  renderAssistantConversations();
  if (window.matchMedia("(max-width: 900px)").matches) {
    document.querySelector(".assistant-history-details")?.removeAttribute("open");
  }
}

function browseGameRow(game, index) {
  const rank = game.bgg?.rank && Number(game.bgg.rank) > 0 ? `#${formatNumber(game.bgg.rank, 0)}` : "—";
  return `
    <a class="browse-game-row" href="/games/${encodeURIComponent(game.bgg_id)}" data-nav>
      <span class="browse-rank">${index !== null ? index : rank}</span>
      <span class="browse-cover">
        ${game.bgg_metadata?.cover_url
          ? `<img src="${coverSrc(game.bgg_id)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
          : `<span>${escapeHtml(initials(game.title))}</span>`}
      </span>
      <span class="browse-game-title">
        <strong>${escapeHtml(game.title)}</strong>
        <small>${escapeHtml(playerText(game))} gioc. · ${escapeHtml(timeText(game))}</small>
      </span>
      <span class="browse-score">${game.bgg?.average ? `★ ${formatNumber(game.bgg.average, 1)}` : "—"}</span>
    </a>
  `;
}

const rankingModes = [
  ["overall", "Migliori in assoluto"],
  ["outside_top", "Fuori dalla Top 500"],
  ["quality_time", "Qualità / tempo"],
  ["gateway", "Gateway"],
  ["expert", "Per esperti"],
  ["safe_choice", "Scelta sicura"],
  ["personal_favorites", "Preferiti personali"],
];
const RANKING_PAGE = 20;

function rankingParams() {
  const params = new URLSearchParams({
    mode: rankingState.mode,
    source: rankingState.source,
    limit: rankingState.expanded ? "100" : String(RANKING_PAGE),
  });
  [...rankingState.categoryGroups].forEach((value) => params.append("category_group", value));
  [...rankingState.mechanicGroups].forEach((value) => params.append("mechanic_group", value));
  for (const [key, value] of [
    ["category", rankingState.category],
    ["mechanic", rankingState.mechanic],
    ["ideal_players", rankingState.idealPlayers],
    ["max_minutes", rankingState.maxMinutes],
    ["weight", rankingState.weight],
    ["language", rankingState.language],
  ]) {
    if (String(value || "").trim()) params.set(key, String(value).trim());
  }
  return params;
}

function rankingModeTiles() {
  const libraryIncluded = rankingState.source !== "catalog";
  return rankingModes.map(([mode, label]) => {
    // Personal votes exist only for owned games.
    const disabled = mode === "personal_favorites" && !libraryIncluded;
    const active = rankingState.mode === mode;
    return `
      <button class="ranking-mode-tile ${active ? "is-active" : ""}" type="button" role="radio"
              aria-checked="${active}" data-ranking-mode="${mode}" ${disabled ? "disabled" : ""}>
        ${exploreGroupArt(`mode-${mode}`)}
        <strong>${escapeHtml(label)}</strong>
      </button>
    `;
  }).join("");
}

function rankingGameSummary(game) {
  const summary = String(game.gameplay_summary || "").trim();
  if (summary) return summary;
  return game.bgg_metadata?.description
    ? "Riassunto gameplay in preparazione…"
    : "";
}

async function ensureRankingGameplaySummaries(items) {
  if (navigator.webdriver) return;
  const missing = (items || []).filter(
    (item) =>
      !String(item.game?.gameplay_summary || "").trim()
      && (item.game?.source === "catalog"
        ? item.game?.has_description
        : String(item.game?.bgg_metadata?.description || "").trim())
  ).slice(0, 8);
  if (!missing.length) return;

  try {
    const payload = await api("/api/catalog/gameplay-summaries/ensure", {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({
        bgg_ids: missing.map((item) => Number(item.game.bgg_id)),
      }),
    });
    for (const item of payload.items || []) {
      const summary = String(item.summary || "").trim();
      if (!summary) continue;
      document.querySelectorAll(
        `[data-ranking-summary-bgg="${CSS.escape(String(item.bgg_id))}"]`
      ).forEach((target) => {
        if (target.isConnected) target.textContent = summary;
      });
    }
  } catch (_) {
    // Ranking remains usable; cached summaries will be retried on a later visit.
  }
}

// Library games and catalog titles share one row shape for the ranking list.
function rankingGameView(game) {
  if (game.source === "catalog") {
    const asGame = referenceAsGame(game);
    return {
      game: asGame,
      href: `/bgg/${encodeURIComponent(game.bgg_id)}`,
      hasCover: Boolean(game.image_url || game.thumbnail_url),
      summary: rankingGameSummary({
        gameplay_summary: game.gameplay_summary,
        bgg_metadata: {description: game.has_description ? "available" : ""},
      }),
      catalog: true,
    };
  }
  return {
    game,
    href: `/games/${encodeURIComponent(game.bgg_id)}`,
    hasCover: Boolean(game.bgg_metadata?.cover_url),
    summary: rankingGameSummary(game),
    catalog: false,
  };
}

function rankingCover(view) {
  if (isNewUi()) return boxMarkup(view.game.bgg_id, view.game.title, view.hasCover);
  return view.hasCover
    ? `<img src="${coverSrc(view.game.bgg_id)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
    : `<span>${escapeHtml(initials(view.game.title))}</span>`;
}

// One uniform tag row at the bottom of every ranking entry: label + value.
function rankingTags(game, factors = [], {compact = false} = {}) {
  const bgg = game.bgg || {};
  const tag = (label, value, className = "") => value && value !== "—"
    ? `<span class="ranking-tag ${className}"><small>${escapeHtml(label)}</small>${value.html || escapeHtml(value)}</span>`
    : "";
  const special = (factors || []).filter((factor) => !/^(ideale in|peso|età) /.test(String(factor)));
  const weight = Number(bgg.average_weight) > 0 ? formatNumber(bgg.average_weight, 1) : "";
  const age = ageText(game);
  const rating = Number(bgg.average) > 0
    ? {html: `<span class="ranking-score"><b class="ranking-star" aria-hidden="true">★</b>${formatNumber(bgg.average, 1)}</span>${Number(bgg.users_rated) > 0
      ? `<span class="ranking-voters" title="${escapeHtml(`${formatNumber(bgg.users_rated, 0)} votanti`)}"> · ${compactCount(bgg.users_rated)}</span>`
      : ""}`}
    : "";
  const players = playerText(game) !== "—" ? {html: playerFitMarkup(game)} : "";
  return `
    <span class="ranking-tags">
      ${special.map((factor) => {
        const [label, ...rest] = String(factor).split(" ");
        return tag(label, rest.join(" "), "is-mode");
      }).join("")}
      ${tag("Voto", rating, "is-rating")}
      ${tag("Giocatori", players, "is-players")}
      ${tag("Durata", timeText(game))}
      ${tag("Peso", weight ? `${weight}/5` : "")}
      ${compact ? "" : tag("Età", age)}
      ${tag("Lingua", bgg.language_dependence ? languageDependenceText(bgg.language_dependence) : "")}
    </span>`;
}

function rankingPodiumCard(item, index) {
  const view = rankingGameView(item.game);
  return `
    <a class="ranking-podium-card podium-${index}" href="${view.href}" data-nav data-box-host>
      <span class="ranking-podium-cover">${rankingCover(view)}</span>
      <span class="ranking-position">${index}</span>
      <span class="ranking-podium-body">
        <strong>${escapeHtml(view.game.title)}${view.catalog ? ' <span class="ranking-source-tag">Catalogo</span>' : ""}</strong>
        ${view.summary ? `<span class="ranking-podium-summary" data-ranking-summary-bgg="${escapeHtml(view.game.bgg_id)}">${escapeHtml(view.summary)}</span>` : ""}
        ${rankingTags(view.game, item.factors, {compact: true})}
      </span>
    </a>
  `;
}

function rankingGameRow(item, index) {
  const view = rankingGameView(item.game);
  return `
    <a class="ranking-result-row" href="${view.href}" data-nav data-box-host>
      <span class="ranking-result-cover">
        ${rankingCover(view)}
        ${index ? `<span class="ranking-position${index >= 4 ? " ranking-position-lower" : ""}">${index}</span>` : ""}
      </span>
      <span class="ranking-result-body">
        <span class="ranking-result-title">
          <strong>${escapeHtml(view.game.title)}</strong>
          ${view.catalog ? '<span class="ranking-source-tag">Catalogo</span>' : ""}
        </span>
        ${view.summary ? `<span class="ranking-result-summary" data-ranking-summary-bgg="${escapeHtml(view.game.bgg_id)}">${escapeHtml(view.summary)}</span>` : ""}
        ${rankingTags(view.game, item.factors)}
      </span>
    </a>
  `;
}

const rankingOptionGroups = [
  {apiKey: "ideal_players", stateKey: "idealPlayers", title: "Ideale in"},
  {apiKey: "max_minutes", stateKey: "maxMinutes", title: "Durata (min)"},
  {apiKey: "weight", stateKey: "weight", title: "Complessità"},
  {apiKey: "language", stateKey: "language", title: "Dipendenza dalla lingua"},
];

function rankingOptionGroup(group, options) {
  const current = String(rankingState[group.stateKey] || "");
  return `
    <section class="explore-option-group">
      <h3>${escapeHtml(group.title)}</h3>
      <div class="explore-option-buttons">
        ${(options || []).map((option) => {
          const selected = Boolean(option.selected) || current === String(option.value);
          return `
            <button class="explore-option-button ${selected ? "is-selected" : ""}" type="button"
                    data-ranking-filter="${group.stateKey}" data-ranking-value="${escapeHtml(String(option.value))}"
                    aria-pressed="${selected}" title="${formatNumber(option.count, 0)} giochi">
              <span>${escapeHtml(String(option.label))}</span><small>${formatNumber(option.count, 0)}</small>
            </button>
          `;
        }).join("") || '<span class="explore-option-none">Nessun dato compatibile</span>'}
      </div>
    </section>
  `;
}

// Macro groups in the panel; a selected group reveals its entries to narrow to one.
function rankingFacetSection(kind, payload) {
  const groups = (kind === "category" ? payload.category_groups : payload.mechanic_groups) || [];
  const facets = (kind === "category" ? payload.categories : payload.mechanics) || [];
  const selectedGroups = kind === "category" ? rankingState.categoryGroups : rankingState.mechanicGroups;
  const selectedFacet = kind === "category" ? rankingState.category : rankingState.mechanic;
  const members = facets.filter((item) => selectedGroups.has(item.group) || item.name === selectedFacet);
  return `
    <section class="explore-option-group">
      <h3>${kind === "category" ? "Genere" : "Meccanica"}</h3>
      <div class="ranking-group-chips">
        ${groups.filter((group) => group.count > 0 || selectedGroups.has(group.key)).map((group) => `
          <button class="ranking-group-chip ${selectedGroups.has(group.key) ? "is-selected" : ""}" type="button"
                  data-ranking-group-kind="${kind}" data-ranking-group-key="${group.key}"
                  aria-pressed="${selectedGroups.has(group.key)}" title="${formatNumber(group.count, 0)} giochi">
            ${exploreGroupArt(group.key)}<span>${escapeHtml(group.label)}</span><small>${formatNumber(group.count, 0)}</small>
          </button>
        `).join("")}
      </div>
      ${members.length ? `
        <div class="ranking-member-chips">
          ${members.slice(0, 24).map((item) => `
            <button class="explore-facet-chip ${item.name === selectedFacet ? "is-selected" : ""}" type="button"
                    data-ranking-facet-kind="${kind}" data-ranking-facet="${escapeHtml(item.name)}"
                    aria-pressed="${item.name === selectedFacet}">
              <span title="${escapeHtml(item.name)}">${escapeHtml(bggTermLabel(item.name))}</span><small>${formatNumber(item.count, 0)}</small>
            </button>
          `).join("")}
        </div>
      ` : ""}
    </section>
  `;
}

function rankingActiveFilterCount() {
  return [
    rankingState.category, rankingState.mechanic, rankingState.idealPlayers,
    rankingState.maxMinutes, rankingState.weight, rankingState.language,
  ].filter(Boolean).length + rankingState.categoryGroups.size + rankingState.mechanicGroups.size;
}

function renderRankingFilters(payload) {
  const container = document.querySelector("#rankingFilterOptions");
  if (!container) return;
  const options = payload.options || {};
  container.innerHTML = [
    ...rankingOptionGroups.map((group) => rankingOptionGroup(group, options[group.apiKey])),
    rankingFacetSection("category", payload),
    rankingFacetSection("mechanic", payload),
  ].join("");
  const active = rankingActiveFilterCount();
  const toggleCount = document.querySelector("#rankingFilterToggleCount");
  if (toggleCount) toggleCount.textContent = active ? String(active) : "";
  const reset = document.querySelector("#rankingResetFilters");
  if (reset) reset.disabled = !active;

  const reload = () => {
    rankingState.expanded = false;
    refreshRankings();
  };
  container.querySelectorAll("[data-ranking-filter]").forEach((button) => {
    button.addEventListener("click", () => {
      const key = button.dataset.rankingFilter;
      const value = button.dataset.rankingValue || "";
      rankingState[key] = rankingState[key] === value ? "" : value;
      reload();
    });
  });
  container.querySelectorAll("[data-ranking-group-key]").forEach((button) => {
    button.addEventListener("click", () => {
      const kind = button.dataset.rankingGroupKind;
      const groups = kind === "category" ? rankingState.categoryGroups : rankingState.mechanicGroups;
      const key = button.dataset.rankingGroupKey;
      if (groups.has(key)) {
        groups.delete(key);
        // A single entry chosen inside the group goes with it.
        const facet = ((kind === "category" ? payload.categories : payload.mechanics) || [])
          .find((item) => item.name === rankingState[kind]);
        if (facet?.group === key) rankingState[kind] = "";
      } else {
        groups.add(key);
      }
      reload();
    });
  });
  container.querySelectorAll("[data-ranking-facet]").forEach((button) => {
    button.addEventListener("click", () => {
      const kind = button.dataset.rankingFacetKind;
      const name = button.dataset.rankingFacet;
      rankingState[kind] = rankingState[kind] === name ? "" : name;
      reload();
    });
  });
}

function renderRankingPayload(payload) {
  const results = document.querySelector("#rankingResults");
  const count = document.querySelector("#rankingResultCount");
  const description = document.querySelector("#rankingCurrentDescription");
  const more = document.querySelector("#rankingMore");
  if (!results || !count || !description || !more) return;
  count.textContent = payload.total === 1
    ? "1 gioco classificato"
    : `${formatNumber(payload.total, 0)} giochi classificati`;
  description.textContent = payload.description || "";
  const items = payload.items || [];
  const podium = items.slice(0, 3);
  const rest = items.slice(3);
  results.innerHTML = items.length
    ? `
      <div class="ranking-podium">${podium.map((item, index) => rankingPodiumCard(item, index + 1)).join("")}</div>
      ${rest.length ? `<div class="ranking-list">${rest.map((item, index) => rankingGameRow(item, index + 4)).join("")}</div>` : ""}
    `
    : '<div class="empty">Nessun gioco soddisfa questa classifica e i filtri selezionati.</div>';
  const hidden = Math.max(0, Math.min(100, Number(payload.total || 0)) - items.length);
  more.hidden = hidden === 0 && !rankingState.expanded;
  more.textContent = rankingState.expanded ? "Mostra meno" : `Mostra altri ${formatNumber(hidden, 0)}`;
  renderRankingFilters(payload);
  runWhenIdle(() => {
    void ensureRankingGameplaySummaries(items);
  });
}

async function refreshRankings() {
  rankingRequestController?.abort();
  const controller = new AbortController();
  rankingRequestController = controller;
  const results = document.querySelector("#rankingResults");
  if (!results) return;

  const modes = document.querySelector("#rankingModes");
  if (modes) modes.innerHTML = rankingModeTiles();
  bindRankingModeTiles();
  results.classList.add("is-refreshing");
  results.setAttribute("aria-busy", "true");
  try {
    const [payload] = await Promise.all([
      api(`/api/catalog/rankings?${rankingParams()}`, {signal: controller.signal}),
      rankingState.source === "library" ? null : refreshWishlistIndex().catch(() => null),
    ]);
    if (controller.signal.aborted || !document.querySelector("#rankingResults")) return;
    renderRankingPayload(payload);
  } catch (error) {
    if (error.name === "AbortError") return;
    results.innerHTML = `<div class="empty">${escapeHtml(error.message)}</div>`;
  } finally {
    if (rankingRequestController === controller) {
      rankingRequestController = undefined;
      results.classList.remove("is-refreshing");
      results.removeAttribute("aria-busy");
    }
  }
}

function bindRankingModeTiles() {
  document.querySelectorAll("[data-ranking-mode]").forEach((button) => {
    button.onclick = () => {
      rankingState.mode = button.dataset.rankingMode;
      rankingState.expanded = false;
      refreshRankings();
    };
  });
}

function bindRankingControls() {
  bindSourceBoxes("ranking", rankingState, "bgc.rankingSource", () => {
    if (rankingState.source === "catalog" && rankingState.mode === "personal_favorites") {
      rankingState.mode = "overall";
    }
    rankingState.expanded = false;
    refreshRankings();
  });
  document.querySelector("#rankingMore")?.addEventListener("click", () => {
    rankingState.expanded = !rankingState.expanded;
    refreshRankings();
  });
  document.querySelector("#rankingFilterToggle")?.addEventListener("click", (event) => {
    const panel = document.querySelector("#rankingFilterPanel");
    const open = !panel?.classList.contains("is-open");
    panel?.classList.toggle("is-open", open);
    event.currentTarget.setAttribute("aria-expanded", String(open));
  });
  document.querySelector("#rankingResetFilters")?.addEventListener("click", () => {
    for (const key of ["category", "mechanic", "idealPlayers", "maxMinutes", "weight", "language"]) {
      rankingState[key] = "";
    }
    rankingState.categoryGroups.clear();
    rankingState.mechanicGroups.clear();
    rankingState.expanded = false;
    refreshRankings();
  });
}

async function renderRankings() {
  app.innerHTML = `
    <section class="page-header catalog-page-header rankings-header">
      <div class="page-header-copy">
        <h1>Classifiche</h1>
        <p class="muted catalog-page-summary rankings-page-summary">
          <span>Confronta i giochi per voto, popolarità e altri criteri</span>
          <span aria-hidden="true">·</span>
          <span id="rankingResultCount" aria-live="polite">Caricamento…</span>
        </p>
      </div>
      <div class="explore-sources" role="group" aria-label="Dove cercare">${sourceBoxes("ranking", rankingState.source)}</div>
    </section>

    <div class="ranking-mode-grid" id="rankingModes" role="radiogroup" aria-label="Classifica">${rankingModeTiles()}</div>

    <section class="rankings-layout">
      <div class="rankings-main">
        <div class="ranking-current-head">
          <p class="muted" id="rankingCurrentDescription"></p>
          <button class="button button-ghost explore-filter-toggle" id="rankingFilterToggle" type="button"
                  aria-expanded="false" aria-controls="rankingFilterPanel">
            Filtri <span class="explore-filter-toggle-count" id="rankingFilterToggleCount"></span>
          </button>
        </div>
        <div class="ranking-results" id="rankingResults">${skeletons()}</div>
        <button class="button button-ghost ranking-more" id="rankingMore" type="button" hidden>Mostra altri</button>
      </div>

      <aside class="explore-filter-panel" id="rankingFilterPanel" aria-label="Filtri classifica">
        <div class="explore-filter-options" id="rankingFilterOptions"></div>
        <button class="button button-ghost explore-reset-optional" id="rankingResetFilters" type="button" disabled>Azzera filtri</button>
      </aside>
    </section>
  `;

  document.title = "Classifiche · BoardGameCompanion";
  bindRankingControls();
  await refreshRankings();
}

function completionAchievementMarkup(game) {
  const achievements = [{
    icon: game.progress?.completed ? "crown" : "diamond",
    label: game.progress?.completed ? "Completato" : "Giocato",
  }];
  const weight = Number(game.bgg?.average_weight || 0);
  const minutes = Number(
    game.play_time?.max || game.play_time?.playing || game.play_time?.min || 0
  );
  if (weight >= 3.5) achievements.push({icon: "gem", label: "Impresa"});
  if (minutes >= 120) achievements.push({icon: "hourglass", label: "Maratona"});
  return achievements.map((item) =>
    `<span class="trophy-achievement"><i aria-hidden="true">${icon(item.icon)}</i>${escapeHtml(item.label)}</span>`
  ).join("");
}

function trophyGameCard(game, {compact = false} = {}) {
  const cover = game.bgg_metadata?.cover_url
    ? `<img src="${coverSrc(game.bgg_id)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
    : `<span class="trophy-cover-fallback">${escapeHtml(initials(game.title))}</span>`;
  const milestoneAt = game.progress?.completed_at || game.progress?.played_at || null;
  const milestoneLabel = game.progress?.completed ? "Completato" : "Giocato";
  const milestoneDate = milestoneAt
    ? new Date(milestoneAt + "T12:00:00").toLocaleDateString("it-IT", {
        year: "numeric", month: "short", day: "numeric",
      })
    : null;
  return `
    <a class="trophy-card ${compact ? "is-compact" : ""}"
       href="/games/${encodeURIComponent(game.bgg_id)}" data-nav
       ${compact ? `title="${escapeHtml(game.title)}"` : ""}>
      <span class="trophy-crown" aria-hidden="true">${icon(game.progress?.completed ? "crown" : "diamond")}</span>
      <span class="trophy-cover">${cover}</span>
      <span class="trophy-card-body">
        <strong>${escapeHtml(game.title)}</strong>
        <small>${milestoneDate
          ? `${milestoneLabel} · ${escapeHtml(milestoneDate)}`
          : milestoneLabel}</small>
        <span class="trophy-achievements">${completionAchievementMarkup(game)}</span>
      </span>
    </a>
  `;
}

// ---------------------------------------------------------------------------
// Partite: diario delle partite, giochi giocati/completati e statistiche.
// ---------------------------------------------------------------------------
const PLAY_OUTCOMES = {won: "Vittoria", lost: "Sconfitta", draw: "Pareggio"};
const playsState = {view: "log", q: "", player: "", bggId: null};
let playDialog = null;
let playDialogContext = null;
let playGameSearchTimer = null;
let playGameSearchVersion = 0;

function todayIso() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function playDate(value, options = {day: "numeric", month: "short", year: "numeric"}) {
  if (!value) return "—";
  const date = new Date(`${value}T12:00:00`);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString("it-IT", options);
}

function playDuration(minutes) {
  const value = Number(minutes) || 0;
  if (!value) return "";
  if (value < 60) return `${value} min`;
  const hours = Math.floor(value / 60);
  const rest = value % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

// Profili dei giocatori fissi: caricati una volta e aggiornati dopo ogni modifica.
let playerProfiles = [];
let playerProfilesLoaded = false;

async function loadPlayerProfiles({force = false} = {}) {
  if (playerProfilesLoaded && !force) return playerProfiles;
  const payload = await api("/api/players");
  playerProfiles = payload.items || [];
  playerProfilesLoaded = true;
  return playerProfiles;
}

function playerNameKey(value) {
  return String(value || "").trim().split(/\s+/).join(" ").toLocaleLowerCase("it-IT");
}

function profileById(id) {
  return playerProfiles.find((profile) => Number(profile.id) === Number(id)) || null;
}

function profileForName(name) {
  const key = playerNameKey(name);
  if (!key) return null;
  return playerProfiles.find((profile) => [profile.name, ...(profile.aliases || [])].some((item) => playerNameKey(item) === key)) || null;
}

function playerPhotoSrc(profile) {
  return `/api/players/${Number(profile.id)}/photo?v=${encodeURIComponent(profile.photo_version || "")}`;
}

function playerAvatar(profile, {name = "", className = ""} = {}) {
  const label = profile?.name || name || "?";
  const letters = escapeHtml(initials(label).slice(0, 2));
  if (!profile) return `<span class="player-avatar is-guest ${className}" aria-hidden="true">${letters}</span>`;
  return `<span class="player-avatar ${className}" style="--player-color:${escapeHtml(profile.color || "#3987e5")}" aria-hidden="true">${
    profile.has_photo ? `<img src="${playerPhotoSrc(profile)}" alt="" loading="lazy">` : letters}</span>`;
}

function playerHref(profile) {
  return `/plays/players/${Number(profile.id)}`;
}

// Nome cliccabile: i giocatori fissi aprono il profilo, gli ospiti filtrano il diario.
function playerNameLink(entry, {winner = false, score = null, compact = false} = {}) {
  const profile = entry.profile_id ? profileById(entry.profile_id) : profileForName(entry.name);
  const name = profile?.name || entry.name || "Giocatore";
  const inner = `${playerAvatar(profile, {name})}<span>${escapeHtml(name)}</span>${
    winner ? `<i class="play-chip-crown" title="Vincitore">${icon("crown")}</i>` : ""}${
    score ? `<small>${escapeHtml(score)}</small>` : ""}`;
  const classes = `play-chip ${profile ? "is-profile" : "is-guest"} ${winner ? "is-winner" : ""} ${compact ? "is-compact" : ""}`;
  if (profile) return `<a class="${classes}" href="${playerHref(profile)}" data-nav title="Profilo di ${escapeHtml(name)}">${inner}</a>`;
  if (!entry.name) return `<span class="${classes}">${inner}</span>`;
  return `<button class="${classes}" type="button" data-plays-player="${escapeHtml(entry.name)}" title="Partite con ${escapeHtml(name)}">${inner}</button>`;
}

function playPlayersMarkup(play, {withResults = true} = {}) {
  const players = Array.isArray(play.players) ? play.players : [];
  const extra = Number(play.player_count || 0) - players.length;
  return players.map((entry) => playerNameLink(entry, {
    winner: withResults && play.play_mode !== "cooperative" && entry.winner,
    score: withResults ? entry.score : null,
  })).join("") + (extra > 0
    ? `<span class="play-chip is-more">+${formatNumber(extra, 0)}${players.length ? "" : ` ${extra === 1 ? "giocatore" : "giocatori"}`}</span>` : "");
}

function playPlayersKey(play) {
  return (play.players || []).map((entry) => playerNameKey(profileForName(entry.name)?.name || entry.name)).sort().join("|")
    + `#${Number(play.player_count || 0)}`;
}

function playOutcomeMarkup(play, {short = false} = {}) {
  if (!play.outcome) return "";
  return `<span class="play-outcome is-${play.outcome}">${PLAY_OUTCOMES[play.outcome]}${play.play_mode === "cooperative" && !short ? " di gruppo" : ""}</span>`;
}

// Gruppo: stesse partite di uno stesso gioco nello stesso giorno (una sessione o partite separate).
function samePlayPlayer(first, second) {
  return playerNameKey(profileForName(first)?.name || first) === playerNameKey(profileForName(second)?.name || second);
}

function latestPlayText(plays, field) {
  return [...plays].filter((play) => play[field]).sort((a, b) =>
    String(b.updated_at || b.created_at || "").localeCompare(String(a.updated_at || a.created_at || "")) || b.id - a.id)[0]?.[field] || "";
}

function groupPlaysByDay(plays) {
  const days = [];
  const byDay = new Map();
  for (const play of plays) {
    let day = byDay.get(play.played_on);
    if (!day) {
      day = {date: play.played_on, games: [], byGame: new Map()};
      byDay.set(play.played_on, day);
      days.push(day);
    }
    let game = day.byGame.get(play.bgg_id);
    if (!game) {
      game = {bgg_id: play.bgg_id, title: play.title, has_cover: play.has_cover, plays: []};
      day.byGame.set(play.bgg_id, game);
      day.games.push(game);
    }
    game.plays.push(play);
  }
  for (const day of days) {
    for (const game of day.games) {
      game.plays.sort((a, b) => a.id - b.id);
      const sessions = new Map();
      game.minutes = 0;
      for (const play of game.plays) {
        if (play.session) sessions.set(play.session.id, play.session.duration_minutes || 0);
        else game.minutes += Number(play.duration_minutes || 0);
      }
      for (const minutes of sessions.values()) game.minutes += Number(minutes || 0);
      game.playersKey = playPlayersKey(game.plays[0]);
      game.samePlayers = game.plays.every((play) => playPlayersKey(play) === game.playersKey);
      const places = new Set(game.plays.map((play) => play.location || ""));
      game.location = places.size === 1 ? game.plays[0].location || "" : null;
      const activity = latestPlayText(game.plays, "activity");
      const activities = activity ? [activity] : [];
      game.activities = activities;
    }
    day.samePlayers = day.games.every((game) => game.samePlayers && game.playersKey === day.games[0].playersKey);
    const places = new Set(day.games.map((game) => game.location));
    day.location = places.size === 1 && !places.has(null) ? day.games[0].location : null;
    day.minutes = day.games.reduce((sum, game) => sum + game.minutes, 0);
    day.count = day.games.reduce((sum, game) => sum + game.plays.length, 0);
  }
  return days;
}

// Il riepilogo a quadrati dice già "N vittorie su M": il conteggio delle partite sarebbe un doppione.
function playResultCountsPlays(game) {
  const plays = game.plays;
  return plays.length > 1 && (plays[0].play_mode === "cooperative" || plays.every((play) => play.play_mode !== "competitive" && play.outcome));
}

function playResultSummary(game) {
  const plays = game.plays;
  const mode = plays[0].play_mode;
  if (plays.length === 1) {
    const play = plays[0];
    if (mode === "cooperative" || !mode) return playOutcomeMarkup(play, {short: true});
    const winners = (play.players || []).filter((entry) => entry.winner);
    const scored = (play.players || []).some((entry) => entry.score);
    if (scored) return ""; // i punti stanno accanto ai nomi
    return winners.map((entry) => playerNameLink(entry, {winner: true, compact: true})).join("") || playOutcomeMarkup(play);
  }
  if (mode === "cooperative" || plays.every((play) => play.play_mode !== "competitive" && play.outcome)) {
    const won = plays.filter((play) => play.outcome === "won").length;
    const decided = plays.filter((play) => play.outcome).length;
    return `<span class="play-result-dots${plays.length > 8 ? " is-many" : ""}" style="--result-columns:${Math.ceil(plays.length / Math.max(2, Math.ceil(plays.length / 10)))}" role="img" aria-label="${won} vittorie su ${plays.length} partite">${plays.map((play, index) => `
      <i class="is-${play.outcome || "unknown"}" title="Partita ${index + 1}: ${play.outcome ? PLAY_OUTCOMES[play.outcome] : "esito non indicato"}"></i>`).join("")}</span>
      <span class="play-result-text">${decided ? `${won} ${won === 1 ? "vittoria" : "vittorie"} su ${plays.length}` : `${plays.length} partite`}</span>`;
  }
  const tally = new Map();
  for (const play of plays) {
    for (const entry of play.players || []) {
      if (!entry.winner) continue;
      const key = playerNameKey(profileForName(entry.name)?.name || entry.name);
      const item = tally.get(key) || {entry, wins: 0};
      item.wins += 1;
      tally.set(key, item);
    }
  }
  return [...tally.values()].sort((a, b) => b.wins - a.wins).map(({entry, wins}) =>
    `${playerNameLink(entry, {winner: true, compact: true, score: wins > 1 ? `×${wins}` : null})}`).join("");
}

function playGroupPlayersMarkup(game) {
  const participants = new Map();
  for (const play of game.plays) {
    for (const player of play.players || []) {
      const key = playerNameKey(profileForName(player.name)?.name || player.name);
      const item = participants.get(key) || {player, wins: 0};
      if (player.winner) item.wins += 1;
      participants.set(key, item);
    }
  }
  const extra = Math.max(...game.plays.map((play) => Math.max(0, (play.player_count || 0) - (play.players || []).length)));
  return [...participants.values()].map(({player, wins}) => playerNameLink(player, {
    winner: wins > 0, score: wins ? `×${wins}` : null, compact: true,
  })).join("") + (extra ? `<span class="play-chip is-more">+${extra}</span>` : "");
}

function playGameLine(game, day, {showGame = true} = {}) {
  const plays = game.plays;
  const single = plays.length === 1;
  const play = plays[0];
  const completed = plays.some((item) => item.completed_game);
  const facts = [
    !single && !playResultCountsPlays(game) ? `<span class="play-fact"><b>${plays.length}</b> partite</span>` : "",
    game.minutes ? `<span class="play-fact">${icon("clock")}${escapeHtml(playDuration(game.minutes))}</span>` : "",
    game.location && !day.location ? `<span class="play-fact">${icon("pin")}${escapeHtml(game.location)}</span>` : "",
    completed ? `<span class="play-outcome is-completed">${icon("crown")}Completato</span>` : "",
  ].filter(Boolean).join("");
  const showPlayers = !day.samePlayers || !showGame || (single && (play.players || []).some((entry) => entry.score));
  const playersHaveResults = showPlayers && plays.every((item) => item.play_mode === "competitive");
  const playersMarkup = playersHaveResults && !single ? playGroupPlayersMarkup(game) : playPlayersMarkup(play, {withResults: single});
  const results = playersHaveResults ? "" : playResultSummary(game);
  const notes = latestPlayText(plays, "notes");
  const groupKey = `${day.date}:${game.bgg_id}`;
  return `
    <div class="play-line ${showGame ? "" : "is-game-scoped"}" data-play-group="${escapeHtml(groupKey)}">
      ${showGame ? `<a class="play-line-cover" href="/games/${Number(game.bgg_id)}" data-nav tabindex="-1" aria-hidden="true">
        ${game.has_cover ? `<img src="${coverSrc(game.bgg_id)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<span>${escapeHtml(initials(game.title))}</span>`}
      </a>` : ""}
      <div class="play-line-body">
        <div class="play-line-head">
          ${showGame ? `<a class="play-line-title" href="/games/${Number(game.bgg_id)}" data-nav>${escapeHtml(game.title)}</a>` : ""}
          ${game.activities.length ? `<span class="play-line-activity">${escapeHtml(game.activities.join(" · "))}</span>` : ""}
        </div>
        ${showPlayers ? `<div class="play-row-players">${playersMarkup}</div>` : ""}
        ${notes ? `<p class="play-row-notes">${escapeHtml(notes)}</p>` : ""}
        <div class="play-line-summary"><div class="play-line-results">${results}</div>
          <div class="play-line-facts">${facts}</div></div>
      </div>
      <div class="play-line-actions">
        <button class="icon-button play-again" type="button" data-play-again="${Number(game.bgg_id)}" data-play-title="${escapeHtml(game.title)}"
                aria-label="Registra un'altra partita a ${escapeHtml(game.title)}" title="Registra un'altra partita">${icon("plus")}</button>
        ${single
          ? `<button class="icon-button play-row-edit" type="button" data-play-edit="${Number(play.id)}"
                     aria-label="Modifica la partita del ${escapeHtml(playDate(play.played_on))} a ${escapeHtml(game.title)}" title="Modifica">${icon("pencil")}</button>`
          : `<button class="icon-button play-row-edit" type="button" data-play-group-edit="${Number(play.id)}"
                     aria-label="Modifica le partite a ${escapeHtml(game.title)}" title="Modifica partite">${icon("pencil")}</button>`}
      </div>
    </div>`;
}

function playDiaryMarkup(plays, {showGame = true, months = true} = {}) {
  let month = "";
  return groupPlaysByDay(plays).map((day) => {
    const key = day.date.slice(0, 7);
    const heading = months && key !== month
      ? `<h2 class="plays-month">${escapeHtml(playDate(`${key}-01`, {month: "long", year: "numeric"}))}</h2>` : "";
    month = key;
    const first = day.games[0].plays[0];
    const meta = [
      day.samePlayers && showGame ? `<span class="play-day-players">${playPlayersMarkup(first, {withResults: false})}</span>` : "",
      day.location ? `<span class="play-fact">${icon("pin")}${escapeHtml(day.location)}</span>` : "",
    ].filter(Boolean).join("");
    return heading + `
      <article class="play-day" aria-label="${escapeHtml(playDate(day.date, {weekday: "long", day: "numeric", month: "long"}))}">
        <header class="play-day-header">
          <time class="play-day-date" datetime="${escapeHtml(day.date)}">${escapeHtml(playDate(day.date, {weekday: "long", day: "numeric", month: "long"}))}</time>
          ${day.games.length > 1 ? `<span class="play-day-total">${day.count} partite${day.minutes ? ` · ${escapeHtml(playDuration(day.minutes))}` : ""}</span>` : ""}
          ${meta ? `<div class="play-day-meta">${meta}</div>` : ""}
        </header>
        <div class="play-day-body">
          ${day.games.map((game) => playGameLine(game, day, {showGame})).join("")}
        </div>
      </article>`;
  }).join("");
}

// Chi ha giocato, in cerchietti: i giocatori fissi portano al profilo.
function playAvatarsMarkup(game) {
  const participants = new Map();
  for (const play of game.plays) {
    for (const player of play.players || []) {
      const profile = player.profile_id ? profileById(player.profile_id) : profileForName(player.name);
      participants.set(playerNameKey(profile?.name || player.name), {profile, name: profile?.name || player.name || "Giocatore"});
    }
  }
  const extra = Math.max(0, ...game.plays.map((play) => Number(play.player_count || 0) - (play.players || []).length));
  if (!participants.size && !extra) return "";
  return `<span class="nu-avatars">${[...participants.values()].map(({profile, name}) => {
    const inner = `${playerAvatar(profile, {name})}<span class="nu-sr">${escapeHtml(name)}</span>`;
    return profile
      ? `<a href="${playerHref(profile)}" data-nav title="Profilo di ${escapeHtml(name)}">${inner}</a>`
      : `<span title="${escapeHtml(name)}">${inner}</span>`;
  }).join("")}${extra ? `<span class="nu-avatars-more">+${extra}</span>` : ""}</span>`;
}

// Punteggi accanto ai nomi: solo per una partita singola con punti.
function playScoresMarkup(game) {
  const play = game.plays[0];
  if (game.plays.length > 1 || play.play_mode === "cooperative" || !(play.players || []).some((entry) => entry.score)) return "";
  return playPlayersMarkup(play);
}

// Nuovo diario: un riquadro per gioco e per giorno, raccolti per mese.
function playNightCard(game, day, {featured = false} = {}) {
  const plays = game.plays;
  const single = plays.length === 1;
  const play = plays[0];
  const notes = latestPlayText(plays, "notes");
  const result = playScoresMarkup(game) || playResultSummary(game);
  const dayText = playDate(day.date, {weekday: "long", day: "numeric", month: "long"});
  const href = `/games/${Number(game.bgg_id)}`;
  return `
    <article class="nu-night ${featured ? "is-featured" : ""}" data-play-group="${escapeHtml(`${day.date}:${game.bgg_id}`)}" data-box-host>
      <a class="nu-night-cover" href="${href}" data-nav tabindex="-1" aria-hidden="true"><span class="nu-box">
        ${game.has_cover ? `<img src="${coverSrc(game.bgg_id)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<span class="cover-initials">${escapeHtml(initials(game.title))}</span>`}
      </span></a>
      <div class="nu-night-body">
        <time datetime="${escapeHtml(day.date)}">${escapeHtml(dayText)}</time>
        <h3><a href="${href}" data-nav>${escapeHtml(game.title)}</a></h3>
        ${game.activities.length ? `<p class="nu-night-activity">${escapeHtml(game.activities.join(" · "))}</p>` : ""}
        <div class="nu-play-result">${!single && !playResultCountsPlays(game) ? `<span class="nu-night-count">${plays.length} partite</span>` : ""}${result}</div>
        ${notes ? `<p class="nu-night-notes">${escapeHtml(notes)}</p>` : ""}
        <div class="nu-night-foot">
          ${playAvatarsMarkup(game)}
          ${game.minutes ? `<span>${escapeHtml(playDuration(game.minutes))}</span>` : ""}
          ${game.location ? `<span>${escapeHtml(game.location)}</span>` : ""}
          ${plays.some((item) => item.completed_game) ? `<span class="play-outcome is-completed">${icon("crown")}Completato</span>` : ""}
        </div>
      </div>
      <div class="nu-night-actions">
        <button class="nu-icon" type="button" data-play-again="${Number(game.bgg_id)}" data-play-title="${escapeHtml(game.title)}"
                aria-label="Registra un'altra partita a ${escapeHtml(game.title)}" title="Registra un'altra partita">${icon("plus")}</button>
        <button class="nu-icon" type="button" ${single ? `data-play-edit="${Number(play.id)}"` : `data-play-group-edit="${Number(play.id)}"`}
                aria-label="Modifica ${single ? "la partita" : "le partite"} del ${escapeHtml(dayText.toLowerCase())} a ${escapeHtml(game.title)}" title="Modifica">${icon("pencil")}</button>
      </div>
    </article>`;
}

function playNightsMarkup(plays, {partial = false, featured = false} = {}) {
  const months = new Map();
  for (const day of groupPlaysByDay(plays)) {
    const key = day.date.slice(0, 7);
    if (!months.has(key)) months.set(key, []);
    months.get(key).push(day);
  }
  return [...months].map(([key, days], index) => {
    const count = days.reduce((sum, day) => sum + day.count, 0);
    const minutes = days.reduce((sum, day) => sum + day.minutes, 0);
    // L'ultimo mese può continuare nella pagina successiva: il totale sarebbe sbagliato.
    const complete = !(partial && index === months.size - 1);
    return `<section class="nu-month">
      <h2>${escapeHtml(playDate(`${key}-01`, {month: "long", year: "numeric"}))}</h2>
      ${complete ? `<p class="muted">${count} ${count === 1 ? "partita" : "partite"} in ${days.length} ${days.length === 1 ? "giorno" : "giorni"}${minutes ? `, ${escapeHtml(playDuration(minutes))}` : ""}</p>` : ""}
      <div class="nu-nights">${days.flatMap((day, dayIndex) => day.games.map((game, gameIndex) =>
        playNightCard(game, day, {featured: featured && !index && !dayIndex && !gameIndex}))).join("")}</div>
    </section>`;
  }).join("");
}

function bindPlayDiary(root, plays, onSaved) {
  root.querySelectorAll("[data-play-edit]").forEach((button) => {
    button.addEventListener("click", () => {
      const play = plays.find((item) => Number(item.id) === Number(button.dataset.playEdit));
      if (play) void openPlayDialog({play, onSaved});
    });
  });
  root.querySelectorAll("[data-play-group-edit]").forEach((button) => {
    button.addEventListener("click", async () => {
      button.disabled = true;
      try {
        const result = await api(`/api/plays/${Number(button.dataset.playGroupEdit)}/group`);
        await openPlayDialog({play: result.items[0], group: result.items, onSaved});
      } catch (error) { showToast(error.message, true); }
      finally { button.disabled = false; }
    });
  });
  root.querySelectorAll("[data-play-again]").forEach((button) => {
    button.addEventListener("click", () => void openPlayDialog({
      bggId: Number(button.dataset.playAgain), title: button.dataset.playTitle, onSaved}));
  });
  root.querySelectorAll("[data-plays-player]").forEach((button) => {
    button.addEventListener("click", () => {
      playsState.player = playsState.player === button.dataset.playsPlayer ? "" : button.dataset.playsPlayer;
      playsState.view = "log";
      if (!/^\/plays\/?$/.test(window.location.pathname)) history.pushState({}, "", "/plays");
      void renderPlays();
      window.scrollTo({top: 0});
    });
  });
}

function closePlayGameResults() {
  playDialog.querySelector("#playGameResults").hidden = true;
  const input = playDialog.querySelector("#playGame");
  input.setAttribute("aria-expanded", "false");
  input.removeAttribute("aria-activedescendant");
}

async function searchPlayGames() {
  const version = ++playGameSearchVersion;
  const context = playDialogContext;
  const input = playDialog.querySelector("#playGame");
  const query = input.value.trim();
  const results = playDialog.querySelector("#playGameResults");
  if (!playDialog.open || context.fixed) return;
  results.hidden = false;
  input.setAttribute("aria-expanded", "true");
  input.removeAttribute("aria-activedescendant");
  results.setAttribute("aria-label", query ? "Giochi compatibili" : "Ultimi giochi giocati");
  results.textContent = "Ricerca…";
  try {
    const params = new URLSearchParams({owned: "true", sort: "title", limit: "20"});
    if (query) params.set("q", query);
    const payload = await api(query ? `/api/games?${params}` : "/api/plays/recent-games");
    if (version !== playGameSearchVersion || context !== playDialogContext || !playDialog.open || document.activeElement !== input) return;
    context.matches = payload.items || [];
    results.innerHTML = context.matches.length ? context.matches.map((game, index) => `
      <div class="play-game-option" id="playGameOption${index}" role="option" aria-selected="false" data-game-index="${index}">
        <span class="play-game-option-cover">${(game.has_cover || game.bgg_metadata?.cover_url)
          ? `<img src="${coverSrc(game.bgg_id)}" alt="" loading="lazy">`
          : escapeHtml(initials(game.title))}</span>
        <span>${escapeHtml(game.title)}<small>${game.year || `BGG #${Number(game.bgg_id)}`}</small></span>
      </div>`).join("") : `<p class="muted">${query ? "Nessun gioco compatibile nella ludoteca." : "Nessuna partita recente. Cerca un gioco nella ludoteca."}</p>`;
    results.querySelectorAll("[data-game-index]").forEach((option) => {
      option.addEventListener("pointerdown", (event) => event.preventDefault());
      option.addEventListener("click", () => void choosePlayGame(context.matches[Number(option.dataset.gameIndex)]));
    });
  } catch (error) {
    if (version === playGameSearchVersion && context === playDialogContext) results.textContent = error.message;
  }
}

async function choosePlayGame(game) {
  if (!game) return;
  const context = playDialogContext;
  const input = playDialog.querySelector("#playGame");
  ++playGameSearchVersion;
  clearTimeout(playGameSearchTimer);
  input.value = game.title;
  input.setCustomValidity("");
  closePlayGameResults();
  context.bggId = Number(game.bgg_id);
  context.modeTouched = false;
  playDialog.querySelector("#playMode").value = "";
  syncPlayMode();
  try {
    const defaults = await api(`/api/plays/defaults?bgg_id=${context.bggId}`);
    if (context !== playDialogContext || context.bggId !== Number(game.bgg_id) || !playDialog.open) return;
    applyPlayDefaults(defaults, {copy: !context.presetPlayers});
    applySuggestedPlayMode(defaults.suggested_mode);
  } catch (error) { showToast(error.message, true); }
}

function applySuggestedPlayMode(mode) {
  if (!playDialogContext.modeTouched && !playDialogContext.play) {
    playDialog.querySelector("#playMode").value = mode || "";
  }
  playDialog.querySelector("#playModeHelp").textContent = mode
    ? "Modalità proposta dalle meccaniche del catalogo; puoi cambiarla per questa partita."
    : "Scegli la modalità usata: il catalogo non offre un'indicazione univoca.";
  syncPlayMode();
}

function playIsMultiple() {
  return Boolean(playDialogContext.group) || (!playDialogContext.play && playDialog.querySelector("#playMultiple").checked);
}

function playerRowName(row) {
  return row.dataset.playerName || row.querySelector(".play-player-name-input")?.value.trim() || "";
}

function sessionParticipants() {
  return [...playDialog.querySelectorAll(".play-player-row")].map((row) => ({
    key: row.dataset.playerKey,
    name: playerRowName(row),
  })).filter((player) => player.name);
}

function renderPlayRounds() {
  const root = playDialog.querySelector("#playRounds");
  const multiple = playIsMultiple();
  root.hidden = !multiple;
  if (!multiple) return;
  const count = Number(playDialog.querySelector("#playRoundCount").value);
  if (!Number.isInteger(count) || count < 2 || count > (playDialogContext.group?.length || 20)) return;
  const participants = sessionParticipants();
  const mode = playDialog.querySelector("#playMode").value;
  const rounds = playDialogContext.rounds;
  while (rounds.length < count) rounds.push({winners: [], scores: {}, outcome: ""});
  root.innerHTML = Array.from({length: count}, (_, index) => {
    const round = rounds[index];
    return `<fieldset class="play-session-round">
      <legend>Partita ${index + 1}</legend>
      ${mode === "cooperative" ? `<label class="settings-field"><span>Esito del gruppo</span>
        <select data-round-outcome="${index}" aria-label="Esito partita ${index + 1}"><option value="">—</option>
          ${Object.entries(PLAY_OUTCOMES).map(([value, label]) => `<option value="${value}" ${round.outcome === value ? "selected" : ""}>${label}</option>`).join("")}
        </select></label>` : mode === "competitive" ? `<span class="play-round-caption">Vincitori (anche più di uno)</span>
        <div class="play-round-winners">${participants.map((player) => `<label class="play-round-winner">
          <input type="checkbox" data-round-winner="${index}" data-player-key="${player.key}" ${round.winners.includes(player.key) ? "checked" : ""}>
          <span>${icon("crown")}${escapeHtml(player.name)}</span>
        </label>`).join("") || '<p class="muted">Aggiungi i nomi dei giocatori per scegliere i vincitori.</p>'}</div>`
        : '<p class="muted">Scegli la modalità della partita.</p>'}
      ${participants.length ? `<details class="play-round-scores"><summary>Punti (facoltativi)</summary>
        <div>${participants.map((player) => `<label><span>${escapeHtml(player.name)}</span>
          <input type="text" maxlength="20" inputmode="decimal" data-round-score="${index}" data-player-key="${player.key}"
                 aria-label="Punti di ${escapeHtml(player.name)}, partita ${index + 1}" value="${escapeHtml(round.scores[player.key] || "")}" placeholder="—">
        </label>`).join("")}</div></details>` : ""}
    </fieldset>`;
  }).join("");
  root.querySelectorAll("[data-round-winner]").forEach((input) => input.addEventListener("change", () => {
    const round = rounds[Number(input.dataset.roundWinner)];
    round.winners = round.winners.filter((key) => key !== input.dataset.playerKey);
    if (input.checked) round.winners.push(input.dataset.playerKey);
  }));
  root.querySelectorAll("[data-round-outcome]").forEach((input) => input.addEventListener("change", () => {
    rounds[Number(input.dataset.roundOutcome)].outcome = input.value;
  }));
  root.querySelectorAll("[data-round-score]").forEach((input) => input.addEventListener("input", () => {
    rounds[Number(input.dataset.roundScore)].scores[input.dataset.playerKey] = input.value;
  }));
}

function syncPlayMode() {
  const mode = playDialog.querySelector("#playMode").value;
  const multiple = playIsMultiple();
  playDialog.querySelector(".play-players").classList.toggle("is-cooperative", mode !== "competitive");
  playDialog.querySelector(".play-players").classList.toggle("is-session", multiple);
  playDialog.querySelectorAll(".play-winner input").forEach((input) => { input.disabled = mode !== "competitive" || multiple; });
  playDialog.querySelector("#playOutcomeField").hidden = mode !== "cooperative" || multiple;
  playDialog.querySelector("#playSessionOptions").hidden = !multiple;
  playDialog.querySelector("#playRoundCount").disabled = !multiple || Boolean(playDialogContext.group);
  playDialog.querySelector("#playDurationLabel").textContent = multiple || playDialogContext.play?.session
    ? "Durata sessione (minuti)" : "Durata (minuti)";
  playDialog.querySelector("#savePlay").textContent = multiple ? "Salva sessione" : "Salva partita";
  if (!playDialogContext.play) playDialog.querySelector("#playDialogTitle").textContent = multiple ? "Registra sessione" : "Registra partita";
  renderPlayRounds();
  const legacy = playDialog.querySelector("#playLegacyOutcome");
  const outcome = !playDialogContext.group && playDialogContext.play?.outcome;
  legacy.hidden = !(outcome && mode !== "cooperative");
  legacy.textContent = outcome ? `Esito precedente conservato: ${PLAY_OUTCOMES[outcome]}.` : "";
}

function ensurePlayDialog() {
  if (playDialog) return playDialog;
  playDialog = document.createElement("dialog");
  playDialog.className = "dialog play-dialog";
  playDialog.setAttribute("aria-labelledby", "playDialogTitle");
  playDialog.innerHTML = `
    <form id="playForm" novalidate>
      <div class="dialog-head">
        <div>
          <p class="eyebrow">Partite</p>
          <h2 id="playDialogTitle">Registra partita</h2>
        </div>
        <button class="icon-button" id="closePlayDialog" type="button" aria-label="Chiudi">×</button>
      </div>
      <div class="play-form-grid">
        <div class="settings-field play-span-2 play-game-search" id="playGameField">
          <label for="playGame">Gioco</label>
          <input id="playGame" type="search" role="combobox" aria-autocomplete="list" aria-expanded="false"
                 aria-controls="playGameResults" autocomplete="off" placeholder="Cerca nella ludoteca…" required>
          <div id="playGameResults" class="play-game-results" role="listbox" aria-label="Giochi compatibili" hidden></div>
        </div>
        <p class="play-game-fixed play-span-2" id="playGameFixed" hidden></p>
        <label class="settings-field">
          <span>Data</span>
          <input id="playDate" type="date" required>
        </label>
        <label class="settings-field">
          <span id="playDurationLabel">Durata (minuti)</span>
          <input id="playDuration" type="number" min="1" max="10000" inputmode="numeric" placeholder="es. 90">
        </label>
        <label class="play-check play-span-2" id="playMultipleField">
          <input id="playMultiple" type="checkbox"><span>Più partite nella stessa sessione</span>
        </label>
        <div class="play-session-options play-span-2" id="playSessionOptions" hidden>
          <label class="settings-field"><span>Numero di partite</span>
            <input id="playRoundCount" type="number" min="2" max="20" value="3" inputmode="numeric" required disabled>
          </label>
          <p class="muted">Gioco, data e giocatori si inseriscono una volta. La durata è il totale della sessione.</p>
        </div>
        <p class="muted play-span-2" id="playSessionNote" hidden></p>
        <label class="settings-field play-span-2">
          <span>Modalità della partita</span>
          <select id="playMode" required>
            <option value="">Scegli la modalità…</option>
            <option value="competitive">Competitivo · vincitori individuali</option>
            <option value="cooperative">Cooperativo · esito di gruppo</option>
          </select>
          <small class="muted" id="playModeHelp"></small>
        </label>
        <fieldset class="play-players play-span-2">
          <legend>Giocatori</legend>
          <div class="play-copy-note" id="playCopyNote" hidden></div>
          <div class="play-fixed-players" id="playFixedPlayers" role="group" aria-label="Giocatori fissi: tocca per aggiungere o togliere" hidden></div>
          <div class="play-player-head" aria-hidden="true"><span>Nome</span><span>Punti</span><span>Vince</span><span></span></div>
          <div id="playPlayerRows"></div>
          <datalist id="playPlayerNames"></datalist>
          <div class="play-player-actions">
            <button class="button button-ghost" id="playAddPlayer" type="button">${icon("plus")}<span>Ospite</span></button>
            <output class="play-auto-count" id="playAutoCount" aria-live="polite"></output>
          </div>
        </fieldset>
        <div class="play-session-rounds play-span-2" id="playRounds" hidden></div>
        <label class="settings-field play-span-2">
          <span class="play-label-row">Cosa abbiamo fatto
            <button class="play-inline-action" id="playCopyActivity" type="button" hidden>Come l'ultima volta</button>
          </span>
          <input id="playActivity" type="text" maxlength="500" autocomplete="off" placeholder="Scenario, capitolo, missione, varianti…">
        </label>
        <label class="settings-field" id="playOutcomeField" hidden>
          <span>Esito del gruppo</span>
          <select id="playOutcome">
            <option value="">—</option>
            ${Object.entries(PLAY_OUTCOMES).map(([value, label]) => `<option value="${value}">${label}</option>`).join("")}
          </select>
        </label>
        <p class="muted play-span-2" id="playLegacyOutcome" hidden></p>
        <div class="settings-field play-location-field">
          <label for="playLocationSelect">Luogo</label>
          <select id="playLocationSelect"><option value="">—</option><option value="__new">Nuovo luogo…</option></select>
          <input id="playLocation" type="text" maxlength="120" autocomplete="off" placeholder="Nome del luogo, es. Casa" aria-label="Nuovo luogo">
        </div>
        <label class="settings-field play-span-2">
          <span>Com'è andata</span>
          <textarea id="playNotes" rows="3" maxlength="4000" placeholder="Momenti chiave, regole da ricordare, impressioni…"></textarea>
        </label>
        <label class="play-check play-span-2">
          <input id="playCompleted" type="checkbox">
          <span>Con questa partita abbiamo completato il gioco (campagna, finale, tutte le missioni)</span>
        </label>
      </div>
      <div class="dialog-actions">
        <button class="button button-ghost play-delete" type="button" id="deletePlay" hidden>Elimina</button>
        <button class="button button-ghost" type="button" id="cancelPlayDialog">Annulla</button>
        <button class="button button-primary" type="submit" id="savePlay">Salva partita</button>
      </div>
    </form>
  `;
  document.body.append(playDialog);
  const close = () => playDialog.close();
  playDialog.querySelector("#closePlayDialog").addEventListener("click", close);
  playDialog.querySelector("#cancelPlayDialog").addEventListener("click", close);
  playDialog.querySelector("#playAddPlayer").addEventListener("click", () => {
    addPlayerRow({}, {guest: true});
    playDialog.querySelector("#playPlayerRows .play-player-row:last-child input")?.focus();
  });
  playDialog.querySelector("#playLocationSelect").addEventListener("change", (event) => {
    const input = playDialog.querySelector("#playLocation");
    input.hidden = event.target.value !== "__new";
    if (!input.hidden) input.focus();
  });
  const gameInput = playDialog.querySelector("#playGame");
  gameInput.addEventListener("input", () => {
    playDialogContext.bggId = null;
    playDialogContext.modeTouched = false;
    playDialog.querySelector("#playMode").value = "";
    syncPlayMode();
    gameInput.setCustomValidity("Scegli un gioco dai risultati della ricerca");
    ++playGameSearchVersion;
    closePlayGameResults();
    clearTimeout(playGameSearchTimer);
    playGameSearchTimer = setTimeout(() => void searchPlayGames(), 160);
  });
  gameInput.addEventListener("focus", () => { if (!playDialogContext.bggId) void searchPlayGames(); });
  gameInput.addEventListener("blur", closePlayGameResults);
  gameInput.addEventListener("keydown", (event) => {
    const results = playDialog.querySelector("#playGameResults");
    const options = [...results.querySelectorAll("[role=option]")];
    if (event.key === "Escape" && !results.hidden) {
      event.preventDefault();
      event.stopPropagation();
      ++playGameSearchVersion;
      clearTimeout(playGameSearchTimer);
      closePlayGameResults();
    } else if (["ArrowDown", "ArrowUp"].includes(event.key)) {
      event.preventDefault();
      if (results.hidden) { void searchPlayGames(); return; }
      if (!options.length) return;
      const current = options.findIndex((option) => option.getAttribute("aria-selected") === "true");
      const index = current < 0 ? (event.key === "ArrowDown" ? 0 : options.length - 1)
        : (current + (event.key === "ArrowDown" ? 1 : -1) + options.length) % options.length;
      options.forEach((option, i) => option.setAttribute("aria-selected", String(i === index)));
      gameInput.setAttribute("aria-activedescendant", options[index].id);
      options[index].scrollIntoView({block: "nearest"});
    } else if (event.key === "Enter" && !results.hidden) {
      event.preventDefault();
      const selected = options.findIndex((option) => option.getAttribute("aria-selected") === "true");
      if (selected >= 0 || options.length === 1) void choosePlayGame(playDialogContext.matches[selected >= 0 ? selected : 0]);
    }
  });
  playDialog.querySelector("#playMode").addEventListener("change", () => {
    playDialogContext.modeTouched = true;
    syncPlayMode();
  });
  playDialog.querySelector("#playMultiple").addEventListener("change", () => { syncPlayMode(); syncPlayerCount(); });
  playDialog.querySelector("#playRoundCount").addEventListener("input", renderPlayRounds);
  playDialog.addEventListener("close", () => { ++playGameSearchVersion; clearTimeout(playGameSearchTimer); });
  playDialog.querySelector("#playCopyActivity").addEventListener("click", () => {
    playDialog.querySelector("#playActivity").value = playDialogContext?.defaults?.last_play?.activity || "";
  });
  playDialog.querySelector("#playForm").addEventListener("submit", (event) => {
    event.preventDefault();
    void savePlay();
  });
  playDialog.querySelector("#deletePlay").addEventListener("click", () => void deletePlay());
  return playDialog;
}

function playerRowForProfile(profileId) {
  return playDialog.querySelector(`.play-player-row[data-profile-id="${Number(profileId)}"]`);
}

// Giocatori fissi: un tocco li aggiunge o li toglie; gli ospiti si scrivono a mano.
function renderFixedPlayerChips() {
  const root = playDialog.querySelector("#playFixedPlayers");
  root.hidden = !playerProfiles.length;
  root.innerHTML = playerProfiles.map((profile) => {
    const selected = Boolean(playerRowForProfile(profile.id));
    return `<button type="button" class="play-fixed-chip ${selected ? "is-selected" : ""}" aria-pressed="${selected}" data-fixed-player="${Number(profile.id)}">
      ${playerAvatar(profile)}<span>${escapeHtml(profile.name)}</span><i aria-hidden="true">${icon(selected ? "check" : "plus")}</i></button>`;
  }).join("");
  root.querySelectorAll("[data-fixed-player]").forEach((button) => button.addEventListener("click", () => {
    const profile = profileById(button.dataset.fixedPlayer);
    const row = playerRowForProfile(profile.id);
    if (row) row.remove();
    else {
      // Una riga ospite vuota lasciata aperta viene riusata dal giocatore scelto.
      const empty = [...playDialog.querySelectorAll(".play-player-row.is-guest")].find((item) => !playerRowName(item)
        && !item.querySelector(".play-player-score").value && !item.querySelector(".play-winner input").checked);
      empty?.remove();
      addPlayerRow({name: profile.name});
    }
    syncPlayerCount();
    syncPlayMode();
    renderFixedPlayerChips();
    playDialog.querySelector(`[data-fixed-player="${Number(profile.id)}"]`)?.focus();
  }));
}

function addPlayerRow(player, {guest = false} = {}) {
  const rows = playDialog.querySelector("#playPlayerRows");
  const profile = guest ? null : profileForName(player.name);
  if (profile && playerRowForProfile(profile.id)) return;
  const row = document.createElement("div");
  row.className = `play-player-row ${profile ? "is-fixed" : "is-guest"}`;
  playDialogContext.playerSeq = (playDialogContext.playerSeq || 0) + 1;
  row.dataset.playerKey = String(playDialogContext.playerSeq);
  if (profile) {
    row.dataset.profileId = String(profile.id);
    row.dataset.playerName = profile.name;
  }
  const label = profile?.name || player.name || "giocatore";
  row.innerHTML = `
    ${profile
      ? `<span class="play-player-name">${playerAvatar(profile)}<span>${escapeHtml(profile.name)}</span></span>`
      : `<input class="play-player-name-input" type="text" maxlength="60" list="playPlayerNames" autocomplete="off" aria-label="Nome ospite" placeholder="Nome ospite" value="${escapeHtml(player.name || "")}">`}
    <input class="play-player-score" type="text" maxlength="20" inputmode="decimal" aria-label="Punti di ${escapeHtml(label)}" placeholder="—" value="${escapeHtml(player.score || "")}">
    <label class="play-winner" title="Vincitore"><input type="checkbox" aria-label="${escapeHtml(label)} vince" ${player.winner ? "checked" : ""}><span aria-hidden="true">${icon("crown")}</span></label>
    <button class="icon-button" type="button" aria-label="Togli ${escapeHtml(label)}">×</button>
  `;
  row.querySelector("button").addEventListener("click", () => {
    row.remove();
    syncPlayerCount();
    renderFixedPlayerChips();
  });
  row.addEventListener("input", syncPlayerCount);
  // Un ospite scritto con il nome di un giocatore fisso diventa quel giocatore.
  row.querySelector(".play-player-name-input")?.addEventListener("change", (event) => {
    const match = profileForName(event.target.value);
    if (!match) return;
    const values = {name: match.name, score: row.querySelector(".play-player-score").value, winner: row.querySelector(".play-winner input").checked};
    if (playerRowForProfile(match.id)) {
      row.remove();
    } else {
      const placeholder = document.createElement("div");
      row.replaceWith(placeholder);
      addPlayerRow(values);
      placeholder.replaceWith(rows.lastElementChild);
    }
    syncPlayerCount();
    renderFixedPlayerChips();
  });
  rows.append(row);
  syncPlayerCount();
  syncPlayMode();
}

function playerRowsData() {
  return [...playDialog.querySelectorAll(".play-player-row")].map((row) => ({
    name: playerRowName(row),
    score: row.querySelector(".play-player-score").value.trim() || null,
    winner: row.querySelector(".play-winner input").checked,
  })).filter((player) => player.name || player.score || player.winner);
}

function syncPlayerCount() {
  const named = Math.max(playDialogContext.count || 0, playIsMultiple() ? sessionParticipants().length : playerRowsData().length);
  playDialog.querySelector("#playAutoCount").textContent = named ? `${named} ${named === 1 ? "giocatore" : "giocatori"}` : "";
  renderPlayRounds();
}

function setPlayers(players) {
  playDialog.querySelector("#playPlayerRows").innerHTML = "";
  for (const player of players) addPlayerRow(player);
  if (!players.length && !playerProfiles.length) addPlayerRow({}, {guest: true});
  renderFixedPlayerChips();
  syncPlayerCount();
}

// Luoghi: menu che si alimenta con i luoghi già usati (i più frequenti prima) e «Nuovo luogo…».
function playLocationValue() {
  const select = playDialog.querySelector("#playLocationSelect");
  const input = playDialog.querySelector("#playLocation");
  return (select.hidden || select.value === "__new" ? input.value : select.value).trim() || null;
}

function setPlayLocation(value) {
  const select = playDialog.querySelector("#playLocationSelect");
  const input = playDialog.querySelector("#playLocation");
  const known = [...select.options].find((option) => option.value && option.value !== "__new" && playerNameKey(option.value) === playerNameKey(value));
  select.hidden = select.options.length <= 2;
  if (select.hidden) {
    input.hidden = false;
    input.value = value || "";
  } else if (known || !value) {
    select.value = known ? known.value : "";
    input.hidden = true;
    input.value = "";
  } else {
    select.value = "__new";
    input.hidden = false;
    input.value = value;
  }
}

function renderLocationOptions(locations) {
  const current = playLocationValue();
  const select = playDialog.querySelector("#playLocationSelect");
  select.innerHTML = `<option value="">—</option>${(locations || []).map((name) =>
    `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join("")}<option value="__new">Nuovo luogo…</option>`;
  setPlayLocation(current);
}

// Players, place and activity are copied from the last play: of this game, else any.
function applyPlayDefaults(defaults, {copy}) {
  playDialogContext.defaults = defaults;
  if (defaults.profiles) {
    playerProfiles = defaults.profiles;
    playerProfilesLoaded = true;
  }
  playDialog.querySelector("#playPlayerNames").innerHTML = (defaults.guest_names || defaults.player_names || [])
    .map((name) => `<option value="${escapeHtml(name)}"></option>`).join("");
  renderLocationOptions(defaults.locations || []);
  renderFixedPlayerChips();
  const last = defaults.last_play;
  const note = playDialog.querySelector("#playCopyNote");
  const copyActivity = playDialog.querySelector("#playCopyActivity");
  copyActivity.hidden = !(defaults.same_game && last?.activity);
  copyActivity.textContent = last?.activity ? `Come l'ultima volta: ${last.activity}` : "Come l'ultima volta";
  if (!copy) {
    note.hidden = true;
    if (playDialogContext.presetPlayers && !playLocationValue()) setPlayLocation(last?.location || "");
    return;
  }
  if (!last) {
    note.hidden = true;
    setPlayers([]);
    return;
  }
  setPlayers((last.players || []).map((player) => ({name: player.name})));
  if (!playLocationValue()) setPlayLocation(last.location || "");
  note.hidden = false;
  note.innerHTML = `
    <span>Giocatori ripresi dall'ultima partita${defaults.same_game ? "" : ` (${escapeHtml(last.title)})`} del ${escapeHtml(playDate(last.played_on))}.</span>
    <button class="play-inline-action" type="button" id="playClearCopy">Svuota</button>
  `;
  note.querySelector("#playClearCopy").addEventListener("click", () => {
    setPlayers([]);
    note.hidden = true;
  });
}

async function openPlayDialog({bggId = null, title = "", play = null, players = null, group = null, duration = null, count = 0, onSaved = null} = {}) {
  ensurePlayDialog();
  try { await loadPlayerProfiles(); } catch (_) { /* il modulo funziona anche senza profili */ }
  const context = {bggId: play ? Number(play.bgg_id) : (bggId ? Number(bggId) : null), play, group, onSaved, defaults: null, modeTouched: false, rounds: [], playerSeq: 0,
    count, presetPlayers: Boolean(players?.length || count || duration),
    sessionRequestId: Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("")};
  context.fixed = Boolean(context.bggId);
  playDialogContext = context;
  const form = playDialog.querySelector("#playForm");
  form.reset();
  playDialog.querySelector("#playModeHelp").textContent = "Scegli prima un gioco.";
  closePlayGameResults();
  playDialog.querySelector("#playGame").setCustomValidity("");
  playDialog.querySelector("#playMode").value = play?.play_mode || "";
  playDialog.querySelector("#playDialogTitle").textContent = play ? "Modifica partita" : "Registra partita";
  playDialog.querySelector("#deletePlay").hidden = !play || Boolean(group);
  playDialog.querySelector("#playMultipleField").hidden = Boolean(play);
  const sessionNote = playDialog.querySelector("#playSessionNote");
  sessionNote.hidden = !play?.session && !group;
  sessionNote.textContent = play?.session ? `Partita ${play.session_round} della sessione. La durata complessiva è condivisa con le altre partite della sessione.` : "";
  if (group) sessionNote.textContent = `Modifica tutte le ${group.length} partite con un solo salvataggio.`;
  playDialog.querySelector("#playCopyNote").hidden = true;
  const dateInput = playDialog.querySelector("#playDate");
  dateInput.max = todayIso();
  dateInput.value = play?.played_on || todayIso();
  const fixed = Boolean(playDialogContext.bggId);
  playDialog.querySelector("#playGameField").hidden = fixed;
  const fixedLabel = playDialog.querySelector("#playGameFixed");
  fixedLabel.hidden = !fixed;
  fixedLabel.innerHTML = fixed ? `<span>Gioco</span><strong>${escapeHtml(play?.title || title || `BGG #${playDialogContext.bggId}`)}</strong>` : "";
  playDialog.querySelector("#playGame").required = !fixed;
  if (play) {
    setPlayers(play.players || []);
    playDialog.querySelector("#playDuration").value = (play.session ? play.session.duration_minutes : play.duration_minutes) || "";
    playDialog.querySelector("#playActivity").value = play.activity || "";
    playDialog.querySelector("#playOutcome").value = play.outcome || "";
    setPlayLocation(play.location || "");
    playDialog.querySelector("#playNotes").value = play.notes || "";
    playDialog.querySelector("#playCompleted").checked = Boolean(play.completed_game);
  } else {
    setPlayLocation("");
    setPlayers(players || []);
    playDialog.querySelector("#playDuration").value = duration || "";
  }
  const roundCount = playDialog.querySelector("#playRoundCount");
  roundCount.max = String(group?.length || 20);
  if (group) {
    playDialog.querySelector("#playDialogTitle").textContent = "Modifica partite";
    playDialog.querySelector("#playMultiple").checked = true;
    roundCount.value = String(group.length);
    const names = [...new Set(group.flatMap((item) => (item.players || []).map((player) => player.name)))];
    setPlayers(names.map((name) => ({name})));
    const participants = sessionParticipants();
    context.rounds = group.map((item) => ({
      outcome: item.outcome || "",
      winners: participants.filter((player) => item.players.some((entry) => samePlayPlayer(entry.name, player.name) && entry.winner)).map((player) => player.key),
      scores: Object.fromEntries(participants.map((player) => [player.key, item.players.find((entry) => samePlayPlayer(entry.name, player.name))?.score || ""])),
    }));
    const day = groupPlaysByDay(group)[0];
    playDialog.querySelector("#playDuration").value = day.minutes || "";
    playDialog.querySelector("#playActivity").value = latestPlayText(group, "activity");
    playDialog.querySelector("#playNotes").value = latestPlayText(group, "notes");
    playDialog.querySelector("#playCompleted").checked = group.some((item) => item.completed_game);
    syncPlayMode();
  }
  openDialog(playDialog, {focus: fixed ? dateInput : playDialog.querySelector("#playGame")});
  try {
    const defaultsGameId = context.bggId;
    const defaults = await api(`/api/plays/defaults${defaultsGameId ? `?bgg_id=${defaultsGameId}` : ""}`);
    if (context !== playDialogContext || !playDialog.open || context.bggId !== defaultsGameId) return;
    applyPlayDefaults(defaults, {copy: !play && !context.presetPlayers && context.bggId === (bggId ? Number(bggId) : null)});
    if (context.fixed) applySuggestedPlayMode(defaults.suggested_mode);
  } catch (error) {
    showToast(error.message, true);
  }
}

async function savePlay() {
  const form = playDialog.querySelector("#playForm");
  if (!playDialogContext.bggId) {
    playDialog.querySelector("#playGame").setCustomValidity("Scegli un gioco dai risultati della ricerca");
  }
  if (!form.reportValidity() || !playDialogContext.bggId) return;
  const dateInput = playDialog.querySelector("#playDate");
  if (!dateInput.value) {
    dateInput.reportValidity();
    return;
  }
  const number = (selector) => {
    const value = Number(playDialog.querySelector(selector).value);
    return Number.isInteger(value) && value > 0 ? value : null;
  };
  const text = (selector) => playDialog.querySelector(selector).value.trim() || null;
  const context = playDialogContext;
  const multiple = playIsMultiple();
  const participants = sessionParticipants();
  const players = multiple ? participants.map((player) => ({name: player.name})) : playerRowsData();
  const payload = {
    played_on: dateInput.value,
    players,
    player_count: Math.max(context.play?.player_count || context.count || 0, players.length) || null,
    duration_minutes: number("#playDuration"),
    activity: text("#playActivity"),
    play_mode: playDialog.querySelector("#playMode").value,
    ...(playDialog.querySelector("#playMode").value === "cooperative"
      ? {outcome: playDialog.querySelector("#playOutcome").value || null} : {}),
    location: playLocationValue(),
    notes: text("#playNotes"),
    completed_game: playDialog.querySelector("#playCompleted").checked,
  };
  if (context.play?.session && !context.group) {
    payload.session_duration_minutes = payload.duration_minutes;
    delete payload.duration_minutes;
  }
  if (multiple) {
    payload.request_id = context.sessionRequestId;
    delete payload.outcome;
    payload.rounds = context.rounds.slice(0, number("#playRoundCount")).map((round) => ({
      winner_indices: payload.play_mode === "competitive" ? participants.flatMap((player, i) => round.winners.includes(player.key) ? [i] : []) : [],
      outcome: payload.play_mode === "cooperative" ? round.outcome || null : null,
      scores: participants.map((player) => (round.scores[player.key] || "").trim() || null),
    }));
  }
  if (context.group) {
    delete payload.request_id;
    payload.rounds = payload.rounds.map((round, index) => ({
      id: context.group[index].id, updated_at: context.group[index].updated_at,
      outcome: round.outcome,
      players: participants.map((player, i) => ({name: player.name, score: round.scores[i], winner: round.winner_indices.includes(i)}))
        .filter((player) => context.group[index].players.some((entry) => samePlayPlayer(entry.name, player.name))
          || !context.group.some((item) => item.players.some((entry) => samePlayPlayer(entry.name, player.name))))
        .map((player) => ({...player, name: context.group[index].players.find((entry) => samePlayPlayer(entry.name, player.name))?.name || player.name})),
    }));
  }
  const button = playDialog.querySelector("#savePlay");
  button.disabled = true;
  try {
    const result = context.group
      ? await api(`/api/plays/${context.play.id}/group`, {
          method: "PATCH", headers: {"Content-Type": "application/json"}, body: JSON.stringify(payload),
        })
      : context.play
      ? await api(`/api/plays/${context.play.id}`, {
          method: "PATCH", headers: {"Content-Type": "application/json"}, body: JSON.stringify(payload),
        })
      : await api(`/api/games/${context.bggId}/${multiple ? "play-sessions" : "plays"}`, {
          method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(payload),
        });
    playDialog.close();
    const play = multiple ? result.items[0] : result;
    showToast(context.play ? "Partita aggiornata." : multiple ? `Sessione registrata: ${result.items.length} partite.` : `Partita a ${play.title} registrata.`);
    await context.onSaved?.(play);
  } catch (error) {
    showToast(error.message, true);
  } finally {
    button.disabled = false;
  }
}

async function deletePlay() {
  const play = playDialogContext?.play;
  if (!play || !window.confirm(`Eliminare la partita a ${play.title} del ${playDate(play.played_on)}?`)) return;
  try {
    await api(`/api/plays/${play.id}`, {method: "DELETE"});
    playDialog.close();
    showToast("Partita eliminata.");
    await playDialogContext.onSaved?.(null);
  } catch (error) {
    showToast(error.message, true);
  }
}

// Section of the Ludoteca game page: last plays and quick logging.
// The play diary lives in Partite: the game page only shows how many plays exist.
async function refreshGamePlayCount(game, imported = 0) {
  const link = document.querySelector("#gamePlaysCount");
  if (!link) return;
  try {
    const payload = await api(`/api/plays?bgg_id=${game.bgg_id}&limit=1`);
    if (!link.isConnected) return;
    const total = Number(payload.total || 0);
    const last = payload.items?.[0]?.played_on;
    if (total) {
      link.innerHTML = `${icon("check")}<span>${formatNumber(total, 0)} ${total === 1 ? "partita" : "partite"}</span>`;
      if (last) link.title = `Ultima partita: ${playDate(last)}. Apri il diario delle partite.`;
    } else if (imported) {
      link.innerHTML = `<span>${formatNumber(imported, 0)} su BGG</span>`;
      link.title = "Partite riportate da BoardGameGeek; apri il diario per registrarne qui.";
    } else {
      return;
    }
    link.hidden = false;
  } catch (_) {
    // The counter is a convenience; the button keeps working without it.
  }
}

function playMonthChart(months) {
  const now = new Date();
  const series = Array.from({length: 12}, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth() - 11 + index, 1);
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
    return {key, label: date.toLocaleDateString("it-IT", {month: "narrow"}), title: date.toLocaleDateString("it-IT", {month: "long", year: "numeric"}),
      plays: Number((months || []).find((item) => item.month === key)?.plays || 0)};
  });
  const max = Math.max(1, ...series.map((item) => item.plays));
  return `
    <ol class="play-months" aria-label="Partite negli ultimi 12 mesi">
      ${series.map((item) => `
        <li title="${escapeHtml(`${item.title}: ${item.plays} partite`)}">
          <span class="play-month-bar" style="--h:${Math.round((item.plays / max) * 100)}%"><b>${item.plays || ""}</b></span>
          <small aria-hidden="true">${escapeHtml(item.label)}</small>
        </li>
      `).join("")}
    </ol>
  `;
}

function playedGameCard(game, stats) {
  const plays = stats?.plays || 0;
  const lastPlayed = stats?.last_played_on || game.progress?.played_at;
  const lines = [
    plays ? `${formatNumber(plays, 0)} ${plays === 1 ? "partita" : "partite"}` : "Giocato",
    lastPlayed ? `${plays ? "ultima " : ""}${playDate(lastPlayed)}` : "",
  ].filter(Boolean).join(" · ");
  if (isNewUi()) {
    return `
      <article class="nu-cell" data-box-host>
        <a class="nu-cell-link" href="/games/${encodeURIComponent(game.bgg_id)}" data-nav aria-label="Apri ${escapeHtml(game.title)}">
          <span class="nu-stand">${boxMarkup(game.bgg_id, game.title, Boolean(game.bgg_metadata?.cover_url))}</span>
          <strong class="nu-cell-title">${escapeHtml(game.title)}</strong>
          <span class="nu-cell-data">${lines.split(" · ").map((line) => `<span>${escapeHtml(line)}</span>`).join("")}</span>
          ${game.progress?.completed ? `<span class="nu-cell-done">${icon("crown")}Completato</span>` : ""}
        </a>
      </article>`;
  }
  return `
    <a class="trophy-card" href="/games/${encodeURIComponent(game.bgg_id)}" data-nav>
      <span class="trophy-crown" aria-hidden="true">${icon(game.progress?.completed ? "crown" : "diamond")}</span>
      <span class="trophy-cover">${game.bgg_metadata?.cover_url
        ? `<img src="${coverSrc(game.bgg_id)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
        : `<span class="trophy-cover-fallback">${escapeHtml(initials(game.title))}</span>`}</span>
      <span class="trophy-card-body">
        <strong>${escapeHtml(game.title)}</strong>
        <small>${escapeHtml(lines)}</small>
        <span class="trophy-achievements">${completionAchievementMarkup(game)}</span>
      </span>
    </a>
  `;
}

// ---------------------------------------------------------------------------
// Statistiche per periodo (giorno, settimana, mese, anno, sempre), condivise da Partite e profili.
// ---------------------------------------------------------------------------
const PLAY_PERIODS = [["day", "Giorno"], ["week", "Settimana"], ["month", "Mese"], ["year", "Anno"], ["all", "Sempre"]];

function playHours(minutes) {
  const value = Number(minutes) || 0;
  if (!value) return "0";
  return value < 60 ? `${value} min` : `${formatNumber(value / 60, value < 600 ? 1 : 0)} h`;
}

function capitalizeFirst(text) {
  return text ? text.charAt(0).toLocaleUpperCase("it-IT") + text.slice(1) : text;
}

function playPeriodLabel(stats) {
  return capitalizeFirst(playPeriodText(stats));
}

function playPeriodText(stats) {
  const start = new Date(`${stats.start}T12:00:00`);
  const end = new Date(`${stats.end}T12:00:00`);
  if (stats.period === "day") return playDate(stats.start, {weekday: "long", day: "numeric", month: "long", year: "numeric"});
  if (stats.period === "week") {
    const sameMonth = start.getMonth() === end.getMonth();
    const left = start.toLocaleDateString("it-IT", sameMonth ? {day: "numeric"} : {day: "numeric", month: "short"});
    return `${left} – ${end.toLocaleDateString("it-IT", {day: "numeric", month: sameMonth ? "long" : "short", year: "numeric"})}`;
  }
  if (stats.period === "month") return start.toLocaleDateString("it-IT", {month: "long", year: "numeric"});
  if (stats.period === "year") return String(start.getFullYear());
  return stats.first_played_on ? `Dal ${playDate(stats.first_played_on)}` : "Tutto lo storico";
}

function playPreviousLabel(period) {
  return {day: "il giorno prima", week: "la settimana prima", month: "il mese prima", year: "l'anno prima"}[period] || "";
}

function playDelta(current, previous, period, format = (value) => formatNumber(value, 0)) {
  if (!previous || period === "all") return "";
  const diff = Number(current || 0) - Number(previous || 0);
  if (!diff) return `<small class="play-kpi-delta">come ${playPreviousLabel(period)}</small>`;
  return `<small class="play-kpi-delta ${diff > 0 ? "is-up" : "is-down"}">${diff > 0 ? "+" : "−"}${format(Math.abs(diff))} rispetto al${{
    day: " giorno", week: "la settimana", month: " mese", year: "l'anno"}[period]} prima</small>`;
}

function playSeriesLabel(item, period, index, count) {
  const date = new Date(`${item.start}T12:00:00`);
  if (period === "week") return date.toLocaleDateString("it-IT", {weekday: "short"});
  if (period === "month") {
    const day = date.getDate();
    return day === 1 || day % 5 === 0 ? String(day) : "";
  }
  if (item.key.length === 4) return item.key;
  if (period === "all" && count > 12) return date.getMonth() === 0 || index === 0 ? date.toLocaleDateString("it-IT", {month: "short", year: "2-digit"}) : "";
  return date.toLocaleDateString("it-IT", {month: "narrow"});
}

function playSeriesTitle(item, period) {
  if (period === "week" || period === "month") return playDate(item.start, {weekday: "long", day: "numeric", month: "long"});
  if (item.key.length === 4) return item.key;
  return playDate(item.start, {month: "long", year: "numeric"});
}

function playStatsChart(stats, metric) {
  const series = stats.series || [];
  if (!series.length) return "";
  const value = (item) => metric === "minutes" ? Number(item.minutes || 0) : Number(item.plays || 0);
  const max = Math.max(1, ...series.map(value));
  const today = todayIso();
  const drill = stats.period === "week" || stats.period === "month" ? "day" : "month";
  return `
    <div class="play-chart" role="list" aria-label="${metric === "minutes" ? "Tempo di gioco" : "Partite"} per ${stats.period === "week" || stats.period === "month" ? "giorno" : stats.series[0].key.length === 4 ? "anno" : "mese"}"
         style="--bars:${series.length}">
      ${series.map((item, index) => {
        const amount = value(item);
        const text = `${playSeriesTitle(item, stats.period)}: ${metric === "minutes" ? playDuration(amount) || "nessun tempo registrato" : `${amount} ${amount === 1 ? "partita" : "partite"}`}`;
        const target = item.key.length === 4 ? {period: "year", anchor: item.start} : {period: drill, anchor: item.start};
        const future = item.start > today;
        return `<button type="button" class="play-chart-bar ${amount ? "" : "is-empty"} ${item.start <= today && item.end >= today ? "is-today" : ""}" role="listitem"
                  data-stats-drill="${target.period}" data-stats-anchor="${item.start}" ${future ? "disabled" : ""}
                  aria-label="${escapeHtml(text)}" data-tip="${escapeHtml(text)}">
            <span class="play-chart-fill" style="--h:${Math.round((amount / max) * 100)}%">${amount && series.length <= 14
              ? `<b>${escapeHtml(metric === "minutes" ? playHours(amount) : String(amount))}</b>` : ""}</span>
            <small aria-hidden="true">${escapeHtml(playSeriesLabel(item, stats.period, index, series.length))}</small>
          </button>`;
      }).join("")}
    </div>`;
}

function playStatsGames(games, {focus = false} = {}) {
  if (!games.length) return '<p class="play-empty">Nessun gioco nel periodo.</p>';
  const max = Math.max(1, ...games.map((game) => game.plays));
  return `<ol class="play-rank-list">${games.slice(0, 8).map((game) => `
    <li><a class="play-rank-row" href="/games/${Number(game.bgg_id)}" data-nav>
      <span class="play-rank-cover">${game.has_cover ? `<img src="${coverSrc(game.bgg_id)}" alt="" loading="lazy">` : escapeHtml(initials(game.title))}</span>
      <span class="play-rank-body">
        <strong>${escapeHtml(game.title)}</strong>
        <small>${formatNumber(game.plays, 0)} ${game.plays === 1 ? "partita" : "partite"}${game.minutes ? ` · ${escapeHtml(playDuration(game.minutes))}` : ""}${focus && game.wins ? ` · ${formatNumber(game.wins, 0)} ${game.wins === 1 ? "vittoria" : "vittorie"}` : ""}</small>
        <span class="play-rank-bar" style="--w:${Math.round((game.plays / max) * 100)}%"></span>
      </span>
    </a></li>`).join("")}</ol>${games.length > 8 ? `<p class="play-empty">e altri ${games.length - 8} giochi.</p>` : ""}`;
}

function playStatsPlayers(players, {label = "partite"} = {}) {
  if (!players.length) return '<p class="play-empty">Nessun giocatore con nome nel periodo.</p>';
  return `<ol class="play-rank-list">${players.slice(0, 10).map((player) => {
    const profile = player.profile_id ? profileById(player.profile_id) : null;
    const body = `${playerAvatar(profile, {name: player.name})}
      <span class="play-rank-body"><strong>${escapeHtml(player.name)}</strong>
        <small>${formatNumber(player.plays, 0)} ${label === "insieme" ? (player.plays === 1 ? "partita insieme" : "partite insieme") : (player.plays === 1 ? "partita" : "partite")}${
          player.wins ? ` · <b>${formatNumber(player.wins, 0)}</b> ${player.wins === 1 ? "vittoria" : "vittorie"}` : ""}${
          player.minutes ? ` · ${escapeHtml(playHours(player.minutes))}` : ""}</small></span>`;
    return `<li>${profile
      ? `<a class="play-rank-row is-person" href="${playerHref(profile)}" data-nav>${body}</a>`
      : `<button class="play-rank-row is-person" type="button" data-plays-player="${escapeHtml(player.name)}">${body}</button>`}</li>`;
  }).join("")}</ol>`;
}

const playStatsState = {period: "month", anchor: null, metric: "plays"};

async function renderPlayStats(root, {playerId = null, player = "", onSaved = null} = {}) {
  const state = playStatsState;
  const params = new URLSearchParams({period: state.period});
  if (state.anchor) params.set("anchor", state.anchor);
  if (playerId) params.set("player_id", String(playerId));
  else if (player) params.set("player", player);
  root.innerHTML = `<div class="skeleton play-stats-skeleton"></div>`;
  let stats;
  try {
    stats = await api(`/api/plays/stats?${params}`);
  } catch (error) {
    root.innerHTML = `<div class="empty">${escapeHtml(error.message)}</div>`;
    return;
  }
  if (!root.isConnected) return;
  const focus = Boolean(playerId || player);
  const totals = stats.totals;
  const previous = stats.previous;
  const rate = totals.decided ? Math.round((totals.wins / totals.decided) * 100) : null;
  root.innerHTML = `
    <div class="play-stats-bar">
      <div class="catalog-view-switch play-period-switch" role="group" aria-label="Periodo">
        ${PLAY_PERIODS.map(([key, label]) => `<button type="button" class="view-switch-button ${state.period === key ? "is-active" : ""}"
          aria-pressed="${state.period === key}" data-stats-period="${key}">${label}</button>`).join("")}
      </div>
      <div class="play-period-nav">
        <button class="icon-button" type="button" data-stats-step="${escapeHtml(stats.prev_anchor || "")}" ${stats.prev_anchor ? "" : "disabled"}
                aria-label="Periodo precedente" title="Periodo precedente">${icon("caret-left")}</button>
        <strong class="play-period-label" aria-live="polite">${escapeHtml(playPeriodLabel(stats))}</strong>
        <button class="icon-button" type="button" data-stats-step="${escapeHtml(stats.next_anchor || "")}" ${stats.next_anchor ? "" : "disabled"}
                aria-label="Periodo successivo" title="Periodo successivo">${icon("caret-right")}</button>
        ${state.period !== "all" && !(stats.start <= todayIso() && stats.end >= todayIso())
          ? `<button class="play-inline-action" type="button" data-stats-today>Oggi</button>` : ""}
      </div>
    </div>
    <div class="play-kpis">
      <div class="play-kpi"><span>Partite</span><strong>${formatNumber(totals.plays, 0)}</strong>${playDelta(totals.plays, previous?.plays, stats.period)}</div>
      <div class="play-kpi"><span>Tempo di gioco</span><strong>${escapeHtml(playHours(totals.minutes))}</strong>${playDelta(totals.minutes, previous?.minutes, stats.period, playHours)}</div>
      <div class="play-kpi"><span>Giochi diversi</span><strong>${formatNumber(totals.games, 0)}</strong></div>
      <div class="play-kpi"><span>Giornate di gioco</span><strong>${formatNumber(totals.days, 0)}</strong></div>
      ${focus
        ? `<div class="play-kpi"><span>Vittorie</span><strong>${formatNumber(totals.wins, 0)}</strong><small class="play-kpi-delta">${rate === null ? "nessun esito registrato" : `${rate}% delle ${formatNumber(totals.decided, 0)} con esito`}</small></div>`
        : `<div class="play-kpi"><span>Giocatori</span><strong>${formatNumber(totals.players, 0)}</strong></div>`}
    </div>
    <div data-insights></div>
    ${stats.series.length ? `
      <section class="play-stats-block play-stats-chart-block">
        <div class="play-stats-block-head">
          <h2>${state.metric === "minutes" ? "Tempo di gioco" : "Partite"} ${stats.period === "week" || stats.period === "month" ? "per giorno" : stats.series[0].key.length === 4 ? "per anno" : "per mese"}</h2>
          <div class="catalog-view-switch play-metric-switch" role="group" aria-label="Misura del grafico">
            <button type="button" class="view-switch-button ${state.metric === "plays" ? "is-active" : ""}" aria-pressed="${state.metric === "plays"}" data-stats-metric="plays">Partite</button>
            <button type="button" class="view-switch-button ${state.metric === "minutes" ? "is-active" : ""}" aria-pressed="${state.metric === "minutes"}" data-stats-metric="minutes">Ore</button>
          </div>
        </div>
        ${playStatsChart(stats, state.metric)}
        <p class="play-chart-hint">Tocca una barra per aprire quel ${stats.period === "week" || stats.period === "month" ? "giorno" : stats.series[0].key.length === 4 ? "anno" : "mese"}.</p>
      </section>` : ""}
    <div class="play-stats-grid">
      <section class="play-stats-block"><h2>Giochi</h2>${playStatsGames(stats.games, {focus})}</section>
      <section class="play-stats-block"><h2>${focus ? "Ha giocato con" : "Giocatori"}</h2>${playStatsPlayers(focus ? stats.companions : stats.players, {label: focus ? "insieme" : "partite"})}</section>
      ${stats.locations.length ? `<section class="play-stats-block"><h2>Luoghi</h2><ol class="play-place-list">${stats.locations.map((place) => `
        <li><span>${icon("pin")}${escapeHtml(place.name)}</span><small>${formatNumber(place.plays, 0)} ${place.plays === 1 ? "partita" : "partite"}</small></li>`).join("")}</ol></section>` : ""}
    </div>
    <section class="play-stats-block play-stats-diary">
      <h2>Partite del periodo</h2>
      <div class="plays-log" data-stats-diary>${totals.plays ? skeletons() : '<p class="play-empty">Nessuna partita in questo periodo.</p>'}</div>
    </section>`;
  mountInsights(root.querySelector("[data-insights]"), stats, {focus, playHours, playDate, showYear: () => {
    state.period = "year";
    rerender();
  }});
  const rerender = () => void renderPlayStats(root, {playerId, player, onSaved});
  root.querySelectorAll("[data-stats-period]").forEach((button) => button.addEventListener("click", () => {
    state.period = button.dataset.statsPeriod;
    rerender();
  }));
  root.querySelectorAll("[data-stats-step]").forEach((button) => button.addEventListener("click", () => {
    if (!button.dataset.statsStep) return;
    state.anchor = button.dataset.statsStep;
    rerender();
  }));
  root.querySelector("[data-stats-today]")?.addEventListener("click", () => { state.anchor = null; rerender(); });
  root.querySelectorAll("[data-stats-metric]").forEach((button) => button.addEventListener("click", () => {
    state.metric = button.dataset.statsMetric;
    rerender();
  }));
  root.querySelectorAll("[data-stats-drill]").forEach((button) => button.addEventListener("click", () => {
    state.period = button.dataset.statsDrill;
    state.anchor = button.dataset.statsAnchor;
    rerender();
  }));
  bindPlayDiary(root.querySelector(".play-stats-grid"), [], onSaved);
  const diary = root.querySelector("[data-stats-diary]");
  if (!totals.plays) return;
  const listParams = new URLSearchParams({limit: "200", date_from: stats.start, date_to: stats.end});
  if (playerId) listParams.set("player_id", String(playerId));
  else if (player) listParams.set("player", player);
  try {
    const plays = await api(`/api/plays?${listParams}`);
    if (!diary.isConnected) return;
    diary.innerHTML = playDiaryMarkup(plays.items, {months: stats.period === "year" || stats.period === "all"});
    bindPlayDiary(diary, plays.items, onSaved);
  } catch (error) {
    diary.innerHTML = `<div class="empty">${escapeHtml(error.message)}</div>`;
  }
}

// ---------------------------------------------------------------------------
// Pagina Partite
// ---------------------------------------------------------------------------
function playPeopleStrip(summary) {
  const counts = new Map((summary.players || []).filter((item) => item.profile_id).map((item) => [Number(item.profile_id), item]));
  const profiles = [...playerProfiles].sort((a, b) => (counts.get(b.id)?.plays || 0) - (counts.get(a.id)?.plays || 0) || a.name.localeCompare(b.name, "it"));
  return `
    <div class="plays-people-heading"><span>Giocatori</span>
      <button class="play-inline-action" type="button" data-player-new>${icon("plus")} ${profiles.length ? "Nuovo giocatore" : "Crea un profilo"}</button>
    </div>
    <div class="plays-people" aria-label="Giocatori fissi">
      ${profiles.map((profile) => {
        const stats = counts.get(Number(profile.id));
        return `<a class="plays-person" href="${playerHref(profile)}" data-nav>
          ${playerAvatar(profile, {className: "is-large"})}
          <strong>${escapeHtml(profile.name)}</strong>
          <small>${stats ? `${formatNumber(stats.plays, 0)} partite${stats.wins ? ` · ${formatNumber(stats.wins, 0)} ${icon("crown")}` : ""}` : "nessuna partita"}</small>
        </a>`;
      }).join("")}
      ${profiles.length ? "" : `<p class="plays-people-hint">Crea i profili dei giocatori fissi per sceglierli con un tocco quando registri una partita.</p>`}
    </div>`;
}

function renderPagedDiary(list, params, plays) {
  const filtered = playsState.q || playsState.player || playsState.bggId;
  const diary = isNewUi()
    ? playNightsMarkup(plays.items, {partial: Boolean(plays.next), featured: !filtered})
    : playDiaryMarkup(plays.items);
  list.innerHTML = diary + (plays.next
    ? `<div class="library-actions">
        <button class="button button-ghost" id="loadPreviousPlays" type="button">Carica le precedenti</button>
        <span class="muted" role="status">${formatNumber(plays.items.length, 0)} di ${formatNumber(plays.total, 0)} partite</span>
      </div>` : "");
  bindPlayDiary(list, plays.items, () => refreshPlaysPage());
  const button = list.querySelector("#loadPreviousPlays");
  button?.addEventListener("click", async () => {
    if (button.disabled) return;
    button.disabled = true;
    const status = button.parentElement.querySelector("[role=status]");
    status.textContent = "Caricamento…";
    const nextParams = new URLSearchParams(params);
    nextParams.set("before_date", plays.next.played_on);
    nextParams.set("before_id", plays.next.id);
    try {
      const next = await api(`/api/plays?${nextParams}`);
      if (!button.isConnected) return;
      if (button.closest("#playsList")?.getAttribute("aria-busy") === "true") return;
      const top = window.scrollY;
      const items = new Map(plays.items.map((item) => [item.id, item]));
      for (const item of next.items) if (!items.has(item.id)) items.set(item.id, item);
      renderPagedDiary(list, params, {...next, items: Array.from(items.values())});
      window.scrollTo({top, behavior: "instant"});
      const firstNew = next.items[0];
      const firstNewDay = firstNew && list.querySelector(`time[datetime="${CSS.escape(firstNew.played_on)}"]`);
      firstNewDay?.setAttribute("tabindex", "-1");
      firstNewDay?.focus({preventScroll: true});
    } catch (error) {
      if (!button.isConnected) return;
      status.textContent = error.message;
      button.disabled = false;
      button.textContent = "Riprova";
    }
  });
}

let playDiaryRequest = 0;

async function refreshPlaysPage() {
  const request = ++playDiaryRequest;
  const oldPage = document.querySelector("#loadPreviousPlays");
  if (oldPage) {
    oldPage.disabled = true;
    oldPage.closest("#playsList").setAttribute("aria-busy", "true");
  }
  const list = document.querySelector("#playsList");
  if (!list) return;
  const params = new URLSearchParams({limit: "200"});
  if (playsState.q) params.set("q", playsState.q);
  if (playsState.player) params.set("player", playsState.player);
  if (playsState.bggId) params.set("bgg_id", String(playsState.bggId));
  try {
    const [summary, plays, games] = await Promise.all([
      api("/api/plays/summary"),
      playsState.view === "log" ? api(`/api/plays?${params.toString()}`) : Promise.resolve({items: [], total: 0}),
      api("/api/games?owned=true&played=true&sort=played_desc&limit=500&offset=0"),
      loadPlayerProfiles({force: true}),
    ]);
    if (!list.isConnected || request !== playDiaryRequest) return;
    list.removeAttribute("aria-busy");
    const completed = (games.items || []).filter((game) => game.progress?.completed);
    document.querySelector("#playsStatPlays").textContent = formatNumber(summary.plays, 0);
    document.querySelector("#playsStatHours").textContent = playHours(summary.minutes);
    document.querySelector("#playsStatGames").textContent = formatNumber((games.items || []).length, 0);
    document.querySelector("#playsStatCompleted").textContent = formatNumber(completed.length, 0);
    document.querySelector("#playsSummary").textContent = summary.last_played_on
      ? `Ultima partita il ${playDate(summary.last_played_on)} · ${formatNumber(summary.this_year, 0)} quest'anno`
      : "Registra le partite per costruire il tuo diario di gioco";
    document.querySelector("#playsPeople").innerHTML = playPeopleStrip(summary);
    document.querySelector("[data-player-new]")?.addEventListener("click", () => void openPlayerDialog({onSaved: () => refreshPlaysPage()}));
    const playerSelect = document.querySelector("#playsPlayer");
    const names = summary.players.map((player) => player.name);
    if (playsState.player && !names.some((name) => playerNameKey(name) === playerNameKey(playsState.player))) names.push(playsState.player);
    playerSelect.innerHTML = `<option value="">Tutti i giocatori</option>${names
      .map((name) => `<option value="${escapeHtml(name)}" ${playerNameKey(name) === playerNameKey(playsState.player) ? "selected" : ""}>${escapeHtml(name)}</option>`).join("")}`;

    const filterGame = playsState.bggId ? (games.items || []).find((game) => Number(game.bgg_id) === playsState.bggId) : null;
    const filterProfile = playsState.player ? profileForName(playsState.player) : null;
    const filters = [
      filterGame || playsState.bggId ? `<button type="button" class="active-facet-chip" data-plays-clear="game">${escapeHtml(filterGame?.title || plays.items[0]?.title || `BGG #${playsState.bggId}`)} <span aria-hidden="true">×</span></button>` : "",
      playsState.player ? `<button type="button" class="active-facet-chip" data-plays-clear="player">${escapeHtml(filterProfile?.name || playsState.player)} <span aria-hidden="true">×</span></button>` : "",
      filterProfile ? `<a class="play-inline-action" href="${playerHref(filterProfile)}" data-nav>Apri il profilo di ${escapeHtml(filterProfile.name)}</a>` : "",
    ].join("");
    document.querySelector("#playsFilters").innerHTML = filters;
    // I filtri restringono diario e statistiche; la vista Giochi elenca sempre tutti i giochi giocati.
    document.querySelector("#playsFilters").hidden = !filters || playsState.view === "games";
    document.querySelectorAll("[data-plays-clear]").forEach((button) => {
      button.addEventListener("click", () => {
        if (button.dataset.playsClear === "game") {
          playsState.bggId = null;
          history.replaceState({}, "", "/plays");
        } else {
          playsState.player = "";
        }
        void renderPlays();
      });
    });

    if (playsState.view === "games") {
      const statsById = new Map(summary.games_played.map((item) => [Number(item.bgg_id), item]));
      list.className = isNewUi() ? "nu-shelf plays-games" : "trophy-wall plays-games";
      list.innerHTML = (games.items || []).length
        ? games.items.map((game) => playedGameCard(game, statsById.get(Number(game.bgg_id)))).join("")
        : `<div class="empty trophy-empty"><strong>Nessun gioco giocato.</strong><span>Registra una partita o segna un gioco come giocato dalla sua scheda.</span></div>`;
      return;
    }
    if (playsState.view === "stats") {
      list.className = "play-stats plays-stats-view";
      await renderPlayStats(list, {player: playsState.player, onSaved: () => refreshPlaysPage()});
      return;
    }
    list.className = isNewUi() ? "nu-diary" : "plays-log";
    if (!plays.items.length) {
      list.innerHTML = `<div class="empty trophy-empty">
        <strong>${summary.plays ? "Nessuna partita corrisponde ai filtri." : "Nessuna partita registrata."}</strong>
        <span>${summary.plays ? "Cambia la ricerca o rimuovi i filtri." : "Con “Registra partita” tieni traccia di data, giocatori, scenario ed esito: i giocatori si ricopiano da soli nella partita successiva."}</span>
      </div>`;
      return;
    }
    renderPagedDiary(list, params, plays);
  } catch (error) {
    if (!list.isConnected || request !== playDiaryRequest) return;
    list.innerHTML = `<div class="empty">${escapeHtml(error.message)}</div>`;
  }
}

function classicPlaysMarkup(views) {
  return `
    <section class="page-header catalog-page-header plays-header">
      <div class="page-header-copy">
        <h1>Partite</h1>
        <p class="muted catalog-page-summary" id="playsSummary" aria-live="polite">Caricamento…</p>
      </div>
      <section class="catalog-stats" aria-label="Riepilogo partite">
        <div class="stat"><strong id="playsStatPlays">—</strong><span>Partite</span></div>
        <div class="stat"><strong id="playsStatHours">—</strong><span>Di gioco</span></div>
        <div class="stat"><strong id="playsStatGames">—</strong><span>Giochi giocati</span></div>
        <div class="stat"><strong id="playsStatCompleted">—</strong><span>Completati</span></div>
      </section>
      <button class="button button-primary plays-add" id="playsAdd" type="button">${icon("plus")}<span>Registra partita</span></button>
    </section>
    <section class="plays-people-panel" aria-label="Profili dei giocatori">
      <div id="playsPeople"></div>
    </section>

    <section class="catalog-workspace plays-workspace" aria-label="Partite">
      <section class="toolbar catalog-simple-search" aria-label="Filtra partite">
        <label class="field search-field">
          <input id="playsQuery" type="search" autocomplete="off" placeholder="Cerca gioco, giocatore, scenario, note…"
                 aria-label="Cerca nelle partite" value="${escapeHtml(playsState.q)}">
        </label>
        <label class="field plays-player-field">
          <select id="playsPlayer" aria-label="Giocatore"><option value="">Tutti i giocatori</option></select>
        </label>
        <div class="catalog-view-switch catalog-filter-view plays-view-switch" role="group" aria-label="Vista">
          ${views.map(([key, iconName, label]) => `<button class="view-switch-button ${playsState.view === key ? "is-active" : ""}" type="button" data-plays-view="${key}"
                  aria-pressed="${playsState.view === key}" aria-label="${label}" title="${label}">${icon(iconName)}<span>${label}</span></button>`).join("")}
        </div>
      </section>
      <div class="plays-filters" id="playsFilters" hidden></div>
      <div class="plays-layout is-wide">
        <div class="plays-log" id="playsList">${skeletons()}</div>
      </div>
    </section>
  `;
}

function newPlaysMarkup(views) {
  return `
    <section class="nu-head">
      <h1>Partite</h1>
      <section class="nu-stats" aria-label="Riepilogo partite">
        <div class="stat"><strong id="playsStatPlays">—</strong><span>Partite</span></div>
        <div class="stat"><strong id="playsStatHours">—</strong><span>Di gioco</span></div>
        <div class="stat"><strong id="playsStatGames">—</strong><span>Giochi giocati</span></div>
        <div class="stat"><strong id="playsStatCompleted">—</strong><span>Completati</span></div>
      </section>
      <p class="nu-sr" id="playsSummary" aria-live="polite">Caricamento…</p>
    </section>
    <section class="nu-people" aria-label="Profili dei giocatori">
      <div id="playsPeople"></div>
      <button class="button button-primary" id="playsAdd" type="button">${icon("plus")}<span>Registra partita</span></button>
    </section>
    <section class="catalog-workspace nu-workspace" aria-label="Partite">
      <section class="nu-tools" aria-label="Filtra partite">
        <label class="nu-search">${icon("search")}<input id="playsQuery" type="search" autocomplete="off" placeholder="Cerca gioco, giocatore, scenario, note…"
               aria-label="Cerca nelle partite" value="${escapeHtml(playsState.q)}"></label>
        <select class="nu-select" id="playsPlayer" aria-label="Giocatore"><option value="">Tutti i giocatori</option></select>
        <div class="catalog-view-switch nu-switch nu-switch-labels" role="group" aria-label="Vista">
          ${views.map(([key, iconName, label]) => `<button class="view-switch-button ${playsState.view === key ? "is-active" : ""}" type="button" data-plays-view="${key}"
                  aria-pressed="${playsState.view === key}">${icon(iconName)}<span>${label}</span></button>`).join("")}
        </div>
      </section>
      <div class="plays-filters" id="playsFilters" hidden></div>
      <div class="plays-layout is-wide">
        <div class="nu-diary" id="playsList">${skeletons()}</div>
      </div>
    </section>
  `;
}

async function renderPlays() {
  if (/^\/completed\/?$/.test(window.location.pathname)) {
    history.replaceState({}, "", "/plays");
    playsState.view = "games";
  }
  const params = new URLSearchParams(window.location.search);
  playsState.bggId = Number(params.get("game")) || null;
  if (params.get("player")) playsState.player = params.get("player");
  document.title = "Partite · BoardGameCompanion";
  const views = [["log", "list", "Diario"], ["stats", "chart", "Statistiche"], ["games", "catalog", "Giochi"]];
  app.innerHTML = isNewUi() ? newPlaysMarkup(views) : classicPlaysMarkup(views);
  let searchTimer = null;
  const query = document.querySelector("#playsQuery");
  query.addEventListener("input", () => {
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => {
      playsState.q = query.value.trim();
      if (playsState.view !== "log") {
        playsState.view = "log";
        void renderPlays();
        return;
      }
      void refreshPlaysPage();
    }, 300);
  });
  document.querySelector("#playsPlayer").addEventListener("change", (event) => {
    playsState.player = event.target.value;
    if (playsState.view === "games") playsState.view = "log";
    void renderPlays();
  });
  document.querySelectorAll("[data-plays-view]").forEach((button) => {
    button.addEventListener("click", () => {
      playsState.view = button.dataset.playsView;
      void renderPlays();
    });
  });
  document.querySelector("#playsAdd").addEventListener("click", () => {
    const game = playsState.bggId ? {bggId: playsState.bggId} : {};
    void openPlayDialog({...game, onSaved: () => refreshPlaysPage()});
  });
  await refreshPlaysPage();
}

// ---------------------------------------------------------------------------
// Profilo di un giocatore fisso
// ---------------------------------------------------------------------------
async function renderPlayerProfile(playerId) {
  document.title = "Giocatore · BoardGameCompanion";
  app.innerHTML = `${detailBackLink("/plays", "Partite")}<div class="skeleton player-hero-skeleton"></div>`;
  let overview;
  try {
    [overview] = await Promise.all([api(`/api/players/${Number(playerId)}`), loadPlayerProfiles({force: true})]);
  } catch (error) {
    app.innerHTML = `${detailBackLink("/plays", "Partite")}<div class="empty">Profilo non disponibile: ${escapeHtml(error.message)}</div>`;
    return;
  }
  const profile = overview.profile;
  const totals = overview.totals;
  const rate = totals.decided ? Math.round((totals.wins / totals.decided) * 100) : null;
  const favorite = overview.games[0];
  const bestWin = [...overview.games].sort((a, b) => b.wins - a.wins || b.plays - a.plays)[0];
  const mate = overview.companions[0];
  const place = overview.locations[0];
  document.title = `${profile.name} · Partite · BoardGameCompanion`;
  app.innerHTML = `
    ${detailBackLink("/plays", "Partite")}
    <section class="player-hero" style="--player-color:${escapeHtml(profile.color)}">
      ${playerAvatar(profile, {className: "is-hero"})}
      <div class="player-hero-copy">
        <p class="eyebrow">Giocatore fisso</p>
        <h1>${escapeHtml(profile.name)}</h1>
        ${profile.description ? `<p class="player-description">${escapeHtml(profile.description)}</p>` : '<p class="player-description muted">Nessuna descrizione: aggiungila modificando il profilo.</p>'}
        <p class="player-meta">${overview.first_played_on
          ? `In ${formatNumber(totals.plays, 0)} partite dal ${escapeHtml(playDate(overview.first_played_on))} · ultima il ${escapeHtml(playDate(overview.last_played_on))}`
          : "Ancora nessuna partita registrata"}${place ? ` · gioca soprattutto a ${escapeHtml(place.name)}` : ""}${profile.aliases.length ? ` · nelle partite anche come ${escapeHtml(profile.aliases.join(", "))}` : ""}</p>
      </div>
      <div class="player-hero-actions">
        <button class="button button-ghost" type="button" id="playerEdit">${icon("pencil")}<span>Modifica</span></button>
        <button class="button button-primary" type="button" id="playerAddPlay">${icon("plus")}<span>Registra partita</span></button>
      </div>
    </section>
    <section class="player-facts" aria-label="In breve">
      <div class="play-kpi"><span>Partite</span><strong>${formatNumber(totals.plays, 0)}</strong><small class="play-kpi-delta">${formatNumber(totals.days, 0)} giornate di gioco</small></div>
      <div class="play-kpi"><span>Vittorie</span><strong>${formatNumber(totals.wins, 0)}</strong><small class="play-kpi-delta">${rate === null ? "nessun esito registrato" : `${rate}% delle partite con esito`}</small></div>
      <div class="play-kpi"><span>Tempo di gioco</span><strong>${escapeHtml(playHours(totals.minutes))}</strong><small class="play-kpi-delta">${formatNumber(totals.games, 0)} giochi diversi</small></div>
      ${favorite ? `<a class="play-kpi is-link" href="/games/${Number(favorite.bgg_id)}" data-nav><span>Gioco più giocato</span><strong>${escapeHtml(favorite.title)}</strong><small class="play-kpi-delta">${formatNumber(favorite.plays, 0)} partite</small></a>` : ""}
      ${bestWin?.wins ? `<a class="play-kpi is-link" href="/games/${Number(bestWin.bgg_id)}" data-nav><span>Vince di più a</span><strong>${escapeHtml(bestWin.title)}</strong><small class="play-kpi-delta">${formatNumber(bestWin.wins, 0)} su ${formatNumber(bestWin.plays, 0)}</small></a>` : ""}
      ${mate ? `<div class="play-kpi"><span>Gioca spesso con</span><strong>${escapeHtml(mate.name)}</strong><small class="play-kpi-delta">${formatNumber(mate.plays, 0)} partite insieme</small></div>` : ""}
    </section>
    <section class="play-stats player-stats" id="playerStats" aria-label="Statistiche di ${escapeHtml(profile.name)}"></section>
  `;
  const reload = () => renderPlayerProfile(playerId);
  document.querySelector("#playerEdit").addEventListener("click", () => void openPlayerDialog({profile, onSaved: (saved) => {
    if (saved) return reload();
    history.pushState({}, "", "/plays");
    return route();
  }}));
  document.querySelector("#playerAddPlay").addEventListener("click", () => void openPlayDialog({players: [{name: profile.name}], onSaved: reload}));
  await renderPlayStats(document.querySelector("#playerStats"), {playerId, onSaved: reload});
}

// ---------------------------------------------------------------------------
// Dialog del profilo: nome, altri nomi usati nelle partite, descrizione, colore e foto.
// ---------------------------------------------------------------------------
const PLAYER_COLORS = ["#3987e5", "#d95926", "#199e70", "#c98500", "#d55181", "#008300", "#9085e9", "#e66767"];
let playerDialog = null;
let playerDialogContext = null;

function resizePlayerPhoto(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      const side = Math.min(image.naturalWidth, image.naturalHeight);
      if (!side) { reject(new Error("Immagine non leggibile.")); return; }
      const size = Math.min(384, side);
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const context = canvas.getContext("2d");
      context.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, 0, 0, size, size);
      resolve(canvas.toDataURL("image/jpeg", 0.86));
    };
    image.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Formato immagine non supportato.")); };
    image.src = url;
  });
}

function renderPlayerDialogPhoto() {
  const context = playerDialogContext;
  const preview = playerDialog.querySelector("#playerPhotoPreview");
  const name = playerDialog.querySelector("#playerName").value.trim() || "?";
  const color = playerDialog.querySelector("input[name=playerColor]:checked")?.value || PLAYER_COLORS[0];
  preview.style.setProperty("--player-color", color);
  if (context.photoData) preview.innerHTML = `<img src="${context.photoData}" alt="">`;
  else if (context.profile?.has_photo && !context.removePhoto) preview.innerHTML = `<img src="${playerPhotoSrc(context.profile)}" alt="">`;
  else preview.textContent = initials(name).slice(0, 2);
  playerDialog.querySelector("#playerPhotoRemove").hidden = !(context.photoData || (context.profile?.has_photo && !context.removePhoto));
}

function playerAliasesValue() {
  return playerDialog.querySelector("#playerAliases").value.split(",").map((item) => item.trim()).filter(Boolean);
}

function renderPlayerAliasSuggestions() {
  const root = playerDialog.querySelector("#playerAliasSuggestions");
  const used = new Set([playerDialog.querySelector("#playerName").value, ...playerAliasesValue()].map(playerNameKey));
  const names = (playerDialogContext.guestNames || []).filter((name) => !used.has(playerNameKey(name)));
  root.hidden = !names.length;
  root.innerHTML = names.length ? `<span>Nomi già usati nelle partite:</span>${names.slice(0, 12).map((name) =>
    `<button type="button" class="play-inline-chip" data-alias="${escapeHtml(name)}">${icon("plus")}${escapeHtml(name)}</button>`).join("")}` : "";
  root.querySelectorAll("[data-alias]").forEach((button) => button.addEventListener("click", () => {
    const nameInput = playerDialog.querySelector("#playerName");
    if (!nameInput.value.trim()) nameInput.value = button.dataset.alias;
    else playerDialog.querySelector("#playerAliases").value = [...playerAliasesValue(), button.dataset.alias].join(", ");
    renderPlayerAliasSuggestions();
    renderPlayerDialogPhoto();
  }));
}

function ensurePlayerDialog() {
  if (playerDialog) return playerDialog;
  playerDialog = document.createElement("dialog");
  playerDialog.className = "dialog player-dialog";
  playerDialog.setAttribute("aria-labelledby", "playerDialogTitle");
  playerDialog.innerHTML = `
    <form id="playerForm" novalidate>
      <div class="dialog-head">
        <div><p class="eyebrow">Giocatori fissi</p><h2 id="playerDialogTitle">Nuovo giocatore</h2></div>
        <button class="icon-button" id="closePlayerDialog" type="button" aria-label="Chiudi">×</button>
      </div>
      <div class="player-form">
        <div class="player-photo-field">
          <span class="player-avatar is-hero" id="playerPhotoPreview" aria-hidden="true"></span>
          <div class="player-photo-actions">
            <label class="button button-ghost player-photo-pick">${icon("camera")}<span>Scegli foto</span>
              <input id="playerPhoto" type="file" accept="image/*" class="visually-hidden-input">
            </label>
            <button class="play-inline-action" id="playerPhotoRemove" type="button" hidden>Rimuovi foto</button>
          </div>
        </div>
        <label class="settings-field"><span>Nome</span>
          <input id="playerName" type="text" maxlength="60" autocomplete="off" required placeholder="es. Raffaella">
        </label>
        <label class="settings-field"><span>Altri nomi usati nelle partite</span>
          <input id="playerAliases" type="text" maxlength="400" autocomplete="off" placeholder="es. Raffi, Raffa (separati da virgola)">
          <small class="muted">Le partite già registrate con questi nomi vengono attribuite al profilo, senza modificarle.</small>
        </label>
        <div class="player-alias-suggestions" id="playerAliasSuggestions" hidden></div>
        <label class="settings-field"><span>Descrizione</span>
          <textarea id="playerDescription" rows="3" maxlength="1000" placeholder="Giochi preferiti, stile di gioco, curiosità…"></textarea>
        </label>
        <fieldset class="player-colors"><legend>Colore</legend>
          ${PLAYER_COLORS.map((color, index) => `<label class="player-color" style="--player-color:${color}">
            <input type="radio" name="playerColor" value="${color}" aria-label="Colore ${index + 1}"><span></span></label>`).join("")}
        </fieldset>
      </div>
      <div class="dialog-actions">
        <button class="button button-ghost play-delete" type="button" id="deletePlayer" hidden>Elimina profilo</button>
        <button class="button button-ghost" type="button" id="cancelPlayerDialog">Annulla</button>
        <button class="button button-primary" type="submit" id="savePlayer">Salva</button>
      </div>
    </form>`;
  document.body.append(playerDialog);
  const close = () => playerDialog.close();
  playerDialog.querySelector("#closePlayerDialog").addEventListener("click", close);
  playerDialog.querySelector("#cancelPlayerDialog").addEventListener("click", close);
  playerDialog.querySelector("#playerName").addEventListener("input", () => { renderPlayerDialogPhoto(); renderPlayerAliasSuggestions(); });
  playerDialog.querySelector("#playerAliases").addEventListener("input", renderPlayerAliasSuggestions);
  playerDialog.querySelectorAll("input[name=playerColor]").forEach((input) => input.addEventListener("change", renderPlayerDialogPhoto));
  playerDialog.querySelector("#playerPhoto").addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      playerDialogContext.photoData = await resizePlayerPhoto(file);
      playerDialogContext.removePhoto = false;
      renderPlayerDialogPhoto();
    } catch (error) {
      showToast(error.message, true);
    }
    event.target.value = "";
  });
  playerDialog.querySelector("#playerPhotoRemove").addEventListener("click", () => {
    playerDialogContext.photoData = null;
    playerDialogContext.removePhoto = true;
    renderPlayerDialogPhoto();
  });
  playerDialog.querySelector("#playerForm").addEventListener("submit", (event) => {
    event.preventDefault();
    void savePlayerProfile();
  });
  playerDialog.querySelector("#deletePlayer").addEventListener("click", () => void deletePlayerProfile());
  return playerDialog;
}

async function openPlayerDialog({profile = null, name = "", onSaved = null} = {}) {
  ensurePlayerDialog();
  playerDialogContext = {profile, onSaved, photoData: null, removePhoto: false, guestNames: []};
  const form = playerDialog.querySelector("#playerForm");
  form.reset();
  playerDialog.querySelector("#playerDialogTitle").textContent = profile ? `Modifica ${profile.name}` : "Nuovo giocatore";
  playerDialog.querySelector("#deletePlayer").hidden = !profile;
  playerDialog.querySelector("#playerName").value = profile?.name || name;
  playerDialog.querySelector("#playerAliases").value = (profile?.aliases || []).join(", ");
  playerDialog.querySelector("#playerDescription").value = profile?.description || "";
  const used = new Set(playerProfiles.map((item) => item.color));
  const color = profile?.color || PLAYER_COLORS.find((item) => !used.has(item)) || PLAYER_COLORS[playerProfiles.length % PLAYER_COLORS.length];
  playerDialog.querySelector(`input[name=playerColor][value="${color}"]`).checked = true;
  renderPlayerDialogPhoto();
  renderPlayerAliasSuggestions();
  openDialog(playerDialog, {focus: playerDialog.querySelector("#playerName")});
  try {
    const defaults = await api("/api/plays/defaults");
    if (!playerDialog.open) return;
    playerDialogContext.guestNames = defaults.guest_names || [];
    renderPlayerAliasSuggestions();
  } catch (_) {
    // I suggerimenti sono una comodità: il profilo si salva anche senza.
  }
}

async function savePlayerProfile() {
  const context = playerDialogContext;
  const nameInput = playerDialog.querySelector("#playerName");
  nameInput.setCustomValidity(nameInput.value.trim() ? "" : "Scrivi il nome del giocatore");
  if (!playerDialog.querySelector("#playerForm").reportValidity()) return;
  const payload = {
    name: nameInput.value.trim(),
    aliases: playerAliasesValue(),
    description: playerDialog.querySelector("#playerDescription").value.trim() || null,
    color: playerDialog.querySelector("input[name=playerColor]:checked")?.value || null,
  };
  const button = playerDialog.querySelector("#savePlayer");
  button.disabled = true;
  try {
    const json = {headers: {"Content-Type": "application/json"}};
    let saved = context.profile
      ? await api(`/api/players/${context.profile.id}`, {...json, method: "PATCH", body: JSON.stringify(payload)})
      : await api("/api/players", {...json, method: "POST", body: JSON.stringify(payload)});
    if (context.photoData) {
      saved = await api(`/api/players/${saved.id}/photo`, {...json, method: "PUT", body: JSON.stringify({data_url: context.photoData})});
    } else if (context.removePhoto && context.profile?.has_photo) {
      saved = await api(`/api/players/${saved.id}/photo`, {method: "DELETE"});
    }
    playerDialog.close();
    await loadPlayerProfiles({force: true});
    showToast(context.profile ? "Profilo aggiornato." : `Profilo di ${saved.name} creato.`);
    await context.onSaved?.(saved);
  } catch (error) {
    showToast(error.message, true);
  } finally {
    button.disabled = false;
  }
}

async function deletePlayerProfile() {
  const profile = playerDialogContext?.profile;
  if (!profile || !window.confirm(`Eliminare il profilo di ${profile.name}? Le partite restano registrate con i loro nomi.`)) return;
  try {
    await api(`/api/players/${profile.id}`, {method: "DELETE"});
    playerDialog.close();
    await loadPlayerProfiles({force: true});
    showToast("Profilo eliminato.");
    await playerDialogContext.onSaved?.(null);
  } catch (error) {
    showToast(error.message, true);
  }
}

const discoverySources = [
  ["library", "Ludoteca", "shelf", "Giochi base posseduti"],
  ["catalog", "Catalogo", "globe", "Catalogo BGG non posseduto"],
];

function sourceFlags(source) {
  return {library: source !== "catalog", catalog: source !== "library"};
}

// Ludoteca/Catalogo checkboxes shared by Esplora and Classifiche.
function sourceBoxes(scope, source) {
  const flags = sourceFlags(source);
  return discoverySources.map(([key, label, iconName, hint]) => `
    <button class="explore-source-box ${flags[key] ? "is-active" : ""}" type="button"
            role="checkbox" aria-checked="${flags[key]}" data-${scope}-source="${key}" title="${hint}">
      <span class="explore-source-icon" aria-hidden="true">${icon(iconName)}</span>
      <strong>${label}</strong>
      <span class="explore-source-check" aria-hidden="true">${icon("check")}</span>
    </button>
  `).join("");
}

function bindSourceBoxes(scope, target, storageKey, onChange) {
  const selector = `[data-${scope}-source]`;
  document.querySelectorAll(selector).forEach((button) => {
    button.addEventListener("click", () => {
      const flags = sourceFlags(target.source);
      const key = button.getAttribute(`data-${scope}-source`);
      flags[key] = !flags[key];
      // At least one box stays checked: unchecking the last one switches to the other.
      if (!flags.library && !flags.catalog) flags[key === "library" ? "catalog" : "library"] = true;
      target.source = flags.library && flags.catalog ? "both" : (flags.library ? "library" : "catalog");
      window.localStorage.setItem(storageKey, target.source);
      document.querySelectorAll(selector).forEach((item) => {
        const active = flags[item.getAttribute(`data-${scope}-source`)];
        item.classList.toggle("is-active", active);
        item.setAttribute("aria-checked", String(active));
      });
      onChange();
    });
  });
}

function exploreParams() {
  const params = new URLSearchParams({
    source: exploreState.source,
    limit: exploreState.expandedResults ? "250" : "12",
  });
  [...exploreState.categories].forEach((value) => params.append("category", value));
  [...exploreState.mechanics].forEach((value) => params.append("mechanic", value));
  [...exploreState.categoryGroups].forEach((value) => params.append("category_group", value));
  [...exploreState.mechanicGroups].forEach((value) => params.append("mechanic_group", value));
  for (const [key, value] of [
    ["supports_players", exploreState.supportsPlayers],
    ["ideal_players", exploreState.idealPlayers],
    ["player_age", exploreState.playerAge],
    ["weight", exploreState.weight],
    ["max_minutes", exploreState.maxMinutes],
    ["min_rating", exploreState.minRating],
    ["language", exploreState.language],
  ]) {
    if (String(value || "").trim()) params.set(key, String(value).trim());
  }
  return params;
}

function exploreGroupLabels(payload) {
  const labels = {};
  for (const group of [...(payload?.category_groups || []), ...(payload?.mechanic_groups || [])]) {
    labels[group.key] = group.label;
  }
  return labels;
}

function exploreSelectionChips(payload) {
  const labels = exploreGroupLabels(payload);
  const chips = [
    ...[...exploreState.categoryGroups].map((name) => ({kind: "category-group", name, label: labels[name] || name})),
    ...[...exploreState.categories].map((name) => ({kind: "category", name, label: bggTermLabel(name)})),
    ...[...exploreState.mechanicGroups].map((name) => ({kind: "mechanic-group", name, label: labels[name] || name})),
    ...[...exploreState.mechanics].map((name) => ({kind: "mechanic", name, label: bggTermLabel(name)})),
  ];
  return chips.map((item) => `
    <button class="explore-selection-chip ${item.kind.endsWith("group") ? "is-group" : ""}" type="button"
            data-explore-remove-kind="${item.kind}" data-explore-remove-name="${escapeHtml(item.name)}"
            aria-label="Rimuovi ${escapeHtml(item.label)}">
      ${item.kind.endsWith("group") ? exploreGroupArt(item.name) : ""}
      <strong>${escapeHtml(item.label)}</strong><span aria-hidden="true">×</span>
    </button>
  `).join("");
}

function exploreSelectionSets(kind) {
  return kind === "category"
    ? {items: exploreState.categories, groups: exploreState.categoryGroups}
    : {items: exploreState.mechanics, groups: exploreState.mechanicGroups};
}

function exploreGroupTile(group, kind, facets) {
  const {groups} = exploreSelectionSets(kind);
  const selected = groups.has(group.key);
  const open = exploreState.openGroup[kind] === group.key;
  const members = facets.filter((item) => item.group === group.key);
  const chosen = members.filter((item) => item.selected).length;
  const empty = !group.count && !selected && !chosen;
  return `
    <button class="explore-group-tile ${selected ? "is-selected" : ""} ${open ? "is-open" : ""} ${empty ? "is-empty" : ""}" type="button"
            data-explore-group="${group.key}" aria-expanded="${open}" ${empty ? "disabled" : ""}>
      ${exploreGroupArt(group.key)}
      <span class="explore-group-text">
        <strong>${escapeHtml(group.label)}</strong>
        <small>${formatNumber(group.count, 0)} giochi · ${formatNumber(members.length, 0)} voci${chosen ? ` · ${chosen} scelte` : ""}</small>
      </span>
      <span class="explore-group-caret" aria-hidden="true">${icon(open ? "caret-up" : "caret-down")}</span>
    </button>
  `;
}

function exploreFacetChip(item, kind) {
  return `
    <button class="explore-facet-chip ${item.selected ? "is-selected" : ""}" type="button"
            data-explore-kind="${kind}" data-explore-name="${escapeHtml(item.name)}"
            aria-pressed="${item.selected ? "true" : "false"}" title="${escapeHtml(item.name)}">
      <span>${escapeHtml(bggTermLabel(item.name))}</span><small>${formatNumber(item.count, 0)}</small>
    </button>
  `;
}

const EXPLORE_MEMBER_PREVIEW = 12;

function exploreGroupDrawer(group, kind, facets) {
  const {groups} = exploreSelectionSets(kind);
  const members = facets.filter((item) => item.group === group.key);
  const visible = exploreState.showAllMembers ? members : members.slice(0, EXPLORE_MEMBER_PREVIEW);
  const hidden = members.length - visible.length;
  const selected = groups.has(group.key);
  return `
    <div class="explore-group-drawer" id="exploreGroupDrawer">
      <div class="explore-group-drawer-head">
        <strong>${escapeHtml(group.label)}</strong>
        <button class="explore-group-select ${selected ? "is-selected" : ""}" type="button"
                data-explore-group-select="${group.key}" aria-pressed="${selected}">
          ${icon(selected ? "check" : "plus")}<span>${selected ? "Gruppo selezionato" : "Qualsiasi voce del gruppo"}</span>
        </button>
      </div>
      <div class="explore-facet-chips">
        ${visible.map((item) => exploreFacetChip(item, kind)).join("") || '<span class="muted">Nessuna voce compatibile con la selezione.</span>'}
        ${hidden > 0 ? `<button class="explore-more-chip" type="button" data-explore-show-all>+ altre ${formatNumber(hidden, 0)}</button>` : ""}
        ${exploreState.showAllMembers && members.length > EXPLORE_MEMBER_PREVIEW ? '<button class="explore-more-chip" type="button" data-explore-show-all>Mostra meno</button>' : ""}
      </div>
    </div>
  `;
}

function renderExploreFacets(payload) {
  const container = document.querySelector("#exploreGroups");
  if (!container) return;
  const kind = exploreState.activeTab;
  const facets = (kind === "category" ? payload.categories : payload.mechanics) || [];
  const groups = (kind === "category" ? payload.category_groups : payload.mechanic_groups) || [];
  const query = exploreState.facetQuery.trim().toLocaleLowerCase("it");

  if (query) {
    const matches = facets.filter((item) => `${item.name} ${bggTermLabel(item.name)}`.toLocaleLowerCase("it").includes(query));
    container.innerHTML = `
      <div class="explore-group-drawer is-search">
        <div class="explore-facet-chips">
          ${matches.map((item) => exploreFacetChip(item, kind)).join("") || '<span class="muted">Nessuna voce trovata.</span>'}
        </div>
      </div>
    `;
  } else {
    const visibleGroups = groups.filter((group) =>
      group.key !== "other" || facets.some((item) => item.group === "other"))
      .sort((a, b) => Number(b.count > 0) - Number(a.count > 0));
    const openKey = exploreState.openGroup[kind];
    const openGroup = visibleGroups.find((group) => group.key === openKey);
    container.innerHTML = `
      <div class="explore-group-grid">
        ${visibleGroups.map((group) => exploreGroupTile(group, kind, facets)).join("")}
      </div>
      ${openGroup ? exploreGroupDrawer(openGroup, kind, facets) : ""}
    `;
  }

  container.querySelectorAll("[data-explore-group]").forEach((button) => {
    button.addEventListener("click", () => {
      const key = button.dataset.exploreGroup;
      exploreState.openGroup[kind] = exploreState.openGroup[kind] === key ? "" : key;
      exploreState.showAllMembers = false;
      renderExploreFacets(payload);
    });
  });
  container.querySelector("[data-explore-group-select]")?.addEventListener("click", (event) => {
    const {groups: selected} = exploreSelectionSets(kind);
    const key = event.currentTarget.dataset.exploreGroupSelect;
    if (selected.has(key)) selected.delete(key);
    else selected.add(key);
    exploreState.expandedResults = false;
    refreshExplore();
  });
  container.querySelectorAll("[data-explore-show-all]").forEach((button) => {
    button.addEventListener("click", () => {
      exploreState.showAllMembers = !exploreState.showAllMembers;
      renderExploreFacets(payload);
    });
  });
  container.querySelectorAll("[data-explore-kind]").forEach((button) => {
    button.addEventListener("click", () => {
      const {items} = exploreSelectionSets(button.dataset.exploreKind);
      const name = button.dataset.exploreName;
      if (items.has(name)) items.delete(name);
      else items.add(name);
      exploreState.expandedResults = false;
      refreshExplore();
    });
  });
}

const exploreOptionalGroups = [
  {apiKey: "supports_players", stateKey: "supportsPlayers", title: "Giocatori"},
  {apiKey: "ideal_players", stateKey: "idealPlayers", title: "Ideale in"},
  {apiKey: "player_age", stateKey: "playerAge", title: "Età minima"},
  {apiKey: "max_minutes", stateKey: "maxMinutes", title: "Durata (min)"},
  {apiKey: "weight", stateKey: "weight", title: "Complessità"},
  {apiKey: "min_rating", stateKey: "minRating", title: "Voto BGG"},
  {apiKey: "language", stateKey: "language", title: "Dipendenza dalla lingua"},
];

function exploreOptionalGroup(group, options) {
  const current = String(exploreState[group.stateKey] || "");
  const buttons = Array.isArray(options) ? options : [];
  return `
    <section class="explore-option-group ${buttons.length ? "" : "is-empty"}">
      <h3>${escapeHtml(group.title)}</h3>
      <div class="explore-option-buttons">
        ${buttons.map((option) => {
          const selected = Boolean(option.selected) || current === String(option.value);
          return `
            <button class="explore-option-button ${selected ? "is-selected" : ""}"
                    type="button"
                    data-explore-option-key="${group.apiKey}"
                    data-explore-option-state="${group.stateKey}"
                    data-explore-option-value="${escapeHtml(String(option.value))}"
                    aria-pressed="${selected ? "true" : "false"}"
                    title="${formatNumber(option.count, 0)} giochi compatibili">
              <span>${escapeHtml(String(option.label))}</span>
              <small>${formatNumber(option.count, 0)}</small>
            </button>
          `;
        }).join("") || '<span class="explore-option-none">Nessun dato compatibile</span>'}
      </div>
    </section>
  `;
}

function exploreActiveOptionalCount() {
  return exploreOptionalGroups.filter((group) => String(exploreState[group.stateKey] || "")).length;
}

function renderExploreOptionalFilters(payload) {
  const container = document.querySelector("#exploreFilterOptions");
  if (!container) return;
  const options = payload.options || {};
  container.innerHTML = exploreOptionalGroups
    .map((group) => exploreOptionalGroup(group, options[group.apiKey] || []))
    .join("");
  const active = exploreActiveOptionalCount();
  const toggleCount = document.querySelector("#exploreFilterToggleCount");
  if (toggleCount) toggleCount.textContent = active ? String(active) : "";
  const reset = document.querySelector("#exploreResetOptional");
  if (reset) reset.disabled = !active;

  container.querySelectorAll("[data-explore-option-key]").forEach((button) => {
    button.addEventListener("click", () => {
      const stateKey = button.dataset.exploreOptionState;
      const value = String(button.dataset.exploreOptionValue || "");
      exploreState[stateKey] = String(exploreState[stateKey] || "") === value ? "" : value;
      exploreState.expandedResults = false;
      refreshExplore();
    });
  });
}

function exploreResultCard(game) {
  if (game.source === "catalog") {
    return gameTile(referenceAsGame(game), {reference: game});
  }
  return gameTile(game);
}

function renderExplorePayload(payload) {
  currentExplorePayload = payload;
  const visibleGames = exploreState.expandedResults
    ? (payload.games || [])
    : (payload.games || []).slice(0, 12);

  const selections = document.querySelector("#exploreSelections");
  const resultCount = document.querySelector("#exploreResultCount");
  const resultGrid = document.querySelector("#exploreResultGrid");
  const resultMore = document.querySelector("#exploreResultMore");
  if (!selections || !resultCount || !resultGrid || !resultMore) return;

  const chips = exploreSelectionChips(payload);
  selections.hidden = !chips;
  selections.innerHTML = chips
    ? `
      <div class="explore-selection-chips">${chips}</div>
      <button class="button button-ghost explore-clear-selections" id="exploreClearSelections" type="button">Azzera</button>
    `
    : "";

  for (const [kind, groups] of [["category", payload.category_groups], ["mechanic", payload.mechanic_groups]]) {
    const counter = document.querySelector(`[data-explore-tab="${kind}"] small`);
    if (counter) {
      const count = (groups || []).filter((group) => group.count > 0).length;
      counter.textContent = formatNumber(count, 0);
    }
  }
  renderExploreFacets(payload);

  resultCount.textContent = Number(payload.total) === 1
    ? "1 gioco corrispondente"
    : `${formatNumber(payload.total, 0)} giochi corrispondenti`;
  resultGrid.innerHTML = visibleGames.length
    ? visibleGames.map(exploreResultCard).join("")
    : '<div class="empty catalog-empty">Nessun gioco soddisfa contemporaneamente tutti i criteri.</div>';
  bindBggCatalogCards(resultGrid);
  bindQuickPlay(resultGrid, () => refreshExplore());

  const hiddenCount = Math.max(0, Number(payload.total || 0) - visibleGames.length);
  resultMore.hidden = hiddenCount === 0 && !exploreState.expandedResults;
  resultMore.textContent = exploreState.expandedResults
    ? "Mostra meno"
    : `Mostra altri ${formatNumber(Math.min(hiddenCount, 238), 0)}`;

  renderExploreOptionalFilters(payload);

  selections.querySelectorAll("[data-explore-remove-kind]").forEach((button) => {
    button.addEventListener("click", () => {
      const [kind, isGroup] = button.dataset.exploreRemoveKind.split("-");
      const sets = exploreSelectionSets(kind);
      (isGroup ? sets.groups : sets.items).delete(button.dataset.exploreRemoveName);
      exploreState.expandedResults = false;
      refreshExplore();
    });
  });

  document.querySelector("#exploreClearSelections")?.addEventListener("click", () => {
    exploreState.categories.clear();
    exploreState.mechanics.clear();
    exploreState.categoryGroups.clear();
    exploreState.mechanicGroups.clear();
    exploreState.expandedResults = false;
    refreshExplore();
  });

  resultMore.onclick = () => {
    if (!exploreState.expandedResults) {
      exploreState.expandedResults = true;
      refreshExplore();
      return;
    }
    exploreState.expandedResults = false;
    renderExplorePayload(payload);
  };
}

async function refreshExplore() {
  const groups = document.querySelector("#exploreGroups");
  const resultGrid = document.querySelector("#exploreResultGrid");
  if (!groups || !resultGrid) return;

  exploreRequestController?.abort();
  const controller = new AbortController();
  exploreRequestController = controller;
  const layout = document.querySelector(".explore-layout");
  layout?.classList.add("is-refreshing");
  layout?.setAttribute("aria-busy", "true");
  if (!currentExplorePayload) {
    resultGrid.innerHTML = skeletons();
  }

  try {
    const [payload] = await Promise.all([
      api(`/api/catalog/explore?${exploreParams()}`, {signal: controller.signal}),
      exploreState.source === "library" ? null : refreshWishlistIndex().catch(() => null),
    ]);
    if (controller.signal.aborted || !document.querySelector("#exploreGroups")) return;
    renderExplorePayload(payload);
  } catch (error) {
    if (error.name === "AbortError") return;
    groups.innerHTML = `<div class="empty">${escapeHtml(error.message)}</div>`;
    resultGrid.innerHTML = "";
    showToast(error.message, true);
  } finally {
    if (exploreRequestController === controller) {
      exploreRequestController = undefined;
      const liveLayout = document.querySelector(".explore-layout");
      liveLayout?.classList.remove("is-refreshing");
      liveLayout?.removeAttribute("aria-busy");
    }
  }
}

function bindExploreControls() {
  bindSourceBoxes("explore", exploreState, "bgc.exploreSource", () => {
    exploreState.expandedResults = false;
    refreshExplore();
  });

  document.querySelectorAll("[data-explore-tab]").forEach((button) => {
    button.addEventListener("click", () => {
      exploreState.activeTab = button.dataset.exploreTab;
      exploreState.showAllMembers = false;
      document.querySelectorAll("[data-explore-tab]").forEach((item) => {
        const active = item.dataset.exploreTab === exploreState.activeTab;
        item.classList.toggle("is-active", active);
        item.setAttribute("aria-selected", active ? "true" : "false");
      });
      const input = document.querySelector("#exploreFacetQuery");
      if (input) input.placeholder = exploreState.activeTab === "category" ? "Cerca un genere…" : "Cerca una meccanica…";
      if (currentExplorePayload) renderExploreFacets(currentExplorePayload);
    });
  });

  const input = document.querySelector("#exploreFacetQuery");
  input?.addEventListener("input", () => {
    exploreState.facetQuery = String(input.value || "");
    if (currentExplorePayload) renderExploreFacets(currentExplorePayload);
  });

  document.querySelector("#exploreFilterToggle")?.addEventListener("click", (event) => {
    const panel = document.querySelector(".explore-filter-panel");
    const open = !panel?.classList.contains("is-open");
    panel?.classList.toggle("is-open", open);
    event.currentTarget.setAttribute("aria-expanded", String(open));
  });

  document.querySelector("#exploreResetOptional")?.addEventListener("click", () => {
    for (const group of exploreOptionalGroups) exploreState[group.stateKey] = "";
    exploreState.expandedResults = false;
    refreshExplore();
  });
}

async function renderExplore(initialTab = null) {
  currentExplorePayload = null;
  if (initialTab === "category" || initialTab === "mechanic") {
    exploreState.activeTab = initialTab;
  }
  // Deep link from a genre/mechanic chip: /explore?mechanic=Dice+Rolling
  const linkParams = new URLSearchParams(window.location.search);
  for (const kind of ["category", "mechanic"]) {
    const name = (linkParams.get(kind) || "").trim();
    if (!name) continue;
    exploreState.categories.clear();
    exploreState.mechanics.clear();
    exploreState.categoryGroups.clear();
    exploreState.mechanicGroups.clear();
    (kind === "category" ? exploreState.categories : exploreState.mechanics).add(name);
    exploreState.activeTab = kind;
    exploreState.expandedResults = false;
    exploreState.facetQuery = "";
    break;
  }
  const tab = exploreState.activeTab;
  app.innerHTML = `
    <section class="page-header catalog-page-header explore-page-header">
      <div class="page-header-copy">
        <h1>Esplora</h1>
        <p class="muted catalog-page-summary rankings-page-summary">
          <span>Trova giochi per genere, meccaniche e caratteristiche che ti interessano</span>
          <span aria-hidden="true">·</span>
          <span id="exploreResultCount" aria-live="polite">Caricamento…</span>
        </p>
      </div>
      <div class="explore-sources" role="group" aria-label="Dove cercare">${sourceBoxes("explore", exploreState.source)}</div>
    </section>

    <section class="explore-layout">
      <div class="explore-main">
        <section class="explore-selection-bar" id="exploreSelections" aria-label="Criteri selezionati" hidden></section>

        <section class="toolbar explore-facet-toolbar" aria-label="Generi e meccaniche">
          <div class="catalog-stats catalog-sort-pills explore-tabs" role="tablist" aria-label="Tipo di criterio">
            ${[["category", "Generi"], ["mechanic", "Meccaniche"]].map(([value, label]) => `
              <button class="stat ${tab === value ? "is-active" : ""}" type="button" role="tab"
                      data-explore-tab="${value}" aria-selected="${tab === value}">
                <span>${label}</span><small></small>
              </button>
            `).join("")}
          </div>
          <label class="field search-field explore-facet-search">
            <input id="exploreFacetQuery" type="search" autocomplete="off" maxlength="80"
                   placeholder="${tab === "category" ? "Cerca un genere…" : "Cerca una meccanica…"}"
                   aria-label="Cerca tra generi e meccaniche" value="${escapeHtml(exploreState.facetQuery)}">
          </label>
          <button class="button button-ghost explore-filter-toggle" id="exploreFilterToggle" type="button"
                  aria-expanded="false" aria-controls="exploreFilterPanel">
            Parametri <span class="explore-filter-toggle-count" id="exploreFilterToggleCount"></span>
          </button>
        </section>

        <section class="explore-groups" id="exploreGroups" aria-live="polite"></section>

        <section class="explore-results-section" aria-labelledby="exploreGamesTitle">
          <div class="explore-results-head">
            <h2 id="exploreGamesTitle">Giochi corrispondenti</h2>
            <button class="button button-ghost" id="exploreResultMore" type="button" hidden>Mostra altri</button>
          </div>
          <div class="${tileGridClass("catalog-columns-4")} explore-result-grid" id="exploreResultGrid">${skeletons()}</div>
        </section>
      </div>

      <aside class="explore-filter-panel" id="exploreFilterPanel" aria-label="Parametri">
        <div class="explore-filter-options" id="exploreFilterOptions"></div>
        <button class="button button-ghost explore-reset-optional" id="exploreResetOptional" type="button" disabled>Azzera parametri</button>
      </aside>
    </section>
  `;

  bindExploreControls();
  document.title = "Esplora · BoardGameCompanion";
  await refreshExplore();
}

const suggestionsState = {
  sort: "for_you",
  view: "new",
  count: ["5", "10", "20", "50"].includes(window.localStorage.getItem("bgc.suggestionsCount"))
    ? window.localStorage.getItem("bgc.suggestionsCount")
    : "10",
};

const crowdfundingState = {
  sort: "top",
  platform: "all",
};

function crowdfundingTimeLabel(seconds) {
  const value = Number(seconds);
  if (!Number.isFinite(value) || value < 0) return "";
  if (value < 3600) return `${Math.max(1, Math.ceil(value / 60))} min`;
  if (value < 86400) return `${Math.ceil(value / 3600)} h`;
  return `${Math.ceil(value / 86400)} giorni`;
}

function crowdfundingStatusLabel(item) {
  if (item.status === "ending_soon") return "In scadenza";
  if (item.status === "upcoming") return "Upcoming";
  if (item.status === "ended") return "Terminata";
  return "Attiva";
}

function crowdfundingDaysLabel(seconds) {
  const value = Number(seconds);
  if (!Number.isFinite(value) || value < 0) return "";
  if (value < 86400) return `${crowdfundingTimeLabel(value)} rimaste`;
  const days = Math.ceil(value / 86400);
  return `${days} ${days === 1 ? "giorno" : "giorni"}`;
}

function crowdfundingCard(item) {
  const funds = formatCampaignMoney(item.funds, item.currency, {compact: true});
  const platform = String(item.platform || "gamefound").toLowerCase();
  const platformLabel = platform === "kickstarter" ? "Kickstarter" : "Gamefound";
  const sourceKey = String(item.project_url || item.id || item.title || "");
  const wishlist = wishlistEntry("crowdfunding", sourceKey);
  const percentValue = Number(item.funding_percent);
  const hasPercent = item.funding_percent !== null && item.funding_percent !== undefined && Number.isFinite(percentValue);
  const remaining = crowdfundingDaysLabel(item.remaining_seconds);
  const status = crowdfundingStatusLabel(item);
  const href = escapeHtml(safeExternalHref(item.project_url, "#"));
  const italian = String(item.description_it || "").trim();
  const original = String(item.description || "").trim();
  return `
    <article class="crowdfunding-card" data-crowdfunding-id="${escapeHtml(item.id || "")}">
      <div class="crowdfunding-cover">
        <a class="crowdfunding-cover-link" href="${href}" target="_blank" rel="noopener noreferrer"
           aria-label="Apri la campagna di ${escapeHtml(item.title)} su ${platformLabel}">
          ${item.image_url
            ? `<img src="${escapeHtml(item.image_url)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
            : `<span class="cover-initials">${escapeHtml(initials(item.title))}</span>`}
        </a>
        <span class="crowdfunding-status ${item.status === "ending_soon" ? "is-ending" : item.status === "upcoming" ? "is-upcoming" : ""}">${escapeHtml(status)}</span>
        <button class="wishlist-heart crowdfunding-wishlist ${wishlist ? "is-active" : ""}" type="button"
                aria-label="${wishlist ? "Rimuovi dalla wishlist" : "Aggiungi alla wishlist"}"
                title="${wishlist ? "Rimuovi dalla wishlist" : "Aggiungi alla wishlist"}"
                data-wishlist-source-kind="crowdfunding"
                data-wishlist-source-key="${escapeHtml(sourceKey)}"
                data-wishlist-item-id="${escapeHtml(wishlist?.id || "")}"
                data-wishlist-title="${escapeHtml(item.title || "")}"
                data-wishlist-cover="${escapeHtml(item.image_url || "")}"
                data-wishlist-target="${escapeHtml(item.project_url || "")}"
                ${item.bgg_id ? `data-wishlist-bgg-id="${Number(item.bgg_id)}"` : ""}
                data-wishlist-platform="${escapeHtml(platform)}"
                data-wishlist-meta="${escapeHtml(JSON.stringify({campaign_end: item.campaign_end, status: item.status}))}">
          <span aria-hidden="true">${icon(wishlist ? "heart-fill" : "heart")}</span>
        </button>
      </div>
      <div class="crowdfunding-card-body">
        <div class="crowdfunding-heading">
          <p class="crowdfunding-creator">${escapeHtml(item.creator || "Autore non indicato")} · ${platformLabel}</p>
          ${remaining ? `<span class="crowdfunding-days ${item.status === "ending_soon" ? "is-ending" : ""}" title="Tempo rimasto">${icon("hourglass")}${escapeHtml(remaining)}</span>` : ""}
        </div>
        <h3><a href="${href}" target="_blank" rel="noopener noreferrer">${escapeHtml(item.title)}</a></h3>
        <div class="crowdfunding-description-block">
          <p class="crowdfunding-description ${italian ? "is-italian" : ""}" data-crowdfunding-description>${escapeHtml(italian || original || "Nessuna descrizione disponibile.")}</p>
          ${italian ? "" : `<button class="crowdfunding-ai-description" type="button" data-crowdfunding-describe="${escapeHtml(item.id || "")}"
                  title="L'AI legge la pagina della campagna e scrive una presentazione in italiano">${icon("sparkle")}<span>Descrizione in italiano</span></button>`}
        </div>
        <dl class="crowdfunding-stats">
          <div><dt>Raccolto</dt><dd>${escapeHtml(funds)}</dd></div>
          <div><dt>Finanziato</dt><dd class="${percentValue >= 100 ? "is-funded" : ""}">${hasPercent ? `${formatNumber(percentValue, 0)}%` : "—"}</dd></div>
          <div><dt>Backer</dt><dd>${formatNumber(item.backer_count, 0)}</dd></div>
        </dl>
        ${item.bgg_id ? `<a class="crowdfunding-bgg-link" href="/bgg/${Number(item.bgg_id)}" data-nav>${icon("globe")}<span>Nel catalogo BGG</span></a>` : ""}
      </div>
    </article>
  `;
}

let crowdfundingAutoRun = 0;

async function autoGenerateCrowdfundingDescriptions(root) {
  const run = ++crowdfundingAutoRun;
  for (const button of [...root.querySelectorAll("[data-crowdfunding-describe]")]) {
    // Stop if the grid was re-rendered or the user navigated away.
    if (run !== crowdfundingAutoRun || !button.isConnected) return;
    if (button.disabled) continue;
    if (!(await button.__describe())) return;
  }
}

function bindCrowdfundingDescriptions(root) {
  root.querySelectorAll("[data-crowdfunding-describe]").forEach((button) => {
    button.__describe = async () => {
      const card = button.closest(".crowdfunding-card");
      const target = card?.querySelector("[data-crowdfunding-description]");
      button.disabled = true;
      button.querySelector("span").textContent = "Analisi della pagina…";
      try {
        const payload = await api("/api/crowdfunding/description", {
          method: "POST",
          headers: {"Content-Type": "application/json"},
          body: JSON.stringify({id: button.dataset.crowdfundingDescribe}),
        });
        if (target) {
          target.textContent = payload.description_it;
          target.classList.add("is-italian");
          if (payload.sources?.length) target.title = `Scritta dall'AI da: ${payload.sources.join(", ")}`;
        }
        button.remove();
        return true;
      } catch (error) {
        showToast(error.message, true);
        button.disabled = false;
        button.querySelector("span").textContent = "Descrizione in italiano";
        return false;
      }
    };
    button.addEventListener("click", () => button.__describe());
  });
  void autoGenerateCrowdfundingDescriptions(root);
}

function crowdfundingProviderNotice(payload) {
  const gamefound = payload.providers?.gamefound || {};
  const kickstarter = payload.providers?.kickstarter || {};
  const notices = [];
  if (gamefound.status === "stale") {
    notices.push("Gamefound temporaneamente non aggiornabile: mostro gli ultimi dati disponibili.");
  } else if (gamefound.status === "error") {
    notices.push("Gamefound non è al momento disponibile.");
  }
  if (crowdfundingState.platform !== "gamefound") {
    if (kickstarter.status === "configuration_required") {
      notices.push(
        'Kickstarter non è configurato. <button class="button button-ghost" id="configureApifyFromCrowdfunding" type="button">Configura</button>'
      );
    } else if (kickstarter.status === "stale") {
      notices.push("Kickstarter temporaneamente non aggiornabile: mostro gli ultimi dati disponibili.");
    } else if (kickstarter.status === "error") {
      notices.push("Kickstarter non è al momento disponibile.");
    }
  }
  return notices.length
    ? `<div class="crowdfunding-source-note">${notices.map((text) => (
        text.includes('id="configureApifyFromCrowdfunding"')
          ? `<p>${text}</p>`
          : `<p>${escapeHtml(text)}</p>`
      )).join("")}</div>`
    : "";
}


const SUGGESTION_CATEGORIES = [
  ["for_you", "Per te", "I candidati più vicini ai gusti della tua ludoteca"],
  ["novelty", "Fuori dagli schemi", "Meccaniche che nella tua ludoteca mancano"],
  ["trending", "Di tendenza", "I titoli più seguiti in questo momento su BGG"],
  ["bgg", "I più amati", "Le valutazioni BGG più alte"],
  ["gems", "Gemme nascoste", "Votati molto bene, ma ancora poco conosciuti"],
  ["recent", "Novità", "Usciti negli ultimi anni"],
  ["light", "Partite veloci", "Leggeri e entro l'ora di gioco"],
  ["heavy", "Sfide impegnative", "Complessità BGG elevata"],
  ["duo", "In due", "Ideali in due giocatori"],
];
const SUGGESTION_COUNTS = ["5", "10", "20", "50"];
const SUGGESTION_PAGE = 10;

function suggestionSkeletons(count) {
  return Array.from({length: Math.max(1, Math.min(3, count))}, () => '<div class="skeleton suggestion-skeleton"></div>').join("");
}

// Player counts as in the game page: ideal, recommended and not recommended chips.
function suggestionPlayersMarkup(game, poll) {
  const rows = playerChartRows(game, poll);
  if (!rows.length || !rows.some((row) => row.verdict)) {
    return `<div><dt>Giocatori</dt><dd>${escapeHtml(playerText(game))}</dd></div>`;
  }
  return `
    <div class="suggestion-players">
      <dt>Giocatori</dt>
      <dd>
        <ol class="player-chart-counts">
          ${rows.map((row) => `
            <li class="player-chart-count is-${row.verdict || "unknown"}" title="${escapeHtml(`${row.label} giocatori: ${PLAYER_VERDICTS[row.verdict] || "nessun dato"}`)}">${escapeHtml(row.label)}</li>
          `).join("")}
        </ol>
      </dd>
    </div>
  `;
}

function suggestionCard(item, index, {proposedView = false} = {}) {
  const players = item.players || {};
  const playTime = item.play_time || {};
  const bgg = item.bgg || {};
  const overview = item.overview || {};
  const title = item.title || `BGG #${item.bgg_id}`;
  const game = {
    players: {min: players.min, max: players.max},
    play_time: {playing: playTime.playing, min: playTime.min, max: playTime.max},
  };
  const weight = Number(bgg.average_weight) > 0 ? formatNumber(bgg.average_weight, 2) : "—";
  const playerGame = {
    players: {min: players.min, max: players.max},
    bgg: {best_players: players.best, recommended_players: players.recommended},
  };
  const tags = [
    ...(Array.isArray(overview.setting) ? overview.setting : []).map((value) => ({value, kind: ""})),
    ...(Array.isArray(overview.mechanics) && overview.mechanics.length
      ? overview.mechanics
      : (Array.isArray(item.mechanics) ? item.mechanics.slice(0, 6) : [])).map((value) => ({value, kind: "mechanic"})),
  ];
  const overviewText = item.game_summary_it || overview.summary || "Descrizione non disponibile.";
  const whyText = item.why_it_fits || item.reason || "È un candidato verificato BGG non presente nella tua ludoteca.";
  const subtitle = [
    item.year_published || "",
    Number(bgg.rank) > 0 ? `#${formatNumber(bgg.rank, 0)} BGG` : "",
    item.hot_rank ? `Hotness BGG #${formatNumber(item.hot_rank, 0)}` : "",
  ].filter(Boolean).join(" · ");
  const actions = referenceActionButtons({
    bgg_id: item.bgg_id,
    name: title,
    year_published: item.year_published,
    image_url: item.cover_url || "",
    owned: false,
    in_catalog: false,
  });
  return `
    <article class="suggestion-card" data-suggestion-id="${Number(item.bgg_id)}">
      <div class="suggestion-side">
        <a class="suggestion-cover" href="/bgg/${Number(item.bgg_id)}" data-nav aria-label="Apri ${escapeHtml(title)}">
          <span class="card-corner"><span class="card-rank">#${index + 1}</span></span>
          ${item.cover_url
            ? `<img src="${escapeHtml(coverSrc(item.bgg_id, item.cover_url))}" alt="Cover di ${escapeHtml(title)}" loading="lazy" referrerpolicy="no-referrer">`
            : `<span class="cover-initials">${escapeHtml(initials(title))}</span>`}
          ${bggRatingBadge({average: Number(bgg.average) > 0 ? Number(bgg.average) : null, users_rated: bgg.users_rated})}
        </a>
        ${tags.length ? `<div class="suggestion-tags" aria-label="Generi e meccaniche">${tags.map(({value, kind}) => kind
          ? `<a href="${escapeHtml(bggTermHref(kind, value))}" data-nav>${escapeHtml(bggTermLabel(value))}</a>`
          : `<span>${escapeHtml(bggTermLabel(value))}</span>`).join("")}</div>` : ""}
      </div>
      <div class="suggestion-body">
        <header class="suggestion-heading">
          <div class="suggestion-title">
            <h2><a href="/bgg/${Number(item.bgg_id)}" data-nav>${escapeHtml(title)}</a></h2>
            ${subtitle ? `<span class="muted">${escapeHtml(subtitle)}</span>` : ""}
          </div>
          <div class="suggestion-heading-actions">
            ${proposedView ? `
              <button class="button button-ghost suggestion-restore" type="button" data-suggestion-restore="${Number(item.bgg_id)}">
                ${icon("refresh")}<span>Ripristina</span>
              </button>
            ` : ""}
            <a class="suggestion-bgg-link" href="https://boardgamegeek.com/boardgame/${Number(item.bgg_id)}"
               target="_blank" rel="noopener noreferrer" aria-label="Apri ${escapeHtml(title)} su BoardGameGeek" title="Apri su BoardGameGeek">
              <span class="suggestion-bgg-mark">BGG</span><span aria-hidden="true">${icon("external")}</span>
            </a>
            ${actions}
          </div>
        </header>
        <dl class="suggestion-facts-row">
          ${suggestionPlayersMarkup(playerGame, players.poll)}
          <div><dt>Età</dt><dd>${escapeHtml(ageText({bgg: {recommended_age: item.age}}))}</dd></div>
          <div><dt>Durata</dt><dd>${escapeHtml(timeText(game))}</dd></div>
          <div><dt>Complessità</dt><dd>${weight === "—" ? "—" : `${weight} / 5`}</dd></div>
          <div><dt>Lingua</dt><dd title="${escapeHtml(item.language_dependence || "")}">${escapeHtml(languageDependenceText(item.language_dependence))}</dd></div>
        </dl>
        <div class="suggestion-editorial">
          <section class="suggestion-copy-block">
            <h3>Il gioco</h3>
            <p>${escapeHtml(overviewText)}</p>
          </section>
          <section class="suggestion-copy-block suggestion-why">
            <h3>Potrebbe piacerti perché</h3>
            <p>${escapeHtml(whyText)}</p>
          </section>
        </div>
      </div>
    </article>
  `;
}

function suggestionsSummaryText(payload) {
  const parts = [];
  const candidates = Number(payload.candidate_count) || 0;
  if (candidates) parts.push(`${formatNumber(candidates, 0)} candidati non posseduti`);
  if (payload.generated_at) {
    const date = new Date(payload.generated_at);
    if (!Number.isNaN(date.getTime())) {
      parts.push(`analisi del ${date.toLocaleDateString("it-IT", {day: "numeric", month: "short"})}`);
    }
  }
  if (payload.cache_state === "stale") parts.push("BGG non raggiungibile: ultimi dati disponibili");
  return parts.join(" · ");
}

let suggestionsLoadToken = 0;

async function renderSuggestions({forceRefresh = false} = {}) {
  document.title = "Suggerimenti · BoardGameCompanion";
  const proposedView = suggestionsState.view === "proposed";
  const category = SUGGESTION_CATEGORIES.find(([key]) => key === suggestionsState.sort) || SUGGESTION_CATEGORIES[0];
  app.innerHTML = `
    <section class="page-header catalog-page-header suggestions-header">
      <div class="page-header-copy">
        <h1>Suggerimenti</h1>
        <p class="muted catalog-page-summary rankings-page-summary">
          <span>Scopri giochi in linea con i tuoi gusti e amplia la tua ludoteca</span>
          <span aria-hidden="true">·</span>
          <span id="suggestionsSummary" aria-live="polite">Analisi del profilo e dei candidati BGG…</span>
        </p>
      </div>
      <div class="catalog-stats catalog-sort-pills" role="group" aria-label="Suggerimenti da mostrare">
        <button type="button" class="stat ${proposedView ? "" : "is-active"}" data-suggestions-view="new" aria-pressed="${!proposedView}">
          <strong id="suggestionsNewCount">—</strong><span>Da scoprire</span>
        </button>
        <button type="button" class="stat ${proposedView ? "is-active" : ""}" data-suggestions-view="proposed" aria-pressed="${proposedView}">
          <strong id="suggestionsProposedCount">—</strong><span>Già proposti</span>
        </button>
      </div>
    </section>

    <section class="catalog-workspace suggestions-workspace" aria-label="Suggerimenti">
      <div class="suggestion-categories" role="group" aria-label="Categoria">
        ${SUGGESTION_CATEGORIES.map(([key, label, hint]) => `
          <button type="button" class="suggestion-category ${key === category[0] ? "is-active" : ""}" data-suggestions-sort="${key}"
                  aria-pressed="${key === category[0]}" title="${escapeHtml(hint)}">
            <span>${escapeHtml(label)}</span><small data-suggestions-category-count="${key}"></small>
          </button>
        `).join("")}
      </div>
      <div class="toolbar suggestions-toolbar">
        <div class="suggestions-profile" id="suggestionsProfile"></div>
        <label class="catalog-density-field">
          <span class="catalog-density-label">Mostra</span>
          <select id="suggestionsCount" aria-label="Numero di suggerimenti">
            ${SUGGESTION_COUNTS.map((value) => `<option value="${value}" ${suggestionsState.count === value ? "selected" : ""}>${value}</option>`).join("")}
          </select>
        </label>
        ${proposedView
          ? `<button class="button button-ghost" id="suggestionsRestoreAll" type="button">${icon("refresh")}<span>Ripristina tutti</span></button>`
          : `<button class="button button-primary" id="suggestionsAlternatives" type="button" title="Metti da parte questi titoli e proponine altri">${icon("sparkle")}<span>Proponi altri</span></button>`}
        <button class="button button-ghost icon-only" id="suggestionsRefresh" type="button"
                aria-label="Aggiorna i candidati da BGG" title="Aggiorna i candidati da BGG">${icon("refresh")}</button>
      </div>
      <div id="suggestionsGrid" class="suggestions-grid" aria-live="polite">
        ${suggestionSkeletons(Number(suggestionsState.count) || 10)}
      </div>
    </section>
  `;

  document.querySelector("#suggestionsRefresh")?.addEventListener("click", () => {
    void renderSuggestions({forceRefresh: true});
  });
  document.querySelectorAll("[data-suggestions-sort]").forEach((button) => {
    button.addEventListener("click", () => {
      suggestionsState.sort = button.dataset.suggestionsSort || "for_you";
      void renderSuggestions();
    });
  });
  document.querySelectorAll("[data-suggestions-view]").forEach((button) => {
    button.addEventListener("click", () => {
      suggestionsState.view = button.dataset.suggestionsView === "proposed" ? "proposed" : "new";
      void renderSuggestions();
    });
  });
  document.querySelector("#suggestionsCount")?.addEventListener("change", (event) => {
    suggestionsState.count = SUGGESTION_COUNTS.includes(event.target.value) ? event.target.value : "10";
    window.localStorage.setItem("bgc.suggestionsCount", suggestionsState.count);
    void renderSuggestions();
  });
  document.querySelector("#suggestionsAlternatives")?.addEventListener("click", async (event) => {
    const ids = [...document.querySelectorAll("#suggestionsGrid [data-suggestion-id]")]
      .map((card) => Number(card.dataset.suggestionId))
      .filter(Boolean);
    if (!ids.length) return;
    event.currentTarget.disabled = true;
    try {
      await api("/api/catalog/suggestions/proposed", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({bgg_ids: ids, sort: suggestionsState.sort}),
      });
      showToast(`${ids.length} titoli spostati in “Già proposti”: puoi ripristinarli quando vuoi.`);
      await renderSuggestions();
    } catch (error) {
      event.currentTarget.disabled = false;
      showToast(error.message, true);
    }
  });
  document.querySelector("#suggestionsRestoreAll")?.addEventListener("click", async () => {
    try {
      const result = await api("/api/catalog/suggestions/proposed/restore", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({}),
      });
      showToast(`${formatNumber(result.restored || 0, 0)} titoli ripristinati.`);
      suggestionsState.view = "new";
      await renderSuggestions();
    } catch (error) {
      showToast(error.message, true);
    }
  });

  const token = ++suggestionsLoadToken;
  const grid = document.querySelector("#suggestionsGrid");
  const summary = document.querySelector("#suggestionsSummary");
  const wanted = Number(suggestionsState.count) || 10;
  const fetchPage = (offset, refresh) => {
    const params = new URLSearchParams({
      limit: String(Math.min(SUGGESTION_PAGE, wanted - offset)),
      offset: String(offset),
      sort: category[0],
      view: suggestionsState.view,
    });
    if (refresh) params.set("refresh", "true");
    return api(`/api/catalog/suggestions?${params.toString()}`);
  };
  const bindCards = (root) => {
    bindWishlistActions(root);
    bindReferenceActions(root);
    root.querySelectorAll("[data-suggestion-restore]").forEach((button) => {
      button.addEventListener("click", async () => {
        button.disabled = true;
        try {
          await api("/api/catalog/suggestions/proposed/restore", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({bgg_ids: [Number(button.dataset.suggestionRestore)]}),
          });
          showToast("Titolo ripristinato tra i suggerimenti.");
          await renderSuggestions();
        } catch (error) {
          button.disabled = false;
          showToast(error.message, true);
        }
      });
    });
  };

  try {
    const [payload] = await Promise.all([
      fetchPage(0, forceRefresh),
      refreshWishlistIndex().catch(() => null),
    ]);
    if (token !== suggestionsLoadToken) return;
    const counts = payload.category_counts || {};
    document.querySelector("#suggestionsNewCount").textContent = formatNumber(counts.for_you || 0, 0);
    document.querySelector("#suggestionsProposedCount").textContent = formatNumber(payload.proposed_count || 0, 0);
    document.querySelectorAll("[data-suggestions-category-count]").forEach((node) => {
      node.textContent = formatNumber(counts[node.dataset.suggestionsCategoryCount] || 0, 0);
    });
    summary.textContent = suggestionsSummaryText(payload);
    // What the scores are computed from: the owned base games' most common traits.
    const profileData = payload.profile || {};
    const topNames = (key, count) => (Array.isArray(profileData[key]) ? profileData[key] : [])
      .slice(0, count).map((entry) => entry?.[0]).filter(Boolean);
    const profileGenres = topNames("top_categories", 2);
    const profileMechanics = topNames("top_mechanics", 3);
    const profileTag = (kind) => (value) =>
      `<a href="${escapeHtml(bggTermHref(kind, value))}" data-nav title="${escapeHtml(value)}">${escapeHtml(bggTermLabel(value))}</a>`;
    const profileFacts = [
      Number(profileData.owned_standalone_count) > 0 ? `${formatNumber(profileData.owned_standalone_count, 0)} giochi base` : "",
      Number(profileData.average_weight) > 0 ? `complessità media ${formatNumber(profileData.average_weight, 1)}/5` : "",
      Number(profileData.average_playing_time) > 0 ? `partite di circa ${formatNumber(Math.round(profileData.average_playing_time / 5) * 5, 0)} min` : "",
    ].filter(Boolean);
    const profile = document.querySelector("#suggestionsProfile");
    profile.innerHTML = profileGenres.length || profileMechanics.length
      ? `<span class="suggestions-profile-label" title="I punteggi “Per te” premiano i titoli simili a questi tratti della tua ludoteca">Calcolati sulla tua ludoteca</span>
         ${profileFacts.length ? `<span class="suggestions-profile-fact">${escapeHtml(profileFacts.join(" · "))}</span>` : ""}
         ${[...profileGenres.map(profileTag("category")), ...profileMechanics.map(profileTag("mechanic"))].join("")}`
      : "";

    const total = Math.min(wanted, Number(payload.total_available) || 0);
    let items = Array.isArray(payload.items) ? payload.items : [];
    if (!items.length) {
      grid.innerHTML = proposedView
        ? '<div class="empty-state"><strong>Nessun titolo messo da parte</strong><p class="muted">Con “Proponi altri” i suggerimenti mostrati finiscono qui e si possono ripristinare.</p></div>'
        : (payload.proposed_count
          ? '<div class="empty-state"><strong>Hai visto tutti i candidati di questa categoria</strong><p class="muted">Ripristina i titoli in “Già proposti” o scegli un’altra categoria.</p></div>'
          : '<div class="empty-state"><strong>Nessun candidato disponibile</strong><p class="muted">Riprova con Aggiorna o verifica il token BGG nelle Impostazioni.</p></div>');
      const button = document.querySelector("#suggestionsAlternatives");
      if (button) button.disabled = true;
      return;
    }
    grid.innerHTML = items.map((item, index) => suggestionCard(item, index, {proposedView})).join("")
      + (total > items.length ? suggestionSkeletons(total - items.length) : "");
    bindCards(grid);
    // Further pages arrive in small batches, so long lists show up progressively.
    for (let offset = items.length; offset < total; offset += SUGGESTION_PAGE) {
      const page = await fetchPage(offset, false);
      if (token !== suggestionsLoadToken) return;
      const pageItems = Array.isArray(page.items) ? page.items : [];
      if (!pageItems.length) break;
      const fragment = document.createElement("div");
      fragment.innerHTML = pageItems.map((item, index) => suggestionCard(item, items.length + index, {proposedView})).join("");
      bindCards(fragment);
      grid.querySelectorAll(".skeleton").forEach((node) => node.remove());
      grid.append(...fragment.children);
      items = items.concat(pageItems);
      if (offset + SUGGESTION_PAGE < total) grid.insertAdjacentHTML("beforeend", suggestionSkeletons(total - offset - SUGGESTION_PAGE));
    }
    grid.querySelectorAll(".skeleton").forEach((node) => node.remove());
  } catch (error) {
    if (token !== suggestionsLoadToken) return;
    grid.innerHTML = `<div class="empty-state"><strong>Impossibile generare i suggerimenti</strong><p class="muted">${escapeHtml(error.message)}</p></div>`;
  }
}

const bggCatalogSorts = [
  ["rank", "Classifica BGG"],
  ["votes", "Più votati"],
  ["rating", "Voto medio"],
  ["newest", "Più recenti"],
  ["underrated", "Meno noti"],
];
const bggCatalogPageSizes = ["20", "50", "100", "200"];
const storedBggCatalogPageSize = window.localStorage.getItem("bgc.bggCatalogPageSize");
const bggCatalogState = {
  q: "",
  sort: "rank",
  itemType: "",
  offset: 0,
  total: 0,
  pageSize: bggCatalogPageSizes.includes(storedBggCatalogPageSize) ? storedBggCatalogPageSize : "50",
  supportsPlayers: "",
  idealPlayers: "",
  playerAge: "",
  weight: "",
  maxMinutes: "",
  minRating: "",
  language: "",
};
let bggCatalogRequestController;
let bggCatalogSearchTimer;
let currentBggCatalogItems = null;

function bindBggCatalogCards(root) {
  bindWishlistActions(root);
  bindReferenceActions(root);
}

function renderBggCatalogItems() {
  const grid = document.querySelector("#bggCatalogGrid");
  if (!grid || !currentBggCatalogItems) return;
  const listView = state.catalogView === "list";
  grid.className = `bgg-catalog-results ${listView ? "catalog-results catalog-results-list" : tileGridClass(`catalog-columns-${state.cardsPerRow}`)}`;
  renderBggCatalogRemote();
  if (!currentBggCatalogItems.length) {
    grid.innerHTML = bggCatalogState.q
      ? '<div class="empty catalog-empty">Nessun gioco nel catalogo locale per questa ricerca.</div>'
      : '<div class="empty catalog-empty">Catalogo BGG vuoto: copia il dump <code>boardgames_ranks.csv</code> nella cartella di import, viene importato automaticamente. Soglie e stato sono nelle Impostazioni.</div>';
    return;
  }
  const rows = currentBggCatalogItems.map((item) => [referenceAsGame(item), item]);
  grid.innerHTML = listView
    ? `
      <div class="catalog-list-head">
        <span>Gioco</span><span>Giocatori</span><span>Età</span><span>Durata</span><span>Peso</span><span>BGG</span><span aria-hidden="true"></span>
      </div>
      ${rows.map(([game, item]) => gameListRow(game, [], false, {reference: item})).join("")}
    `
    : rows.map(([game, item]) => gameTile(game, {reference: item})).join("");
  bindBggCatalogCards(grid);
}

// Sotto i risultati del Catalogo: ricerca su BGG, automatica se il catalogo locale non trova nulla.
function renderBggCatalogRemote() {
  const container = document.querySelector("#bggCatalogRemote");
  if (!container) return;
  const query = (bggCatalogState.q || "").trim();
  const show = query.length >= 2 && bggCatalogState.offset === 0;
  container.hidden = !show;
  if (!show) {
    container.innerHTML = "";
    return;
  }
  if (container.dataset.query === query && container.innerHTML) return;
  container.dataset.query = query;
  container.innerHTML = bggRemoteSearchMarkup(query, {
    auto: !currentBggCatalogItems.length,
    heading: "",
    className: "bgg-remote-catalog",
  });
  bindBggRemoteSearch(container, {
    render: (items) => `
      <h2 class="bgg-remote-title">Trovati su BoardGameGeek</h2>
      <div class="${tileGridClass(`catalog-columns-${state.cardsPerRow}`)}">
        ${items.map((item) => gameTile(referenceAsGame(item), {reference: item})).join("")}
      </div>`,
    isCurrent: () => (bggCatalogState.q || "").trim() === query,
  });
}

function renderBggCatalogPagination() {
  const container = document.querySelector("#bggCatalogPagination");
  if (!container) return;
  const limit = Number(bggCatalogState.pageSize);
  const page = Math.floor(bggCatalogState.offset / limit) + 1;
  const pages = Math.max(1, Math.ceil(bggCatalogState.total / limit));
  container.hidden = pages <= 1;
  if (pages <= 1) {
    container.innerHTML = "";
    return;
  }
  container.innerHTML = `
    <button class="button button-ghost" type="button" data-bgg-catalog-page="-1" ${page <= 1 ? "disabled" : ""}>← Precedente</button>
    <span class="muted">Pagina ${formatNumber(page, 0)} di ${formatNumber(pages, 0)} · ${limit} per pagina</span>
    <button class="button button-ghost" type="button" data-bgg-catalog-page="1" ${page >= pages ? "disabled" : ""}>Successiva →</button>
  `;
  container.querySelectorAll("[data-bgg-catalog-page]").forEach((button) => {
    button.addEventListener("click", () => {
      const step = Number(button.dataset.bggCatalogPage);
      bggCatalogState.offset = Math.max(0, bggCatalogState.offset + step * limit);
      void loadBggCatalog();
      window.scrollTo({top: 0, behavior: "smooth"});
    });
  });
}

async function loadBggCatalog() {
  const grid = document.querySelector("#bggCatalogGrid");
  const summary = document.querySelector("#bggCatalogSummary");
  if (!grid || !summary) return;
  bggCatalogRequestController?.abort();
  const controller = new AbortController();
  bggCatalogRequestController = controller;
  grid.innerHTML = skeletons();
  try {
    const params = new URLSearchParams({
      sort: bggCatalogState.sort,
      limit: bggCatalogState.pageSize,
      offset: String(bggCatalogState.offset),
    });
    if (bggCatalogState.q) params.set("q", bggCatalogState.q);
    if (bggCatalogState.itemType) params.set("item_type", bggCatalogState.itemType);
    applyAdvancedParams(bggCatalogState, params, {library: false});
    const [payload] = await Promise.all([
      api(`/api/reference/browse?${params}`, {signal: controller.signal}),
      refreshWishlistIndex().catch(() => null),
    ]);
    if (controller.signal.aborted || !grid.isConnected) return;
    currentBggCatalogItems = Array.isArray(payload.items) ? payload.items : [];
    bggCatalogState.total = Number(payload.total) || 0;
    const totalText = `${formatNumber(bggCatalogState.total, 0)} ${bggCatalogState.total === 1 ? "gioco" : "giochi"}`;
    const filtered = advancedActiveCount(bggCatalogState, {library: false});
    summary.textContent = bggCatalogState.q
      ? `${totalText} per “${bggCatalogState.q}”`
      : filtered
      ? `${totalText} con i filtri avanzati`
      : `${totalText} nel catalogo BGG`;
    renderBggCatalogItems();
    renderBggCatalogPagination();
  } catch (error) {
    if (error.name === "AbortError") return;
    grid.innerHTML = `<div class="empty catalog-empty">Catalogo non disponibile: ${escapeHtml(error.message)}</div>`;
    showToast(error.message, true);
  } finally {
    if (bggCatalogRequestController === controller) bggCatalogRequestController = undefined;
  }
}

function classicBggCatalogMarkup(cardsView) {
  return `
    <section class="page-header catalog-page-header">
      <div class="page-header-copy">
        <h1>Catalogo</h1>
        <p class="muted catalog-page-summary rankings-page-summary">
          <span>Sfoglia i giochi su BoardGameGeek e trova il prossimo da aggiungere alla tua ludoteca</span>
          <span aria-hidden="true">·</span>
          <span id="bggCatalogSummary" aria-live="polite">Caricamento…</span>
        </p>
      </div>
      <div class="catalog-stats catalog-sort-pills" role="group" aria-label="Ordina catalogo">
        ${bggCatalogSorts.map(([value, label]) => `<button type="button" class="stat ${bggCatalogState.sort === value ? "is-active" : ""}" data-bgg-catalog-sort="${value}" aria-pressed="${bggCatalogState.sort === value}"><span>${label}</span></button>`).join("")}
      </div>
    </section>

    <section class="catalog-workspace" aria-label="Catalogo BGG">
      <section class="toolbar catalog-simple-search" aria-label="Ricerca catalogo">
        <label class="field search-field">
          <input id="bggCatalogQuery" type="search" autocomplete="off" enterkeyhint="search" maxlength="200"
                 placeholder="Cerca un gioco…" aria-label="Cerca nel catalogo BoardGameGeek"
                 value="${escapeHtml(bggCatalogState.q)}">
        </label>
        <label class="field catalog-type-field">
          <select id="bggCatalogType" aria-label="Tipo">
            <option value="">Tutti i tipi</option>
            <option value="standalone" ${bggCatalogState.itemType === "standalone" ? "selected" : ""}>Giochi base</option>
            <option value="expansion" ${bggCatalogState.itemType === "expansion" ? "selected" : ""}>Espansioni</option>
          </select>
        </label>
        <div class="catalog-view-switch catalog-filter-view" aria-label="Vista catalogo">
          <button class="view-switch-button ${cardsView ? "is-active" : ""}" id="bggCardViewButton" type="button"
                  aria-label="Card" title="Card" aria-pressed="${cardsView}">${icon("catalog")}</button>
          <button class="view-switch-button ${cardsView ? "" : "is-active"}" id="bggListViewButton" type="button"
                  aria-label="Lista" title="Lista" aria-pressed="${!cardsView}">${icon("list")}</button>
        </div>
        ${advancedSearchToggleMarkup(bggCatalogState, {library: false})}
        <div class="catalog-density-fields">
          <label class="catalog-density-field" id="bggCardsPerRowField" ${cardsView ? "" : "hidden"}>
            <span class="catalog-density-label">Carte per riga</span>
            <select id="bggCardsPerRow" aria-label="Carte per riga">
              ${[3, 4, 5].map((value) => `<option value="${value}" ${state.cardsPerRow === value ? "selected" : ""}>${value}</option>`).join("")}
            </select>
          </label>
          <label class="catalog-density-field">
            <span class="catalog-density-label">Pagina</span>
            <select id="bggCatalogPageSize" aria-label="Titoli per pagina">
              ${bggCatalogPageSizes.map((value) => `<option value="${value}" ${bggCatalogState.pageSize === value ? "selected" : ""}>${value}</option>`).join("")}
            </select>
          </label>
        </div>
      </section>
      ${advancedSearchMarkup(bggCatalogState, {library: false})}
      <section class="catalog-results catalog-results-cards catalog-columns-${state.cardsPerRow}" id="bggCatalogGrid"></section>
      <nav class="pagination" id="bggCatalogPagination" aria-label="Paginazione" hidden></nav>
      <div class="bgg-remote-slot" id="bggCatalogRemote" hidden></div>
    </section>
  `;
}

function newBggCatalogMarkup(cardsView) {
  return `
    <section class="page-header">
      <div class="page-header-copy">
        <h1>Catalogo</h1>
        <p class="muted catalog-page-summary">Sfoglia BoardGameGeek e trova il prossimo gioco · <span id="bggCatalogSummary" aria-live="polite">Caricamento…</span></p>
      </div>
    </section>
    <section class="catalog-workspace nu-workspace" aria-label="Catalogo BGG">
      <section class="nu-tools nu-tools-catalog" aria-label="Ricerca catalogo">
        <div class="nu-tabs" role="group" aria-label="Ordina catalogo">
          ${bggCatalogSorts.map(([value, label]) => `<button type="button" data-bgg-catalog-sort="${value}" aria-pressed="${bggCatalogState.sort === value}">${label}</button>`).join("")}
        </div>
        <label class="nu-search">${icon("search")}<input id="bggCatalogQuery" type="search" autocomplete="off" enterkeyhint="search" maxlength="200"
               placeholder="Cerca un gioco…" aria-label="Cerca nel catalogo BoardGameGeek" value="${escapeHtml(bggCatalogState.q)}"></label>
        <select class="nu-select" id="bggCatalogType" aria-label="Tipo">
          <option value="">Tutti i tipi</option>
          <option value="standalone" ${bggCatalogState.itemType === "standalone" ? "selected" : ""}>Giochi base</option>
          <option value="expansion" ${bggCatalogState.itemType === "expansion" ? "selected" : ""}>Espansioni</option>
        </select>
        ${advancedSearchToggleMarkup(bggCatalogState, {library: false})}
        ${coverSizeMarkup(cardsView)}
        <div class="catalog-view-switch nu-switch" role="group" aria-label="Vista catalogo">
          <button class="view-switch-button ${cardsView ? "is-active" : ""}" id="bggCardViewButton" type="button"
                  aria-label="Copertine" title="Copertine" aria-pressed="${cardsView}">${icon("catalog")}</button>
          <button class="view-switch-button ${cardsView ? "" : "is-active"}" id="bggListViewButton" type="button"
                  aria-label="Lista" title="Lista" aria-pressed="${!cardsView}">${icon("list")}</button>
        </div>
      </section>
      ${advancedSearchMarkup(bggCatalogState, {library: false})}
      <section class="${tileGridClass("")}" id="bggCatalogGrid" style="--cover-size:${state.coverSize}px"></section>
      <div class="nu-pagination">
        <nav class="pagination" id="bggCatalogPagination" aria-label="Paginazione" hidden></nav>
        <label class="nu-page-size">Titoli per pagina
          <select class="nu-select" id="bggCatalogPageSize">
            ${bggCatalogPageSizes.map((value) => `<option value="${value}" ${bggCatalogState.pageSize === value ? "selected" : ""}>${value}</option>`).join("")}
          </select>
        </label>
      </div>
      <div class="bgg-remote-slot" id="bggCatalogRemote" hidden></div>
    </section>
  `;
}

async function renderBggCatalog() {
  document.title = "Catalogo · BoardGameCompanion";
  currentBggCatalogItems = null;
  const cardsView = state.catalogView === "cards";
  app.innerHTML = isNewUi() ? newBggCatalogMarkup(cardsView) : classicBggCatalogMarkup(cardsView);
  bindCoverSize("#bggCatalogGrid");
  const reload = () => {
    bggCatalogState.offset = 0;
    void loadBggCatalog();
  };
  const input = document.querySelector("#bggCatalogQuery");
  input?.addEventListener("input", () => {
    window.clearTimeout(bggCatalogSearchTimer);
    bggCatalogSearchTimer = window.setTimeout(() => {
      const value = String(input.value || "").trim();
      if (value === bggCatalogState.q) return;
      bggCatalogState.q = value;
      reload();
    }, 300);
  });
  document.querySelector("#bggCatalogType")?.addEventListener("change", (event) => {
    bggCatalogState.itemType = event.target.value;
    reload();
  });
  bindAdvancedSearch(bggCatalogState, reload, {library: false});
  document.querySelectorAll("[data-bgg-catalog-sort]").forEach((button) => {
    button.addEventListener("click", () => {
      bggCatalogState.sort = button.dataset.bggCatalogSort || "rank";
      document.querySelectorAll("[data-bgg-catalog-sort]").forEach((item) => {
        const active = item === button;
        item.classList.toggle("is-active", active);
        item.setAttribute("aria-pressed", String(active));
      });
      reload();
    });
  });
  const setView = (view) => {
    if (state.catalogView === view) return;
    state.catalogView = view;
    window.localStorage.setItem("bgc.catalogView", view);
    const cards = view === "cards";
    for (const [id, active] of [["#bggCardViewButton", cards], ["#bggListViewButton", !cards]]) {
      const button = document.querySelector(id);
      button?.classList.toggle("is-active", active);
      button?.setAttribute("aria-pressed", String(active));
    }
    for (const field of document.querySelectorAll("#bggCardsPerRowField, #coverSizeField")) field.hidden = !cards;
    renderBggCatalogItems();
  };
  document.querySelector("#bggCardViewButton")?.addEventListener("click", () => setView("cards"));
  document.querySelector("#bggListViewButton")?.addEventListener("click", () => setView("list"));
  document.querySelector("#bggCardsPerRow")?.addEventListener("change", (event) => {
    const value = Number(event.target.value);
    if (![3, 4, 5].includes(value)) return;
    state.cardsPerRow = value;
    window.localStorage.setItem("bgc.catalogColumns", String(value));
    renderBggCatalogItems();
  });
  document.querySelector("#bggCatalogPageSize")?.addEventListener("change", (event) => {
    if (!bggCatalogPageSizes.includes(event.target.value)) return;
    bggCatalogState.pageSize = event.target.value;
    window.localStorage.setItem("bgc.bggCatalogPageSize", event.target.value);
    reload();
  });
  await loadBggCatalog();
}

async function renderCrowdfunding({forceRefresh = false} = {}) {
  document.title = "Crowdfunding · BoardGameCompanion";
  const sortOptions = [
    ["top", "In evidenza"],
    ["funds", "Più finanziati"],
    ["backers", "Più backer"],
    ["ending", "In scadenza"],
    ["upcoming", "Upcoming"],
  ];
  const platformOptions = [
    ["all", "Tutti"],
    ["gamefound", "Gamefound"],
    ["kickstarter", "Kickstarter"],
  ];
  app.innerHTML = `
    <section class="crowdfunding-page">
      <header class="page-header browse-header crowdfunding-header">
        <div class="page-header-copy">
          <h1>Crowdfunding</h1>
          <p class="muted catalog-page-summary">Campagne di giochi da tavolo attive su Kickstarter e Gamefound: tocca la copertina per aprire la campagna, il cuore per seguirla in Wishlist</p>
        </div>
        <button class="crowdfunding-refresh" id="crowdfundingRefresh" type="button" title="Aggiorna le campagne dalle piattaforme">${icon("refresh")}<span>Aggiorna</span></button>
      </header>
      <div class="crowdfunding-toolbar">
        <div class="suggestion-categories" role="group" aria-label="Classifica">
          ${sortOptions.map(([value, label]) => `<button type="button" class="suggestion-category ${crowdfundingState.sort === value ? "is-active" : ""}" data-crowdfunding-sort="${value}">${label}</button>`).join("")}
        </div>
        <div class="suggestion-categories crowdfunding-platform-filter" role="group" aria-label="Piattaforma">
          ${platformOptions.map(([value, label]) => `<button type="button" class="suggestion-category ${crowdfundingState.platform === value ? "is-active" : ""}" data-crowdfunding-platform="${value}">${label}</button>`).join("")}
        </div>
      </div>
      <div id="crowdfundingSummary" class="crowdfunding-summary"></div>
      <div id="crowdfundingGrid" class="crowdfunding-grid" aria-live="polite">
        ${skeletons()}
      </div>
    </section>
  `;

  const grid = document.querySelector("#crowdfundingGrid");
  const summary = document.querySelector("#crowdfundingSummary");
  const refreshButton = document.querySelector("#crowdfundingRefresh");

  document.querySelectorAll("[data-crowdfunding-sort]").forEach((button) => {
    button.addEventListener("click", () => {
      crowdfundingState.sort = button.dataset.crowdfundingSort;
      void renderCrowdfunding();
    });
  });
  document.querySelectorAll("[data-crowdfunding-platform]").forEach((button) => {
    button.addEventListener("click", () => {
      crowdfundingState.platform = button.dataset.crowdfundingPlatform;
      void renderCrowdfunding();
    });
  });
  refreshButton?.addEventListener("click", () => void renderCrowdfunding({forceRefresh: true}));

  try {
    const status = crowdfundingState.sort === "upcoming" ? "upcoming" : "active";
    const params = new URLSearchParams({
      sort: crowdfundingState.sort,
      platform: crowdfundingState.platform,
      status,
      limit: "60",
    });
    if (forceRefresh) params.set("refresh", "true");
    const [payload] = await Promise.all([
      api(`/api/crowdfunding?${params.toString()}`),
      refreshWishlistIndex().catch(() => null),
    ]);
    const items = Array.isArray(payload.items) ? payload.items : [];
    const rankingText = {
      top: "Ordinati per fondi raccolti e backer, con una spinta alle campagne che chiudono entro due settimane.",
      funds: "Ordinati per fondi raccolti, convertiti in euro.",
      backers: "Ordinati per numero di sostenitori.",
      ending: "Prima le campagne che chiudono prima.",
      upcoming: "Campagne annunciate e non ancora partite.",
    }[crowdfundingState.sort] || payload.ranking?.[crowdfundingState.sort];
    summary.innerHTML = `
      <div>
        <strong>${formatNumber(payload.total_matching || 0, 0)} progetti</strong>
        <span class="muted">${rankingText ? escapeHtml(rankingText) : "Dati aggiornati dalla cache locale."}</span>
      </div>
    ` + crowdfundingProviderNotice(payload);

    document.querySelector("#configureApifyFromCrowdfunding")?.addEventListener("click", () => {
      void openSettingsDialog("crowdfunding");
    });

    if (!items.length) {
      const gamefoundOnlyUpcoming = crowdfundingState.sort === "upcoming"
        && crowdfundingState.platform === "gamefound"
        && payload.providers?.gamefound?.supports_upcoming === false;
      const kickstarterNeedsConfig = crowdfundingState.sort === "upcoming"
        && crowdfundingState.platform !== "gamefound"
        && payload.providers?.kickstarter?.status === "configuration_required";
      grid.innerHTML = `
        <div class="empty-state crowdfunding-empty">
          <strong>${gamefoundOnlyUpcoming
            ? "Upcoming non esposti dalla Public API Gamefound"
            : kickstarterNeedsConfig
              ? "Configura Kickstarter/Apify per gli upcoming"
              : "Nessun progetto disponibile"}</strong>
          <p class="muted">${gamefoundOnlyUpcoming
            ? "La Public API documentata di Gamefound espone al momento solo le campagne attive."
            : kickstarterNeedsConfig
              ? "Configura Kickstarter nelle Impostazioni per visualizzare anche le campagne upcoming."
              : "Prova un’altra piattaforma o classifica."}</p>
          ${kickstarterNeedsConfig
            ? '<button class="button button-primary" id="configureApifyFromEmpty" type="button">Configura Kickstarter</button>'
            : ""}
        </div>
      `;
      document.querySelector("#configureApifyFromEmpty")?.addEventListener("click", () => {
        void openSettingsDialog("crowdfunding");
      });
      return;
    }
    grid.innerHTML = items.map(crowdfundingCard).join("");
    bindWishlistActions(grid);
    bindCrowdfundingDescriptions(grid);
  } catch (error) {
    grid.innerHTML = `<div class="empty-state crowdfunding-empty"><strong>Impossibile caricare il crowdfunding</strong><p class="muted">${escapeHtml(error.message)}</p></div>`;
  }
}

const euroFormat = new Intl.NumberFormat("it-IT", {style: "currency", currency: "EUR"});

function offerAvailability(value) {
  return {in_stock: "Disponibile", out_of_stock: "Esaurito"}[value] || "Disponibilità sconosciuta";
}

function wishlistPriceMarkup(item) {
  const prices = item.metadata?.prices;
  const checked = prices?.checked_at
    ? new Date(prices.checked_at).toLocaleDateString("it-IT")
    : "";
  const offers = prices?.offers || [];
  let summary = `<span class="wishlist-price-empty">Prezzo non ancora cercato</span>`;
  const displayed = prices?.best || offers[0];
  if (displayed) {
    const label = prices.best ? "Miglior prezzo" : "Ultimo prezzo rilevato";
    summary = `
      <a class="wishlist-price-value" href="${escapeHtml(safeExternalHref(displayed.url))}" target="_blank" rel="noopener noreferrer">
        <span class="wishlist-price-heading"><small>${label}</small><strong>${escapeHtml(euroFormat.format(displayed.price_eur))}</strong></span>
        <span>${escapeHtml(displayed.shop)} ${icon("external")}</span>
        <span>${offerAvailability(displayed.availability)}${checked ? ` · verifica del ${escapeHtml(checked)}` : ""}</span>
      </a>`;
  } else if (prices) {
    summary = `<span class="wishlist-price-empty">Prezzo non trovato${checked ? ` · verifica del ${escapeHtml(checked)}` : ""}</span>`;
  }
  return `
    <div class="wishlist-price">
      <div class="wishlist-price-row">
        ${summary}
        <button class="wishlist-price-refresh" type="button" data-wishlist-price-refresh="${escapeHtml(item.id)}"
                title="${prices ? "Aggiorna i prezzi nei negozi italiani" : "Cerca il prezzo nei negozi italiani"}">
          ${icon("refresh")}<span>${prices ? "Aggiorna" : "Cerca prezzo"}</span>
        </button>
      </div>
      ${offers.length > 1 ? `
        <details class="wishlist-offers">
          <summary>${offers.length} offerte trovate${checked ? ` il ${escapeHtml(checked)}` : ""}</summary>
          <ul>${offers.map((offer) => `
            <li>
              <a href="${escapeHtml(safeExternalHref(offer.url))}" target="_blank" rel="noopener noreferrer">${escapeHtml(offer.shop)}</a>
              <span>${escapeHtml(euroFormat.format(offer.price_eur))} · ${offerAvailability(offer.availability)}</span>
            </li>`).join("")}</ul>
        </details>` : ""}
      ${shopLinksMarkup(item.title)}
    </div>`;
}

function bindWishlistPriceActions(root) {
  root.querySelectorAll("[data-wishlist-price-refresh]").forEach((button) => {
    button.addEventListener("click", async () => {
      button.disabled = true;
      button.querySelector("span").textContent = "Cerco nei negozi…";
      try {
        await api(`/api/wishlist/${encodeURIComponent(button.dataset.wishlistPriceRefresh)}/prices`, {method: "POST"});
        await renderWishlist();
      } catch (error) {
        showToast(error.message, true);
        button.disabled = false;
        button.querySelector("span").textContent = "Cerca prezzi";
      }
    });
  });
}

function shopLinksMarkup(title) {
  const query = `${title} gioco da tavolo`;
  const shops = [
    ["Amazon.it", `https://www.amazon.it/s?k=${encodeURIComponent(query)}`],
    ["eBay.it", `https://www.ebay.it/sch/i.html?_nkw=${encodeURIComponent(query)}`],
    ["Google.it", `https://www.google.it/search?q=${encodeURIComponent(`${query} prezzo`)}`],
  ];
  return `
    <nav class="wishlist-shops" aria-label="Cerca prezzi in Italia per ${escapeHtml(title)}">
      <span class="wishlist-shops-label">Cerca su</span>
      ${shops.map(([label, href]) => `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`).join("")}
    </nav>`;
}

function wishlistCard(item) {
  const isCrowdfunding = item.source_kind === "crowdfunding";
  const game = item.game || null;
  const campaign = item.campaign;
  const deadline = campaign?.campaign_end || item.metadata?.campaign_end;
  const end = deadline ? new Date(deadline) : null;
  const hasDeadline = end && Number.isFinite(end.getTime());
  const ended = campaign?.status === "ended" || (hasDeadline ? end.getTime() <= Date.now() : item.metadata?.status === "ended");
  const title = game?.title || item.title;
  const inApp = !isCrowdfunding && item.bgg_id ? `/bgg/${Number(item.bgg_id)}` : "";
  const external = safeExternalHref(item.target_url || (item.bgg_id ? `https://boardgamegeek.com/boardgame/${item.bgg_id}` : ""));
  const href = inApp || external;
  const linkAttributes = inApp ? "data-nav" : 'target="_blank" rel="noopener noreferrer"';
  const bgg = game?.bgg || {};
  const platform = campaign?.platform || item.metadata?.platform;
  const subtitle = isCrowdfunding
    ? [campaign?.creator, platform === "kickstarter" ? "Kickstarter" : platform === "gamefound" ? "Gamefound" : null].filter(Boolean).join(" · ")
    : game?.owned ? "già nella ludoteca" : "";
  const weight = Number(bgg.average_weight) > 0 ? `${formatNumber(bgg.average_weight, 1)} / 5` : "—";
  const facts = game ? `
    <dl class="wishlist-facts-row">
      <div class="wishlist-fact-players"><dt>Giocatori</dt><dd>${playerFitMarkup(game, {span: 8})}</dd></div>
      <div><dt>Età</dt><dd>${escapeHtml(ageText(game))}</dd></div>
      <div><dt>Durata</dt><dd>${escapeHtml(timeText(game))}</dd></div>
      <div><dt>Complessità</dt><dd>${escapeHtml(weight)}</dd></div>
      <div><dt>Lingua</dt><dd>${escapeHtml(languageDependenceText(bgg.language_dependence))}</dd></div>
    </dl>` : "";
  const percent = Number(campaign?.funding_percent);
  const campaignFacts = isCrowdfunding ? `
    <dl class="wishlist-facts-row">
      <div><dt>Stato</dt><dd>${ended ? "Conclusa" : campaign?.status ? escapeHtml(crowdfundingStatusLabel(campaign)) : "Sconosciuto"}</dd></div>
      <div><dt>Scadenza</dt><dd>${hasDeadline ? escapeHtml(end.toLocaleString("it-IT", {dateStyle: "short", timeStyle: "short"})) : "Sconosciuta"}</dd></div>
      ${campaign ? `<div><dt>Raccolto</dt><dd>${escapeHtml(formatCampaignMoney(campaign.funds, campaign.currency, {compact: true}))}</dd></div>
      <div><dt>Finanziato</dt><dd>${Number.isFinite(percent) ? `${formatNumber(percent, 0)}%` : "—"}</dd></div>
      <div><dt>Backer</dt><dd>${formatNumber(campaign.backer_count, 0)}</dd></div>` : ""}
    </dl>` : "";
  const summary = isCrowdfunding
    ? String(campaign?.description || "").trim()
    : String(game?.gameplay_summary || "").trim() || (game?.has_description ? "Riassunto in preparazione…" : "");
  return `
    <article class="wishlist-card" data-wishlist-card="${escapeHtml(item.id)}">
      <div class="wishlist-side">
        <div class="wishlist-cover">
          <a href="${escapeHtml(href)}" ${linkAttributes} aria-label="Apri ${escapeHtml(title)}">
            ${item.cover_url || item.bgg_id
              ? `<img src="${escapeHtml(item.bgg_id ? coverSrc(item.bgg_id, item.cover_url || "") : item.cover_url)}" alt="Cover di ${escapeHtml(title)}" loading="lazy" referrerpolicy="no-referrer">`
              : `<span class="cover-initials">${escapeHtml(initials(title))}</span>`}
          </a>
          <button class="wishlist-heart wishlist-remove is-active" type="button"
                  aria-label="Rimuovi ${escapeHtml(title)} dalla wishlist" title="Rimuovi dalla wishlist"
                  data-wishlist-source-kind="${escapeHtml(item.source_kind)}"
                  data-wishlist-source-key="${escapeHtml(item.source_key)}"
                  data-wishlist-item-id="${escapeHtml(item.id)}"
                  data-wishlist-title="${escapeHtml(item.title)}">
            <span aria-hidden="true">${icon("heart-fill")}</span>
          </button>
          ${game ? bggRatingBadge({average: Number(bgg.average) > 0 ? Number(bgg.average) : null, users_rated: bgg.users_rated}) : ""}
        </div>
        ${facts}
        ${game?.categories?.length ? `<div class="suggestion-tags wishlist-tags" aria-label="Generi">${bggTermChips(game.categories, {limit: 3, className: "wishlist-tag", kind: "category"})}</div>` : ""}
      </div>
      <div class="wishlist-card-body">
        <header class="wishlist-heading">
          ${isNewUi() && !isCrowdfunding ? "" : `<p class="eyebrow">${isCrowdfunding ? "Crowdfunding" : "BoardGameGeek"}</p>`}
          <h2><a href="${escapeHtml(href)}" ${linkAttributes}>${escapeHtml(title)}</a></h2>
          ${subtitle ? `<span class="muted">${escapeHtml(subtitle)}</span>` : ""}
        </header>
        ${campaignFacts}
        ${summary ? `<p class="wishlist-summary" ${game ? `data-ranking-summary-bgg="${escapeHtml(game.bgg_id)}"` : ""}>${escapeHtml(summary)}</p>` : ""}
        ${isCrowdfunding ? "" : wishlistPriceMarkup(item)}
      </div>
    </article>
  `;
}

async function renderWishlist() {
  document.title = "Wishlist · BoardGameCompanion";
  app.innerHTML = `
    <section class="page-header browse-header">
      <div class="page-header-copy">
        <h1>Wishlist</h1>
        <p class="muted catalog-page-summary">I giochi che vuoi valutare o comprare, con i dati BGG aggiornati e il miglior prezzo trovato nei negozi italiani</p>
      </div>
      <section class="catalog-stats" id="wishlistStats" aria-label="Riepilogo wishlist"></section>
    </section>
    <section class="wishlist-grid" id="wishlistGrid">${skeletons()}</section>
  `;
  const grid = document.querySelector("#wishlistGrid");
  try {
    const payload = await refreshWishlistIndex();
    const items = payload.items || [];
    const priced = items.filter((item) => item.metadata?.prices?.best);
    document.querySelector("#wishlistStats").innerHTML = `
      <div class="stat"><strong>${formatNumber(items.filter((item) => item.source_kind !== "crowdfunding").length, 0)}</strong><span>Giochi</span></div>
      <div class="stat"><strong>${formatNumber(items.filter((item) => item.source_kind === "crowdfunding").length, 0)}</strong><span>Campagne</span></div>
      <div class="stat"><strong>${formatNumber(priced.length, 0)}</strong><span>Con prezzo</span></div>
    `;
    grid.innerHTML = items.length
      ? items.map(wishlistCard).join("")
      : '<div class="empty"><strong>Wishlist vuota.</strong><span>Aggiungi titoli con il cuore da Catalogo, Suggerimenti o Crowdfunding.</span></div>';
    bindWishlistActions(grid);
    bindWishlistPriceActions(grid);
    void ensureRankingGameplaySummaries(items
      .filter((item) => item.game)
      .map((item) => ({game: {...item.game, source: "catalog"}})));
    const focus = new URLSearchParams(window.location.search).get("focus");
    if (focus) {
      const card = grid.querySelector(`[data-wishlist-card="${CSS.escape(focus)}"]`);
      if (card) {
        card.classList.add("is-highlighted");
        card.scrollIntoView({behavior: "smooth", block: "center"});
      }
    }
  } catch (error) {
    grid.innerHTML = `<div class="empty">${escapeHtml(error.message)}</div>`;
  }
}

// Smart-list filters, grouped as in the builder. `parse` turns the control value into the API value.
const LIST_FILTER_GROUPS = [
  {title: "Al tavolo", fields: [
    {key: "supports_players", label: "Giocabile in", type: "number", min: 1, max: 30, placeholder: "giocatori", parse: "int"},
    {key: "ideal_players", label: "Ideale in", type: "number", min: 1, max: 30, placeholder: "giocatori", parse: "int"},
    {key: "player_age", label: "Età del giocatore", type: "number", min: 3, max: 99, placeholder: "anni", parse: "int"},
    {key: "max_minutes", label: "Durata massima", type: "number", min: 1, max: 1440, placeholder: "minuti", parse: "int"},
  ]},
  {title: "Il gioco", fields: [
    {key: "weight", label: "Complessità", options: [["", "Qualsiasi"], ["light", "Semplice"], ["medium", "Media"], ["heavy", "Impegnativa"]]},
    {key: "min_rating", label: "Voto BGG minimo", type: "number", min: 0, max: 10, step: 0.1, placeholder: "es. 7", parse: "float"},
    {key: "language", label: "Dipendenza dalla lingua", options: [["", "Qualsiasi"], ["1", "Nessuna"], ["2", "Poca"], ["3", "Moderata"], ["4", "Alta"]], parse: "int"},
    {key: "item_type", label: "Tipo", options: [["", "Giochi ed espansioni"], ["standalone", "Solo giochi base"], ["expansion", "Solo espansioni"]]},
  ]},
  {title: "La tua esperienza", fields: [
    {key: "played", label: "Partite", options: [["", "Qualsiasi"], ["false", "Mai giocati"], ["true", "Già giocati"]], parse: "bool"},
    {key: "completed", label: "Completati", options: [["", "Qualsiasi"], ["true", "Completati"], ["false", "Non completati"]], parse: "bool"},
    {key: "personal_rating_min", label: "Tuo voto minimo", options: [["", "Qualsiasi"], ...[1, 2, 3, 3.5, 4, 4.5, 5].map((value) => [String(value), `${String(value).replace(".", ",")}★`])], parse: "float"},
    {key: "sort", label: "Ordina per", options: [["", "Titolo"], ["rating_desc", "Voto BGG"], ["year_desc", "Più recenti"], ["duration_asc", "Più brevi"], ["players_desc", "Più giocatori"], ["age_asc", "Età più bassa"]]},
  ]},
  {title: "Temi", fields: [
    {key: "category", label: "Genere", type: "text", list: "listCategoryOptions", placeholder: "es. Fantasy"},
    {key: "mechanic", label: "Meccanica", type: "text", list: "listMechanicOptions", placeholder: "es. Deck building"},
  ]},
];
const LIST_FIELDS = LIST_FILTER_GROUPS.flatMap((group) => group.fields);

function smartListFilterSummary(filters = {}) {
  const option = (key, value) => LIST_FIELDS.find((field) => field.key === key)?.options
    ?.find(([optionValue]) => optionValue === String(value))?.[1];
  const labels = [];
  if (filters.supports_players) labels.push(`in ${filters.supports_players}`);
  if (filters.ideal_players) labels.push(`ideale in ${filters.ideal_players}`);
  if (filters.recommended_players) labels.push(`raccomandato in ${filters.recommended_players}`);
  if (filters.player_age) labels.push(`dai ${filters.player_age} anni`);
  if (filters.max_minutes) labels.push(`≤ ${filters.max_minutes} min`);
  if (filters.weight) labels.push(`complessità ${String(option("weight", filters.weight) || filters.weight).toLowerCase()}`);
  if (filters.min_rating) labels.push(`BGG ≥ ${formatNumber(filters.min_rating, 1)}`);
  if (filters.language) labels.push(`lingua ${String(option("language", filters.language) || "").toLowerCase()}`);
  if (filters.item_type) labels.push(filters.item_type === "expansion" ? "espansioni" : "giochi base");
  if (filters.personal_rating_min) labels.push(`tu ≥ ${String(filters.personal_rating_min).replace(".", ",")}★`);
  if (filters.played === true) labels.push("giocati");
  if (filters.played === false) labels.push("mai giocati");
  if (filters.completed === true) labels.push("completati");
  if (filters.completed === false) labels.push("non completati");
  if (filters.category) labels.push(bggTermLabel(filters.category));
  if (filters.mechanic) labels.push(bggTermLabel(filters.mechanic));
  return labels.length ? labels.join(" · ") : "Tutta la ludoteca";
}

function listFieldControl(field) {
  const id = `listFilter-${field.key}`;
  if (field.options) {
    return `<select id="${id}" data-list-filter="${field.key}">
      ${field.options.map(([value, label]) => `<option value="${value}">${escapeHtml(label)}</option>`).join("")}
    </select>`;
  }
  return `<input id="${id}" data-list-filter="${field.key}" type="${field.type}"
    ${field.min !== undefined ? `min="${field.min}" max="${field.max}"` : 'maxlength="500"'}
    ${field.step ? `step="${field.step}"` : ""} ${field.list ? `list="${field.list}"` : ""}
    placeholder="${escapeHtml(field.placeholder || "")}" autocomplete="off">`;
}

function readListFilters(root) {
  const filters = {owned: true};
  root.querySelectorAll("[data-list-filter]").forEach((control) => {
    const field = LIST_FIELDS.find((item) => item.key === control.dataset.listFilter);
    const raw = String(control.value || "").trim();
    if (!field || !raw) return;
    if (field.parse === "int") filters[field.key] = Number.parseInt(raw, 10);
    else if (field.parse === "float") filters[field.key] = Number(raw);
    else if (field.parse === "bool") filters[field.key] = raw === "true";
    else if (field.list) filters[field.key] = listTermValue(field.list, raw);
    else filters[field.key] = raw;
  });
  return filters;
}

// The datalists show Italian labels; filters store the BGG name.
function listTermValue(listId, raw) {
  const match = [...document.querySelectorAll(`#${listId} option`)]
    .find((option) => option.value.toLocaleLowerCase("it") === raw.toLocaleLowerCase("it"));
  return match?.dataset.bggName || raw;
}

// Raccolte dinamiche: scegli alcuni titoli e copiali in una raccolta manuale.
function setupSmartListSelection(result, savedLists, refreshListIndex) {
  const toggle = result.querySelector("#selectListGames");
  const bar = result.querySelector("#listSelectionBar");
  if (!toggle || !bar) return;
  const rows = [...result.querySelectorAll(".saved-list-row[data-selectable='true']")];
  const count = bar.querySelector("#listSelectionCount");
  const target = bar.querySelector("#listSelectionTarget");
  const newField = bar.querySelector("#listSelectionNewField");
  const newName = bar.querySelector("#listSelectionNewName");
  const addButton = bar.querySelector("#listSelectionAdd");
  const selected = new Set();
  let busy = false;

  const sync = () => {
    rows.forEach((row) => {
      const checked = selected.has(row.dataset.gameId);
      row.classList.toggle("is-selected", checked);
      const box = row.querySelector(".saved-list-check");
      if (box) box.checked = checked;
    });
    count.textContent = `${selected.size} ${selected.size === 1 ? "selezionato" : "selezionati"}`;
    const creating = target.value === "__new";
    newField.hidden = !creating;
    addButton.disabled = busy || !selected.size || (creating && !newName.value.trim());
  };
  const setMode = (active) => {
    result.classList.toggle("is-selecting", active);
    toggle.setAttribute("aria-pressed", String(active));
    toggle.querySelector("span").textContent = active ? "Fine selezione" : "Seleziona";
    bar.hidden = !active;
    rows.forEach((row) => {
      row.querySelector(".saved-list-check")?.remove();
      if (!active) return;
      const box = document.createElement("input");
      box.type = "checkbox";
      box.className = "saved-list-check";
      box.setAttribute("aria-label", `Seleziona ${row.dataset.gameTitle || "gioco"}`);
      box.addEventListener("change", () => {
        if (box.checked) selected.add(row.dataset.gameId);
        else selected.delete(row.dataset.gameId);
        sync();
      });
      row.prepend(box);
    });
    if (!active) selected.clear();
    sync();
  };

  toggle.addEventListener("click", () => setMode(toggle.getAttribute("aria-pressed") !== "true"));
  // While selecting, a tap on the row toggles it instead of opening the game.
  rows.forEach((row) => {
    row.querySelector(".ranking-result-row")?.addEventListener("click", (event) => {
      if (!result.classList.contains("is-selecting")) return;
      event.preventDefault();
      event.stopPropagation();
      const id = row.dataset.gameId;
      if (selected.has(id)) selected.delete(id);
      else selected.add(id);
      sync();
    });
  });
  bar.querySelector("#listSelectAll").addEventListener("click", () => {
    rows.forEach((row) => selected.add(row.dataset.gameId));
    sync();
  });
  bar.querySelector("#listSelectNone").addEventListener("click", () => {
    selected.clear();
    sync();
  });
  target.addEventListener("change", () => {
    sync();
    if (target.value === "__new") newName.focus();
  });
  newName.addEventListener("input", sync);
  if (!savedLists.some((item) => item.kind === "manual")) target.value = "__new";

  bar.querySelector("#listSelectionForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (addButton.disabled) return;
    busy = true;
    sync();
    try {
      let listId = target.value;
      let listName = target.selectedOptions[0]?.textContent || "";
      if (listId === "__new") {
        listName = newName.value.trim();
        const created = await api("/api/lists", {
          method: "POST",
          headers: {"Content-Type": "application/json"},
          body: JSON.stringify({name: listName, kind: "manual", filters: {}}),
        });
        listId = created.id;
      }
      const outcome = await api(`/api/lists/${encodeURIComponent(listId)}/items`, {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({bgg_ids: [...selected].map(Number)}),
      });
      const added = Number(outcome.added || 0);
      const already = Number(outcome.already_present || 0);
      showToast(`${added} ${added === 1 ? "gioco aggiunto" : "giochi aggiunti"} a «${listName}»${already ? ` (${already} già presenti)` : ""}.`);
      busy = false;
      if (target.value === "__new") {
        // Rebuild the index so the new manual list appears, keeping this list open.
        await refreshListIndex();
        return;
      }
      setMode(false);
    } catch (error) {
      busy = false;
      sync();
      showToast(error.message, true);
    }
  });
}

async function renderLists() {
  document.title = "Raccolte · BoardGameCompanion";
  app.innerHTML = `
    <section class="page-header browse-header lists-header">
      <div>
        <h1>Raccolte</h1>
        <p class="muted catalog-page-summary">Crea raccolte manuali o dinamiche per organizzare i giochi secondo i tuoi criteri</p>
      </div>
    </section>
    <details class="list-builder-card" id="listBuilder">
      <summary class="list-builder-summary">${icon("plus")}<span id="listBuilderTitle">Nuova raccolta</span></summary>
      <form id="createGameListForm">
        <div class="list-builder-head">
          <label class="list-builder-name"><span>Nome</span><input id="gameListName" type="text" maxlength="60" required placeholder="Es. Brevi in due"></label>
          <div class="list-kind-switch" role="radiogroup" aria-label="Tipo di raccolta">
            <button type="button" class="list-kind-option is-active" data-list-kind="smart" role="radio" aria-checked="true" title="Si aggiorna da sola con i filtri">
              ${icon("bolt")}<strong>Dinamica</strong>
            </button>
            <button type="button" class="list-kind-option" data-list-kind="manual" role="radio" aria-checked="false" title="Scegli tu i titoli">
              ${icon("list")}<strong>Manuale</strong>
            </button>
          </div>
        </div>
        <div class="list-builder-filters" id="smartListFields">
          ${LIST_FILTER_GROUPS.map((group) => `
            <fieldset class="list-filter-group">
              <legend>${escapeHtml(group.title)}</legend>
              ${group.fields.map((field) => `<label><span>${escapeHtml(field.label)}</span>${listFieldControl(field)}</label>`).join("")}
            </fieldset>
          `).join("")}
          <datalist id="listCategoryOptions"></datalist>
          <datalist id="listMechanicOptions"></datalist>
        </div>
        <div class="list-builder-footer">
          <span class="list-builder-preview" id="listBuilderPreview" aria-live="polite"></span>
          <button class="button button-ghost" id="cancelListEdit" type="button" hidden>Annulla</button>
          <button class="button button-ghost" id="resetListFilters" type="button">Azzera filtri</button>
          <button class="button button-primary" id="submitGameList" type="submit">${icon("plus")}<span>Crea</span></button>
        </div>
      </form>
    </details>
    <section class="saved-lists-layout">
      <aside class="saved-lists-panel">
        <div class="section-heading"><h2>Le tue raccolte</h2><span id="savedListCount" class="muted"></span></div>
        <div id="savedLists">${skeletons()}</div>
      </aside>
      <div class="saved-list-results" id="savedListResults">
        <div class="empty"><strong>Seleziona una raccolta</strong><span>I giochi vengono calcolati sui dati attuali della ludoteca.</span></div>
      </div>
    </section>
  `;

  const form = document.querySelector("#createGameListForm");
  const fields = document.querySelector("#smartListFields");
  const preview = document.querySelector("#listBuilderPreview");
  const submitButton = document.querySelector("#submitGameList");
  const cancelEdit = document.querySelector("#cancelListEdit");
  let listKind = "smart";
  let editingList = null;
  let previewTimer;
  const setKind = (value) => {
    listKind = value;
    document.querySelectorAll("[data-list-kind]").forEach((button) => {
      const active = button.dataset.listKind === value;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-checked", String(active));
    });
    fields.hidden = value !== "smart";
    document.querySelector("#resetListFilters").hidden = value !== "smart";
    void updatePreview();
  };
  const updatePreview = async () => {
    if (listKind !== "smart") {
      preview.textContent = "Dopo averla creata, aggiungi i giochi dalla raccolta.";
      return;
    }
    const filters = readListFilters(fields);
    const params = new URLSearchParams({limit: "1"});
    Object.entries(filters).forEach(([key, value]) => params.set(key, String(value)));
    try {
      const result = await api(`/api/games?${params}`);
      preview.innerHTML = `<strong>${formatNumber(result.total || 0, 0)}</strong> giochi della ludoteca corrispondono · ${escapeHtml(smartListFilterSummary(filters))}`;
    } catch (_) {
      preview.textContent = smartListFilterSummary(filters);
    }
  };
  const stopEditing = () => {
    editingList = null;
    form.reset();
    cancelEdit.hidden = true;
    submitButton.innerHTML = `${icon("plus")}<span>Crea</span>`;
    document.querySelector("#listBuilderTitle").textContent = "Nuova raccolta";
    document.querySelector("#listBuilder").open = false;
    document.querySelectorAll("[data-list-kind]").forEach((button) => { button.disabled = false; });
    setKind("smart");
  };
  const startEditing = (list) => {
    editingList = list;
    form.reset();
    document.querySelector("#gameListName").value = list.name;
    setKind(list.kind);
    document.querySelectorAll("[data-list-kind]").forEach((button) => { button.disabled = true; });
    fields.querySelectorAll("[data-list-filter]").forEach((control) => {
      const value = list.filters?.[control.dataset.listFilter];
      if (value === undefined || value === null) return;
      const term = control.list && [...control.list.options].find((option) => option.dataset.bggName === value);
      control.value = term ? term.value : String(value);
    });
    cancelEdit.hidden = false;
    submitButton.innerHTML = `${icon("check")}<span>Salva</span>`;
    document.querySelector("#listBuilderTitle").textContent = `Modifica «${list.name}»`;
    document.querySelector("#listBuilder").open = true;
    void updatePreview();
    form.scrollIntoView({behavior: "smooth", block: "start"});
  };
  document.querySelectorAll("[data-list-kind]").forEach((button) => {
    button.addEventListener("click", () => setKind(button.dataset.listKind));
  });
  fields.querySelectorAll("[data-list-filter]").forEach((control) => {
    control.addEventListener(control.tagName === "SELECT" ? "change" : "input", () => {
      window.clearTimeout(previewTimer);
      previewTimer = window.setTimeout(() => void updatePreview(), 250);
    });
  });
  document.querySelector("#resetListFilters")?.addEventListener("click", () => {
    fields.querySelectorAll("[data-list-filter]").forEach((control) => { control.value = ""; });
    void updatePreview();
  });
  cancelEdit?.addEventListener("click", stopEditing);
  api("/api/catalog/facets?limit=100").then((facets) => {
    for (const [id, items] of [["#listCategoryOptions", facets.categories], ["#listMechanicOptions", facets.mechanics]]) {
      const target = document.querySelector(id);
      if (target) {
        target.innerHTML = (items || []).map((item) => `<option value="${escapeHtml(bggTermLabel(item.name))}" data-bgg-name="${escapeHtml(item.name)}"></option>`).join("");
      }
    }
  }).catch(() => null);
  void updatePreview();

  const refreshListIndex = async () => {
    const payload = await api("/api/lists");
    const target = document.querySelector("#savedLists");
    const count = document.querySelector("#savedListCount");
    const items = payload.items || [];
    count.textContent = `${items.length} ${items.length === 1 ? "raccolta" : "raccolte"}`;
    target.innerHTML = items.length
      ? items.map((item) => `
          <article class="saved-list-card" data-list-id="${escapeHtml(item.id)}">
            <button class="saved-list-open" type="button" data-open-list="${escapeHtml(item.id)}">
              <span class="saved-list-icon" aria-hidden="true">${icon(item.kind === "smart" ? "bolt" : "list")}</span>
              <span><strong>${escapeHtml(item.name)}</strong><small>${item.kind === "smart" ? escapeHtml(smartListFilterSummary(item.filters)) : "Raccolta manuale"}</small></span>
            </button>
            <button class="icon-button saved-list-delete" type="button" data-delete-list="${escapeHtml(item.id)}" aria-label="Elimina ${escapeHtml(item.name)}">×</button>
          </article>
        `).join("")
      : '<div class="empty"><span>Nessuna raccolta salvata: creane una qui sopra.</span></div>';

    const openList = async (listId) => {
      const result = document.querySelector("#savedListResults");
      result.innerHTML = skeletons();
      result.classList.remove("is-selecting");
      try {
        const resolved = await api(`/api/lists/${encodeURIComponent(listId)}/games?limit=250`);
        const list = resolved.list;
        const games = resolved.items || [];
        if (new URLSearchParams(window.location.search).get("focus") !== listId) {
          history.replaceState(history.state, "", `/lists?focus=${encodeURIComponent(listId)}`);
        }
        document.title = `${list.name} · Raccolte · BoardGameCompanion`;
        result.innerHTML = `
          <header class="saved-list-result-head">
            <div><p class="eyebrow">${list.kind === "smart" ? "Raccolta dinamica" : "Raccolta manuale"}</p><h2>${escapeHtml(list.name)}</h2><p class="muted">${list.kind === "smart" ? escapeHtml(smartListFilterSummary(list.filters)) : "Titoli scelti manualmente"}</p></div>
            <div class="saved-list-result-actions">
              <strong>${formatNumber(resolved.total || 0, 0)} giochi</strong>
              ${list.kind === "smart" && games.length ? `<button class="button button-ghost" type="button" id="selectListGames" aria-pressed="false">${icon("check")}<span>Seleziona</span></button>` : ""}
              <button class="button button-ghost" type="button" id="editOpenList">${icon("settings")}<span>${list.kind === "smart" ? "Modifica filtri" : "Rinomina"}</span></button>
            </div>
          </header>
          ${list.kind === "manual" ? `
            <div class="manual-list-add">
              <label><span>Aggiungi un gioco posseduto</span><input id="manualListSearch" type="search" placeholder="Cerca per titolo…" autocomplete="off" maxlength="60"></label>
              <div id="manualListSearchResults"></div>
            </div>
          ` : ""}
          ${list.kind === "smart" ? `
            <div class="list-selection-bar" id="listSelectionBar" hidden>
              <div class="list-selection-count">
                <strong id="listSelectionCount">0 selezionati</strong>
                <button class="list-selection-link" type="button" id="listSelectAll">Tutti</button>
                <button class="list-selection-link" type="button" id="listSelectNone">Nessuno</button>
              </div>
              <form class="list-selection-target" id="listSelectionForm">
                <label><span class="visually-hidden">Raccolta manuale di destinazione</span>
                  <select id="listSelectionTarget">
                    ${items.filter((item) => item.kind === "manual").map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}</option>`).join("")}
                    <option value="__new">Nuova raccolta manuale…</option>
                  </select>
                </label>
                <label class="list-selection-new" id="listSelectionNewField" hidden><span class="visually-hidden">Nome della nuova raccolta</span>
                  <input id="listSelectionNewName" type="text" maxlength="60" placeholder="Nome della raccolta">
                </label>
                <button class="button button-primary" type="submit" id="listSelectionAdd" disabled>${icon("plus")}<span>Aggiungi</span></button>
              </form>
            </div>
          ` : ""}
          <div class="ranking-list saved-list-rows">${games.length ? games.map((game) => `<div class="saved-list-row" data-game-id="${game.bgg_id}" data-game-title="${escapeHtml(game.title)}" data-selectable="${game.collection && !game.collection.own ? "false" : "true"}">${rankingGameRow({game, factors: []}, 0)}</div>`).join("") : '<div class="empty"><span>Nessun gioco corrisponde alla lista.</span></div>'}</div>
        `;
        if (list.kind === "smart") setupSmartListSelection(result, items, refreshListIndex);
        void ensureRankingGameplaySummaries(games.map((game) => ({game})));
        document.querySelector("#editOpenList")?.addEventListener("click", () => startEditing(list));
        document.querySelectorAll("[data-open-list]").forEach((button) => {
          button.closest(".saved-list-card")?.classList.toggle("is-open", button.dataset.openList === listId);
        });
        if (list.kind === "manual") {
          const input = document.querySelector("#manualListSearch");
          const searchTarget = document.querySelector("#manualListSearchResults");
          let timer;
          input?.addEventListener("input", () => {
            window.clearTimeout(timer);
            timer = window.setTimeout(async () => {
              const q = String(input.value || "").trim();
              if (!q) { searchTarget.innerHTML = ""; return; }
              try {
                const search = await api(`/api/games?q=${encodeURIComponent(q)}&owned=true&limit=6`);
                const candidates = search.items || [];
                searchTarget.innerHTML = candidates.map((game) => `
                  <button class="manual-list-search-item" type="button" data-add-bgg="${game.bgg_id}">
                    <strong>${escapeHtml(game.title)}</strong><small>${game.year_published || "—"}</small><span>${icon("plus")}</span>
                  </button>
                `).join("") || '<span class="muted">Nessun gioco trovato.</span>';
                searchTarget.querySelectorAll("[data-add-bgg]").forEach((button) => {
                  button.addEventListener("click", async () => {
                    await api(`/api/lists/${encodeURIComponent(listId)}/items/${button.dataset.addBgg}`, {method: "PUT"});
                    showToast("Gioco aggiunto alla lista.");
                    await openList(listId);
                  });
                });
              } catch (error) {
                searchTarget.innerHTML = `<span class="muted">${escapeHtml(error.message)}</span>`;
              }
            }, 180);
          });
          result.querySelectorAll(".saved-list-row").forEach((card) => {
            const bggId = card.dataset.gameId;
            const remove = document.createElement("button");
            remove.type = "button";
            remove.className = "manual-list-remove";
            remove.textContent = "×";
            remove.title = "Rimuovi dalla lista";
            card.classList.add("has-remove");
            remove.addEventListener("click", async () => {
              await api(`/api/lists/${encodeURIComponent(listId)}/items/${bggId}`, {method: "DELETE"});
              await openList(listId);
            });
            card.append(remove);
          });
        }
      } catch (error) {
        result.innerHTML = `<div class="empty">${escapeHtml(error.message)}</div>`;
      }
    };

    target.querySelectorAll("[data-open-list]").forEach((button) => {
      button.addEventListener("click", () => void openList(button.dataset.openList));
    });
    const focusedId = new URLSearchParams(window.location.search).get("focus");
    if (focusedId && items.some((item) => item.id === focusedId)) {
      await openList(focusedId);
    }
    target.querySelectorAll("[data-delete-list]").forEach((button) => {
      button.addEventListener("click", async () => {
        try {
          await api(`/api/lists/${encodeURIComponent(button.dataset.deleteList)}`, {method: "DELETE"});
          showToast("Lista eliminata.");
          await refreshListIndex();
        } catch (error) {
          showToast(error.message, true);
        }
      });
    });
  };

  form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const name = document.querySelector("#gameListName").value.trim();
    const filters = listKind === "smart" ? readListFilters(fields) : {};
    try {
      if (editingList) {
        const listId = editingList.id;
        await api(`/api/lists/${encodeURIComponent(listId)}`, {
          method: "PATCH",
          headers: {"Content-Type": "application/json"},
          body: JSON.stringify(editingList.kind === "smart" ? {name, filters} : {name}),
        });
        showToast("Raccolta aggiornata.");
        stopEditing();
        history.replaceState({}, "", `/lists?focus=${encodeURIComponent(listId)}`);
      } else {
        const created = await api("/api/lists", {
          method: "POST",
          headers: {"Content-Type": "application/json"},
          body: JSON.stringify({name, kind: listKind, filters}),
        });
        showToast("Raccolta creata.");
        stopEditing();
        if (created?.id) history.replaceState({}, "", `/lists?focus=${encodeURIComponent(created.id)}`);
      }
      await refreshListIndex();
    } catch (error) {
      showToast(error.message, true);
    }
  });

  try {
    await refreshListIndex();
  } catch (error) {
    document.querySelector("#savedLists").innerHTML = `<div class="empty">${escapeHtml(error.message)}</div>`;
  }
}

async function route() {
  catalogRequestController?.abort();
  exploreRequestController?.abort();
  rankingRequestController?.abort();
  bggCatalogRequestController?.abort();
  closeSidebar();
  updateShellNavigation();
  if (!/^\/updates\/?$/.test(window.location.pathname)) {
    clearUpdateRefresh();
  }
  if (/^\/reviews\/?$/.test(window.location.pathname)) {
    await renderReviews({reset: true});
    return;
  }
  if (/^\/updates\/?$/.test(window.location.pathname)) {
    await renderUpdates({reset: true});
    return;
  }
  if (/^\/discovery\/?$/.test(window.location.pathname)) {
    await renderDiscovery();
    return;
  }
  const referenceMatch = window.location.pathname.match(/^\/bgg\/(\d+)\/?$/);
  if (referenceMatch) {
    await renderReferenceDetail(Number(referenceMatch[1]));
    return;
  }
  if (/^\/bgg\/?$/.test(window.location.pathname)) {
    await renderBggCatalog();
    return;
  }
  if (/^\/rankings\/?$/.test(window.location.pathname)) {
    await renderRankings();
    return;
  }
  if (/^\/suggestions\/?$/.test(window.location.pathname)) {
    await renderSuggestions();
    return;
  }
  if (/^\/crowdfunding\/?$/.test(window.location.pathname)) {
    await renderCrowdfunding();
    return;
  }
  if (/^\/lists\/?$/.test(window.location.pathname)) {
    await renderLists();
    return;
  }
  if (/^\/wishlist\/?$/.test(window.location.pathname)) {
    await renderWishlist();
    return;
  }
  if (/^\/assistant\/?$/.test(window.location.pathname)) {
    await renderAssistant();
    return;
  }
  const playerMatch = window.location.pathname.match(/^\/plays\/players\/(\d+)\/?$/);
  if (playerMatch) {
    await renderPlayerProfile(Number(playerMatch[1]));
    return;
  }
  if (/^\/(?:plays|completed)\/?$/.test(window.location.pathname)) {
    await renderPlays();
    return;
  }
  if (/^\/play-next\/?$/.test(window.location.pathname) || /^\/new\/?$/.test(window.location.pathname)) {
    history.replaceState({}, "", "/");
  }
  if (/^\/explore\/?$/.test(window.location.pathname)) {
    await renderExplore();
    return;
  }
  if (/^\/categories\/?$/.test(window.location.pathname)) {
    await renderExplore("category");
    return;
  }
  if (/^\/mechanics\/?$/.test(window.location.pathname)) {
    await renderExplore("mechanic");
    return;
  }

  const match = window.location.pathname.match(/^\/games\/(\d+)\/?$/);
  if (match) {
    await renderDetail(Number(match[1]));
    return;
  }
  document.title = "BoardGameCompanion";
  await renderCatalog();
}

document.addEventListener("click", (event) => {
  const link = event.target.closest("a[data-nav]");
  if (!link) return;
  const url = new URL(link.href, window.location.origin);
  if (url.origin !== window.location.origin) return;
  event.preventDefault();
  if (settingsDialog?.open && link.closest("#settingsDialog")) settingsDialog.close();
  if (globalSearchDialog?.open) globalSearchDialog.close();
  if (notificationDialog?.open) notificationDialog.close();
  const origin = currentNavigationOrigin();
  const target = url.pathname + url.search;
  // Remember where the page was scrolled, so "back" lands on the same game.
  history.replaceState({...(history.state || {}), scrollY: window.scrollY}, "");
  history.pushState(target === origin.path ? {} : {from: origin}, "", target);
  closeSidebar();
  route();
  window.scrollTo({top: 0});
});

document.addEventListener("click", (event) => {
  const link = event.target.closest("a[data-history-back]");
  if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return;
  event.preventDefault();
  history.back();
});

if ("scrollRestoration" in history) history.scrollRestoration = "manual";
window.addEventListener("popstate", async () => {
  const scrollY = Number(history.state?.scrollY || 0);
  await route();
  if (!scrollY) {
    window.scrollTo({top: 0});
    return;
  }
  const restore = () => window.scrollTo({top: scrollY});
  restore();
  // Cards and summaries may still be growing the page: try again shortly.
  window.setTimeout(restore, 250);
  window.setTimeout(restore, 800);
});

sidebarToggle?.addEventListener("click", () => {
  setSidebarOpen(!document.body.classList.contains("sidebar-open"));
});
sidebarBackdrop?.addEventListener("click", closeSidebar);
window.addEventListener("resize", () => {
  if (window.innerWidth > 1040) closeSidebar();
});
document.addEventListener("keydown", (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    if (globalSearchBar?.offsetParent) globalSearchBar.focus();
    else openGlobalSearchDialog();
    return;
  }
  if (event.key === "Escape" && document.body.classList.contains("sidebar-open")) {
    closeSidebar();
  }
});

globalSearchForm?.addEventListener("submit", (event) => {
  event.preventDefault();
  const query = String(globalSearchBar?.value || "").trim();
  if (globalSearchInput) globalSearchInput.value = query;
  hideGlobalSearchPopover();
  openGlobalSearchDialog();
  void performGlobalSearch(query, globalSearchResults);
});
globalSearchBar?.addEventListener("input", () => {
  window.clearTimeout(globalSearchTimer);
  const query = String(globalSearchBar.value || "").trim();
  if (!query) {
    latestGlobalSearchQuery = "";
    hideGlobalSearchPopover();
    return;
  }
  globalSearchPopover.hidden = false;
  globalSearchTimer = window.setTimeout(() => void performGlobalSearch(query, globalSearchPopover), 160);
});
globalSearchBar?.addEventListener("focus", () => {
  if (globalSearchBar.value.trim() && globalSearchPopover?.childElementCount) globalSearchPopover.hidden = false;
});
globalSearchBar?.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    hideGlobalSearchPopover();
    globalSearchBar.blur();
  }
});
globalSearchPopover?.addEventListener("click", (event) => {
  if (event.target.closest("a")) hideGlobalSearchPopover();
});
document.addEventListener("pointerdown", (event) => {
  if (globalSearchForm && !globalSearchForm.contains(event.target)) hideGlobalSearchPopover();
});
mobileSearchButton?.addEventListener("click", openGlobalSearchDialog);
closeGlobalSearch?.addEventListener("click", closeGlobalSearchDialog);
bindDialogCancel(globalSearchDialog, closeGlobalSearchDialog);
globalSearchInput?.addEventListener("input", () => {
  window.clearTimeout(globalSearchTimer);
  const query = String(globalSearchInput.value || "").trim();
  globalSearchTimer = window.setTimeout(() => void performGlobalSearch(query, globalSearchResults), 160);
});
notificationButton?.addEventListener("click", () => void openNotificationCenter());
mobileNotificationButton?.addEventListener("click", () => void openNotificationCenter());
closeNotificationDialog?.addEventListener("click", () => closeDialog(notificationDialog));
bindDialogCancel(notificationDialog);
void refreshNotificationBadge();

document.querySelector("#startLibraryScan").addEventListener("click", startLibraryScan);
closeScanner.addEventListener("click", closeScannerDialog);
scannerDialog.addEventListener("cancel", (event) => {
  event.preventDefault();
  closeScannerDialog();
});
scannerDialog.addEventListener("close", () => {
  const imported = scannerImportCount;
  resetScanner();
  if (imported && window.location.pathname === "/") void refreshCatalog();
});
scannerForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!scannerBarcode.value.trim()) return;
  scannerDetectionLocked = true;
  stopScannerCamera();
  void lookupScannerBarcode();
});
toggleCamera.addEventListener("click", () => {
  void startScannerCamera();
});
scannerPhoto?.addEventListener("change", () => {
  const file = scannerPhoto.files?.[0];
  if (file) void decodeScannerPhoto(file);
});

documentForm.addEventListener("submit", (event) => {
  void saveDocumentUpload(event);
});
closeDocumentDialogButton.addEventListener("click", closeDocumentDialog);
cancelDocumentDialog.addEventListener("click", closeDocumentDialog);
documentDialog.addEventListener("cancel", (event) => {
  if (documentBusy) {
    event.preventDefault();
  }
});
documentDialog.addEventListener("close", resetDocumentDialog);
documentFile.addEventListener("change", () => {
  documentFileName.textContent = documentFile.files?.[0]?.name || "Nessun file selezionato";
});

settingsButton.addEventListener("click", () => {
  closeSidebar();
  void openSettingsDialog("general");
});
// Le due interfacce condividono dati e funzioni: cambiarla ridisegna solo la pagina aperta.
async function switchUi(enabled) {
  setNewUi(enabled);
  closeSidebar();
  await route();
  showToast(enabled
    ? "Nuova UI attiva su questo dispositivo."
    : "UI precedente attiva su questo dispositivo. Torni alla nuova dal menu.");
}
uiSwitchButton.addEventListener("click", () => void switchUi(!isNewUi()));
settingsClassicUi.addEventListener("change", () => void switchUi(!settingsClassicUi.checked));
settingsCollapseExpansions?.addEventListener("change", (event) => {
  state.collapseExpansions = Boolean(event.currentTarget.checked);
  state.expandedGameGroups.clear();
  state.offset = 0;
  window.localStorage.setItem("bgc.collapseExpansions", state.collapseExpansions ? "true" : "false");
  if (window.location.pathname === "/") {
    void refreshCatalog();
  }
});
settingsTabs.forEach((tab) => {
  tab.addEventListener("click", () => setSettingsTab(tab.dataset.settingsTab));
});

closeSettings.addEventListener("click", closeSettingsDialog);
cancelSettings.addEventListener("click", closeSettingsDialog);

settingsDialog.addEventListener("cancel", (event) => {
  if (settingsBusy) {
    event.preventDefault();
  }
});

settingsDialog.addEventListener("close", () => {
  settingsLoadInstance = null;
  for (const name of settingsLoadingFields.keys()) unlockSettingsFields(name);
  settingsForm.reset();
  settingsForm.querySelectorAll("[data-verification-status]").forEach((status) => { status.textContent = ""; });
  currentBggSettings = null;
  currentRagSettings = null;
  currentYoutubeSettings = null;
  currentCrowdfundingSettings = null;
});

settingsForm.addEventListener("submit", (event) => event.preventDefault());
sectionSaveButtons.forEach((button) => {
  button.addEventListener("click", () => void persistSettingsSection(button));
});
saveTestSettings.addEventListener("click", () => void verifySavedSettings("bgg"));

bggSyncSettingsNow.addEventListener("click", () => {
  void runManualBggSync();
});

document.querySelector("#catalogBggSync")?.addEventListener("click", () => {
  void runCatalogBggSync();
});

async function wakeLmstudioHost() {
  if (!lmstudioWakeButton || lmstudioWakeButton.disabled) return;
  lmstudioWakeButton.disabled = true;
  lmstudioWakeButton.classList.add("is-busy");
  try {
    const result = await api("/api/system/lmstudio/wake", {method: "POST"});
    showToast(
      result.already_ready
        ? "LM Studio è già raggiungibile."
        : "Segnale Wake-on-LAN inviato al PC di LM Studio.",
    );
  } catch (error) {
    showToast(error.message, true);
  } finally {
    lmstudioWakeButton.disabled = false;
    lmstudioWakeButton.classList.remove("is-busy");
  }
}

lmstudioWakeButton?.addEventListener("click", () => {
  void wakeLmstudioHost();
});

bggClearToken.addEventListener("change", () => {
  bggApplicationToken.disabled =
    bggClearToken.checked || Boolean(currentBggSettings?.overrides?.application_token);
  if (bggClearToken.checked) bggApplicationToken.value = "";
});

lmstudioClearApiKey.addEventListener("change", () => {
  lmstudioApiKey.disabled = lmstudioClearApiKey.checked;
  if (lmstudioClearApiKey.checked) lmstudioApiKey.value = "";
});

geminiClearApiKey.addEventListener("change", () => {
  geminiApiKey.disabled = geminiClearApiKey.checked;
  if (geminiClearApiKey.checked) geminiApiKey.value = "";
});

youtubeClearApiKey.addEventListener("change", () => {
  youtubeApiKey.disabled =
    youtubeClearApiKey.checked || Boolean(currentYoutubeSettings?.overrides?.api_key);
  if (youtubeClearApiKey.checked) youtubeApiKey.value = "";
});

apifyClearToken.addEventListener("change", () => {
  apifyToken.disabled =
    apifyClearToken.checked || Boolean(currentCrowdfundingSettings?.overrides?.apify_token);
  if (apifyClearToken.checked) apifyToken.value = "";
});

verifyApifyToken.addEventListener("click", () => {
  void verifySavedSettings("crowdfunding");
});

function openImportDialog() {
  closeSidebar();
  if (settingsDialog?.open) settingsDialog.close();
  resetImportDialog();
  importDialog.showModal();
}

importButton.addEventListener("click", openImportDialog);
cancelImport.addEventListener("click", closeImportDialog);
closeImport.addEventListener("click", closeImportDialog);

importDialog.addEventListener("cancel", (event) => {
  if (importInProgress) {
    event.preventDefault();
  }
});

importDialog.addEventListener("close", resetImportDialog);

csvFile.addEventListener("change", () => {
  fileName.textContent = csvFile.files?.[0]?.name || "Nessun file selezionato";
});

importForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const file = csvFile.files?.[0];
  if (!file || importInProgress) return;

  setImportBusy(true);
  importResult.hidden = true;

  try {
    const formData = new FormData();
    formData.append("file", file);
    const result = await api("/api/imports/bgg-csv", {method: "POST", body: formData});
    importResult.hidden = false;
    importResult.innerHTML = `
      <strong>Import completato.</strong><br>
      ${result.row_count} righe · ${result.created_count} nuovi ·
      ${result.updated_count} aggiornati · ${result.unchanged_count} invariati
    `;
    showToast("Collezione BGG aggiornata.");

    if (window.location.pathname === "/") {
      const stats = await api("/api/catalog/stats");
      renderStats(stats);
      state.offset = 0;
      await refreshCatalog();
    } else if (/^\/games\/\d+\/?$/.test(window.location.pathname)) {
      await route();
    }
  } catch (error) {
    importResult.hidden = false;
    importResult.textContent = error.message;
    showToast(error.message, true);
  } finally {
    setImportBusy(false);
  }
});

route();
