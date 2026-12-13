import {api} from "./api-client.js";
import {escapeHtml as esc} from "./ui-utils.js";

function read(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}

export function openTable(game, names, count, tools) {
  const id = game.bgg_id;
  const key = `bgc.table.${id}`;
  const savedDraft = read(key);
  const draft = savedDraft || {
    players: names.map(name => ({name, score: ""})), elapsed: 0, since: null,
    guests: Math.max(0, count - names.length), first: "",
  };
  const dialog = document.createElement("dialog");
  dialog.className = "dialog table-dialog";
  dialog.setAttribute("aria-labelledby", "tableTitle");
  dialog.innerHTML = `
    <div class="dialog-head">
      <div><span class="eyebrow">Al tavolo</span><h2 id="tableTitle">${esc(game.title)}</h2></div>
      <button class="icon-button" data-close aria-label="Chiudi tavolo">×</button>
    </div>
    <div class="evening-row"><output data-clock></output>
      <button class="button button-primary" data-time></button>
      <button class="button button-ghost" data-finish>Termina partita</button>
    </div>
    <p class="muted" data-info>Chiudendo ritrovi il tavolo in questo browser. Il tempo continua finché non lo metti in pausa.</p>
    <div class="evening-row" data-people></div>
    <form class="evening-row" data-add>
      <input maxlength="60" aria-label="Nome ospite" placeholder="Nome ospite" required>
      <button class="button button-ghost">Aggiungi</button>
    </form>
    <div data-scores></div>
    <label class="evening-row">Altri senza nome <input type="number" min="0" max="99" data-guests value="${esc(draft.guests)}"></label>
    <div class="evening-row"><button class="button button-ghost" data-roll>Estrai primo giocatore</button>
      <strong data-first aria-live="polite"></strong></div>
    <hr>
    <div class="evening-row"><h3>Scheda rapida</h3><span data-book></span></div>
    <p class="muted">Scegli una voce per interrogare i documenti del gioco. Le risposte con fonti restano in questo browser.</p>
    <div class="evening-row" data-shortcuts></div>
    <form class="evening-row" data-ask><input required maxlength="500" aria-label="Domanda sul regolamento" placeholder="Un dubbio sulle regole?">
      <button class="button button-ghost">Chiedi</button></form>
    <div data-answer aria-live="polite"></div>
    <button class="play-inline-action" data-reset>Scarta tavolo</button>`;
  document.body.append(dialog);
  const el = selector => dialog.querySelector(selector);
  if (savedDraft) el("[data-info]").textContent = "Tavolo ripreso da questo browser. Controlla i partecipanti prima di continuare.";
  function store(k = key, value = draft) {
    try { localStorage.setItem(k, JSON.stringify(value)); }
    catch { el("[data-info]").textContent = "Memoria locale non disponibile. Mantieni aperto il tavolo."; }
  }
  const elapsed = () => draft.elapsed + (draft.since ? Math.max(0, Date.now() - draft.since) : 0);
  function tick() {
    const s = Math.floor(elapsed() / 1000);
    el("[data-clock]").textContent = [Math.floor(s/3600), Math.floor(s/60)%60, s%60]
      .map(x => String(x).padStart(2, "0")).join(":");
    el("[data-time]").textContent = draft.since ? "Pausa" : draft.elapsed ? "Riprendi" : "Avvia";
  }
  function toggle() {
    draft.elapsed = elapsed();
    draft.since = draft.since ? null : Date.now();
    tick();
    store();
  }
  tick();
  const interval = setInterval(tick, 1000);
  dialog.onclose = () => { clearInterval(interval); dialog.remove(); };
  el("[data-close]").onclick = () => dialog.close();
  el("[data-time]").onclick = toggle;
  function clearDraft() {
    try { localStorage.removeItem(key); } catch {}
    dialog.close();
  }
  el("[data-reset]").onclick = () => {
    if (confirm("Scartare tempo e punteggi di questa partita?")) clearDraft();
  };
  const size = () => draft.players.length + draft.guests;
  const guestInput = el("[data-guests]");
  let profiles = [];
  let lastCount = size();
  function add(name) {
    const profile = profiles.find(p => [p.name, ...(p.aliases || [])].some(alias => alias.toLowerCase() === name.toLowerCase()));
    if (profile) name = profile.name;
    if (!name || draft.players.length >= 20 || draft.players.some(p => p.name.toLowerCase() === name.toLowerCase())) return;
    if (draft.guests) draft.guests--;
    draft.players.push({name, score: ""});
    draft.first = "";
    store();
    render();
  }
  function render() {
    el("[data-people]").replaceChildren();
    profiles.forEach(p => {
      if (draft.players.some(player => player.name === p.name)) return;
      const button = document.createElement("button");
      button.className = "button button-ghost";
      button.textContent = "+ " + p.name;
      button.disabled = draft.players.length >= 20;
      button.onclick = () => add(p.name);
      el("[data-people]").append(button);
    });
    el("[data-first]").textContent = draft.first;
    if (lastCount !== size()) el("[data-answer]").replaceChildren();
    lastCount = size();
    guestInput.value = draft.guests;
    guestInput.max = 99 - draft.players.length;
    el("[data-roll]").disabled = !size();
    el("[data-scores]").innerHTML = draft.players.map(p => `
      <div class="score-line"><strong>${esc(p.name)}</strong>
        <button aria-label="Togli punto a ${esc(p.name)}">−</button>
        <input aria-label="Punti di ${esc(p.name)}" type="number" step="any" placeholder="0" value="${esc(p.score)}">
        <button aria-label="Aggiungi punto a ${esc(p.name)}">+</button>
        <button aria-label="Rimuovi ${esc(p.name)}">×</button>
      </div>`).join("");
    dialog.querySelectorAll(".score-line").forEach((row, i) => {
      const field = row.querySelector("input");
      const [minus, plus, remove] = row.querySelectorAll("button");
      field.oninput = () => { draft.players[i].score = field.value; store(); };
      for (const [button, step] of [[minus,-1],[plus,1]]) {
        button.onclick = () => { field.value = Math.round((Number(field.value)+step)*100)/100; field.oninput(); };
      }
      remove.onclick = () => { draft.players.splice(i,1); draft.first = ""; store(); render(); };
    });
  }
  guestInput.onchange = () => {
    draft.guests = guestInput.checkValidity() ? Number(guestInput.value) : draft.guests;
    draft.first = "";
    store();
    render();
  };
  el("[data-add]").onsubmit = e => {
    e.preventDefault();
    const input = e.target.querySelector("input");
    add(input.value.trim());
    input.value = "";
  };
  el("[data-roll]").onclick = () => {
    const i = Math.floor(Math.random()*size());
    draft.first = draft.players[i]?.name || `Ospite ${i - draft.players.length + 1}`;
    el("[data-first]").textContent = draft.first;
    store();
  };
  el("[data-finish]").onclick = async () => {
    if (draft.since) toggle();
    store();
    const duration = draft.elapsed ? Math.max(1, Math.round(draft.elapsed/60000)) : null;
    await tools.openPlayDialog({bggId: id, title: game.title, players: draft.players, duration, count: size(),
      onSaved: () => { clearDraft(); return tools.onSaved(); }});
  };
  render();
  dialog.showModal();
  tools.loadPlayerProfiles().then(items => { profiles = items; render(); }).catch(() => {});
  setupGuide(dialog, id, size, tools, store);
}

