import {escapeHtml as esc} from "./ui-utils.js";
import {bggTermLabel} from "./bgg-terms.js";

function poster(stats, focus, playHours, playDate) {
  const {advanced: data, totals, games} = stats;
  const year = stats.start.slice(0, 4);
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext("2d");
  const gold = "#fbbf24", pale = "#f5f7fb", muted = "#b9c6df";
  function line(text, x, y, size, color = pale, width = 920) {
    ctx.fillStyle = color;
    ctx.font = `bold ${size}px system-ui`;
    while (ctx.measureText(String(text)).width > width && size > 26) ctx.font = `bold ${--size}px system-ui`;
    ctx.fillText(String(text), x, y, width);
  }
  ctx.fillStyle = "#101827";
  ctx.fillRect(0,0,1080,1350);
  line("BOARDGAMECOMPANION    /    WRAPPED",80,105,34,gold);
  line(year,68,295,210);
  // Dado a sei punti sulla copertina.
  ctx.fillStyle = gold;
  ctx.beginPath();
  ctx.roundRect(817,140,170,170,36);
  ctx.fill();
  ctx.fillStyle = "#101827";
  for (const x of [870,934]) for (const y of [180,225,270]) {
    ctx.beginPath(); ctx.arc(x,y,13,0,2*Math.PI); ctx.fill();
  }
  for (const [i,[num, label]] of [[totals.plays,totals.plays === 1 ? "partita" : "partite"],[playHours(totals.minutes),"al tavolo"],[totals.games,totals.games === 1 ? "gioco" : "giochi"],[data.new,data.new === 1 ? "debutto nel diario" : "debutti nel diario"]].entries()) {
    const x = 80 + (i%2)*480, y = 470 + Math.floor(i/2)*164;
    line(num,x,y,94,gold,425);
    line(label,x,y+48,34,muted);
  }
  line("IL PIÙ GIOCATO",80,814,30,muted);
  line(games[0].title,80,900,70);
  const mate = (focus ? stats.companions : stats.players)[0];
  const longest = Object.entries(data.days).sort((a,b) => b[1].minutes - a[1].minutes)[0];
  line(mate ? (focus ? "Compagno più frequente" : "Più presenze") + " · " + mate.name : `${totals.days} giornate di gioco`,80,985,39);
  if (longest[1].minutes) line(`Giornata più lunga · ${playDate(longest[0])} · ${playHours(longest[1].minutes)}`,80,1058,36);
  const max = Math.max(...stats.series.map(m => m.plays),1);
  stats.series.forEach((m,i) => {
    const h = Math.max(4,120*m.plays/max);
    ctx.fillStyle = m.plays ? gold : "#3e4a60";
    ctx.fillRect(80+i*78,1230-h,58,h);
    line("GFMAMGLASOND"[i],96+i*78,1280,27,muted);
  });
  const image = document.createElement("img");
  image.src = canvas.toDataURL("image/png");
  image.alt = `Wrapped ${year} · ${totals.plays} partite · ${playHours(totals.minutes)} · ${games[0].title}`;
  const download = document.createElement("a");
  download.className = "button button-primary";
  download.href = image.src;
  download.download = `Wrapped-${year}.png`;
  download.textContent = "Scarica PNG";
  const box = document.createElement("dialog");
  box.className = "dialog wrapped";
  box.setAttribute("aria-label", `Wrapped ${year}`);
  box.innerHTML = '<div class="dialog-head"><button class="button button-ghost">Chiudi</button></div>';
  box.firstChild.prepend(download);
  box.querySelector("button").onclick = () => box.close();
  box.onclose = () => box.remove();
  box.append(image);
  document.body.append(box);
  box.showModal();
}

function calendar(stats, playDate) {
  const days = stats.advanced.days;
  const start = new Date(stats.start + "T00:00:00Z");
  const offset = (start.getUTCDay()+6)%7;
  const cells = [];
  for (let d = start; d.toISOString().slice(0,10) <= stats.end; d.setUTCDate(d.getUTCDate()+1)) {
    const date = d.toISOString().slice(0,10);
    const n = days[date]?.plays || 0;
    const label = `${playDate(date)} · ${n} partite`;
    const style = cells.length ? "" : `style="grid-row:${offset+1}"`;
    cells.push(n ? `<button type="button" ${style} data-day="${date}" aria-label="${label}" title="${label}" data-level="${Math.min(n,4)}"></button>` : `<span ${style}></span>`);
  }
  return `<h3>Calendario · ${stats.start.slice(0,4)}</h3>
    <div class="year-grid">${cells.join("")}</div><output data-day-info>Da sinistra a destra, una settimana per colonna. Più chiaro indica più partite.</output>`;
}

