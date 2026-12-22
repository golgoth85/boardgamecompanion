const catalogPageSizeValues = new Set(["20", "50", "100", "250", "all"]);
const storedCatalogPageSize = window.localStorage.getItem("bgc.catalogPageSize") || "50";

export const CATALOG_ALL_LIMIT = 5000;
export {catalogPageSizeValues};

export const initialCatalogPageSize = catalogPageSizeValues.has(storedCatalogPageSize)
  ? storedCatalogPageSize
  : "50";

const storedCatalogColumns = Number(window.localStorage.getItem("bgc.catalogColumns"));
export const initialCatalogColumns = [3, 4, 5].includes(storedCatalogColumns)
  ? storedCatalogColumns
  : 5;

const storedCoverSize = Number(window.localStorage.getItem("bgc.coverSize"));
export const COVER_SIZE = Object.freeze({min: 130, max: 290, step: 10});
export const initialCoverSize = storedCoverSize >= COVER_SIZE.min && storedCoverSize <= COVER_SIZE.max
  ? storedCoverSize
  : 190;

export const state = {
  q: "",
  itemType: "",
  owned: "true",
  sort: "title",
  pageSize: initialCatalogPageSize,
  limit: initialCatalogPageSize === "all"
    ? CATALOG_ALL_LIMIT
    : Number(initialCatalogPageSize),
  offset: 0,
  total: 0,
  catalogView: window.localStorage.getItem("bgc.catalogView") === "list"
    ? "list"
    : "cards",
  collapseExpansions: window.localStorage.getItem("bgc.collapseExpansions") !== "false",
  expandedGameGroups: new Set(),
  cardsPerRow: initialCatalogColumns,
  coverSize: initialCoverSize,
  supportsPlayers: "",
  idealPlayers: "",
  playerAge: "",
  weight: "",
  maxMinutes: "",
  minRating: "",
  language: "",
  played: "",
  category: "",
  mechanic: "",
};

const storedExploreSource = window.localStorage.getItem("bgc.exploreSource");

export const exploreState = {
  activeTab: "category",
  // "library", "catalog" or "both": the two source boxes in the header.
  source: ["library", "catalog", "both"].includes(storedExploreSource) ? storedExploreSource : "library",
  categories: new Set(),
  mechanics: new Set(),
  categoryGroups: new Set(),
  mechanicGroups: new Set(),
  openGroup: {category: "", mechanic: ""},
  showAllMembers: false,
  facetQuery: "",
  supportsPlayers: "",
  idealPlayers: "",
  playerAge: "",
  weight: "",
  maxMinutes: "",
  minRating: "",
  language: "",
  expandedResults: false,
};

const storedRankingSource = window.localStorage.getItem("bgc.rankingSource");

export const rankingState = {
  mode: "overall",
  // "library", "catalog" or "both", as in Esplora.
  source: ["library", "catalog", "both"].includes(storedRankingSource) ? storedRankingSource : "library",
  category: "",
  mechanic: "",
  categoryGroups: new Set(),
  mechanicGroups: new Set(),
  idealPlayers: "",
  maxMinutes: "",
  weight: "",
  language: "",
  expanded: false,
};

export const catalogColumnSorts = Object.freeze({
  title: ["title", "title_desc"],
  players: ["players_asc", "players_desc"],
  age: ["age_asc", "age_desc"],
  duration: ["duration_asc", "duration_desc"],
  weight: ["weight_desc", "weight_asc"],
  rating: ["rating_desc", "rating_asc"],
  added: ["added_desc", "added_asc"],
});
