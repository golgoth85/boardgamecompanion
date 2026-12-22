// Aspetto dell'interfaccia su questo dispositivo: «nuova» (predefinita) o «classica», cioè la UI precedente.
// index.html applica la scelta prima del primo disegno; qui la si legge e la si cambia.
const STORAGE_KEY = "bgc.ui";

export function isNewUi() {
  return document.documentElement.dataset.ui !== "classica";
}

export function setNewUi(enabled) {
  const mode = enabled ? "nuova" : "classica";
  document.documentElement.dataset.ui = mode;
  try {
    window.localStorage.setItem(STORAGE_KEY, mode);
  } catch (_) {
    // Senza localStorage la scelta vale fino alla chiusura della pagina.
  }
}