export function mountInsights(root, stats, {focus, playHours, playDate, showYear}) {
  const data = stats.advanced;
  if (!data) return;
  const annual = stats.period === "year";
  root.innerHTML = `<div class="evening-row"><button class="button button-ghost" data-wrapped>${annual ? "Wrapped " + stats.start.slice(0,4) : "Vai all’anno e al Wrapped"}</button></div>`;
  const wrapped = root.querySelector("[data-wrapped]");
  wrapped.onclick = annual ? () => poster(stats,focus,playHours,playDate) : showYear;
  if (!stats.games.length) {
    wrapped.disabled = annual;
    return;
  }
  const terms = list => list.map(([name,n]) => `${esc(bggTermLabel(name))} (${n})`).join(" · ");
  const all = stats.period === "all" && !focus;
  const details = document.createElement("details");
  details.className = "play-stats-block advanced-stats";
  details.innerHTML = `<summary>Statistiche avanzate</summary>
    <p>${data.new} ${data.new === 1 ? "gioco" : "giochi"} alla prima comparsa nel diario${focus ? " del giocatore" : ""}.
    ${data.owned ? `Hai giocato ${data.played_owned} ${data.played_owned === 1 ? "gioco" : "giochi"} base su ${data.owned} della ludoteca attuale (${Math.round(100*data.played_owned/data.owned)}%).` : ""}</p>
    ${annual ? calendar(stats, playDate) : ""}
    ${data.categories.length ? `<h3>Generi per partite</h3><p>${terms(data.categories)}</p>` : ""}
    ${data.mechanics.length ? `<h3>Meccaniche per partite</h3><p>${terms(data.mechanics)}</p>` : ""}
    <h3>Tempi e punteggi</h3>
    <select aria-label="Gioco da analizzare">${stats.games.map(g => `<option value="${g.bgg_id}">${esc(g.title)}</option>`).join("")}</select>
    <div data-game-stats></div>
    <label class="evening-row">Prezzo pagato (€) <input aria-label="Prezzo pagato" min="0" step="0.01" type="number" placeholder="Facoltativo"></label>
    <output data-cost></output>
    <p class="muted">Il prezzo resta solo qui. Il calcolo usa le partite e il tempo registrati ${all ? "nell’intero diario" : "con i filtri attivi"}. Le sessioni dividono i minuti tra i round.</p>
    ${data.rivals.length ? `<h3>Duelli più equilibrati</h3>${data.rivals.map(r => `<p>${esc(r.a)} · ${r.left} a ${r.right} · ${esc(r.b)}</p>`).join("")}` : ""}
    ${data.streaks.some(s => s.wins || s.losses) ? `<h3>Serie consecutive più lunghe</h3>
      ${data.streaks.filter(s => s.wins || s.losses).map(s => `<p>${esc(s.name)} · Vittorie ${s.wins} · Sconfitte ${s.losses}</p>`).join("")}` : ""}`;
  root.append(details);
  const select = details.querySelector("select");
  const input = details.querySelector("input");
  const cost = details.querySelector("[data-cost]");
  const prices = new Map();
  function compute() {
    prices.set(select.value, input.value);
    const g = stats.games.find(g => g.bgg_id === Number(select.value));
    const euro = n => n.toLocaleString("it-IT", {style:"currency",currency:"EUR"});
    cost.textContent = input.value && input.checkValidity()
      ? `${euro(input.value/g.plays)} a partita` + (g.minutes ? ` · ${euro(input.value*60/g.minutes)} all’ora` : "") : "";
  }
  select.onchange = () => {
    const t = data.timing[select.value];
    const records = data.records.filter(r => r.bgg_id === Number(select.value));
    const box = t && [...new Set([t.minimum,t.maximum].filter(Boolean))].join("–");
    details.querySelector("[data-game-stats]").innerHTML = `
      <p>${t ? `Media ${t.average} min su ${t.samples} partite${box ? " · Scatola " + box + " min" : ""}` : "Durata non registrata"}</p>
      ${records.length ? `<strong>Punteggi numerici · primo → ultimo</strong>${records.map(r => `<p>${esc(r.name)} · ${r.first} → ${r.last} · massimo ${r.high}</p>`).join("")}` : ""}`;
    input.value = prices.get(select.value) || "";
    compute();
  };
  input.oninput = compute;
  select.onchange();
  details.querySelectorAll("[data-day]").forEach(b => b.onclick = () => {
    details.querySelector("[data-day-info]").textContent = b.title + " · " + playHours(data.days[b.dataset.day].minutes);
  });
}