async function setupGuide(dialog, id, size, tools, store) {
  const answer = dialog.querySelector("[data-answer]");
  const shortcuts = dialog.querySelector("[data-shortcuts]");
  const ask = dialog.querySelector("[data-ask]");
  let version;
  let busy = false;
  function display(payload, cacheKey) {
    const conflict = tools.ragConflictMarkup(payload.conflicts);
    if (payload.status !== "answer" || !payload.citations?.length) {
      answer.innerHTML = conflict + `<p>${esc(tools.ragReasonText(payload.reason))}</p>`;
      return;
    }
    const refs = new Map(payload.citations.map(c => [c.index, c]));
    answer.innerHTML = conflict + payload.claims.map(claim => `<p>${esc(claim.text)} ${claim.citations.map(index => {
      const c = refs.get(index);
      if (!c?.document?.id || !c.page?.number) return "";
      return `<a target="_blank" rel="noopener noreferrer" href="/api/documents/${encodeURIComponent(c.document.id)}/file#page=${Number(c.page.number)}">${esc(c.document.filename || c.document.title || "PDF")} · p. ${Number(c.page.number)}</a>`;
    }).join(" ")}</p>`).join("");
    if (cacheKey) {
      answer.insertAdjacentHTML("beforeend", `<label class="settings-field">Correzione personale<textarea maxlength="1500" placeholder="Resta separata dal testo citato"></textarea></label>`);
      const note = answer.querySelector("textarea");
      note.value = read(cacheKey + ".note") || "";
      note.oninput = () => store(cacheKey + ".note", note.value);
    }
  }
  async function query(text, section = "", refresh = false) {
    if (busy || !text) return;
    const participants = size();
    const cacheKey = section && version ? `bgc.guide.${id}.${section}.${section === "Preparazione" ? size() : 0}` : "";
    const saved = cacheKey && read(cacheKey);
    busy = true;
    answer.textContent = "Cerco nei documenti…";
    try {
      const cached = !refresh && saved?.version === version && Boolean(version);
      const payload = cached ? saved.payload : await api(`/api/games/${id}/answer`, {
        method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({query: text}),
      });
      if (!dialog.open || size() !== participants) return;
      display(payload, cacheKey);
      if (cacheKey && payload.status === "answer" && payload.citations?.length) {
        if (!cached) store(cacheKey, {version, payload});
        const redo = document.createElement("button");
        redo.className = "play-inline-action";
        redo.textContent = "Rigenera dai documenti";
        redo.onclick = () => query(text, section, true);
        answer.append(redo);
      }
    } catch (error) {
      answer.textContent = "Risposta non disponibile. " + error.message;
    } finally { busy = false; }
  }
  ask.onsubmit = e => { e.preventDefault(); query(ask.querySelector("input").value.trim()); };
  try {
    const {items} = await api(`/api/games/${id}/documents`);
    version = items.map(d => [d.id,d.sha256,d.updated_at].join(":")).sort().join(",");
    const books = items.filter(d => d.document_type === "rulebook");
    const book = books.find(d => d.source?.official && /^it/i.test(d.language)) || books.find(d => d.source?.official) || books[0];
    if (book) dialog.querySelector("[data-book]").innerHTML = `<a target="_blank" rel="noopener noreferrer" href="/api/documents/${encodeURIComponent(book.id)}/file">Apri regolamento</a>`;
    if (!items.length) { answer.textContent = "Aggiungi un documento dalla scheda del gioco."; ask.hidden = true; return; }
  } catch { answer.textContent = "Elenco documenti non disponibile."; }
  for (const [label, prompt] of [
    ["Preparazione", () => `Come si prepara il gioco${size() ? " in " + size() + " giocatori" : ""}? Includi componenti e primo giocatore.`],
    ["Turno", () => "Qual è la sequenza del turno e quali azioni si possono fare?"],
    ["Eccezioni", () => "Quali eccezioni alle regole del turno e di fine partita indica il regolamento?"],
  ]) {
    const button = document.createElement("button");
    button.className = "button button-ghost";
    button.textContent = label;
    button.onclick = () => query(prompt(), label);
    shortcuts.append(button);
  }
}
