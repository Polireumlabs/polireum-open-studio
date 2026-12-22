// Polireum Open Studio - page logic. MIT License.
// The API key stays in the variable below for as long as this page is open. It is never stored.
let apiKey = "";
let kind = "image";
let models = [];
let quote = null;     // { id, cents, credits, signature } for the options currently on screen
let pending = null;   // a job request whose answer was lost: re-sent only when you press Retry
let busy = false;
let submitting = false;
let revision = 0;
const jobs = [];      // { kind, id, model, status, cents, urls, error }

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...children);
  return n;
};
const credits = (cents) => `${(cents * 2).toLocaleString("en-US")} credits ($${(cents / 100).toFixed(2)})`;

async function api(method, path, body, idempotencyKey, requestKey = apiKey) {
  const headers = { "x-open-studio": "1" };
  if (requestKey) headers["x-polireum-key"] = requestKey;
  if (body) headers["content-type"] = "application/json";
  if (idempotencyKey) headers["idempotency-key"] = idempotencyKey;
  const res = await fetch("/api" + path, { method, headers, body: body ? JSON.stringify(body) : undefined, cache: "no-store" });
  let data = null;
  try { data = await res.json(); } catch { /* handled below */ }
  if (!res.ok || !data) throw Object.assign(new Error(data?.error?.message ?? `The request failed (${res.status}).`), { status: res.status });
  return data;
}
function say(text) {
  $("message").textContent = text;
  $("message").hidden = !text;
}

// ---- Models and options, taken from GET /v1/models ----
const usable = (m) => m.modality === kind && (kind !== "video" || (m.modes ?? []).includes("text-to-video"));
const current = () => models.find((m) => m.id === $("model").value);
function select(id, label, values, show = (v) => v) {
  const s = el("select", { id });
  for (const v of values) s.append(el("option", { value: String(v), textContent: show(v) }));
  s.addEventListener("change", clearQuote);
  return el("label", {}, label, s);
}
function check(id, label, checked) {
  const c = el("input", { id, type: "checkbox", checked });
  c.addEventListener("change", clearQuote);
  return el("label", { className: "check" }, c, label);
}
function renderModels() {
  const list = models.filter(usable);
  $("model").replaceChildren(...list.map((m) => el("option", { value: m.id, disabled: !m.available, textContent: m.name + (m.available ? "" : " (not open yet)") })));
  const first = list.find((m) => m.available);
  if (first) $("model").value = first.id;
  renderOptions();
}
function renderOptions() {
  const m = current(), box = $("options");
  box.replaceChildren();
  clearQuote();
  $("prompt-label").textContent = m?.voices ? "Text to speak" : kind === "audio" ? "Describe the music" : "Prompt";
  $("model-note").textContent = !m ? "No model of this kind is listed." : !m.available ? "This model is not open yet." : (m.note ?? "");
  if (!m) return;
  const rates = (m.pricing?.rates ?? []).map((r) => String(r.option));
  if (kind === "image") {
    box.append(select("resolution", "Size", rates.filter((r) => /^\d+k$/i.test(r)).map((r) => r.toLowerCase()), (v) => v.toUpperCase()));
    box.append(select("ratio", "Shape", m.aspect_ratios ?? ["1:1"]));
  } else if (kind === "video") {
    box.append(select("resolution", "Quality", m.resolutions ?? []));
    box.append(select("duration", "Length", m.durations_seconds ?? [], (v) => v + " seconds"));
    box.append(select("ratio", "Shape", m.aspect_ratios ?? ["16:9"]));
    if (m.audio === "included") box.append(check("sound", "Include sound", true));
  } else if (m.voices) box.append(select("voice", "Voice", m.voices));
  else box.append(check("instrumental", "Instrumental (no vocals)", false));
}
function options() {
  const m = current();
  if (!m) return null;
  const v = (id) => $(id)?.value;
  if (kind === "image") return { model: m.id, resolution: v("resolution"), aspect_ratio: v("ratio") };
  if (kind === "video") return { model: m.id, mode: "text-to-video", duration: Number(v("duration")), resolution: v("resolution"), aspect_ratio: v("ratio"), ...($("sound") ? { audio: $("sound").checked } : {}) };
  return m.voices ? { model: m.id, voice: v("voice"), text: $("prompt").value.trim() } : { model: m.id, instrumental: $("instrumental").checked };
}

// ---- Price first, then explicit approval ----
function clearQuote() {
  revision++;
  quote = null;
  $("price").textContent = "Press Get price to see the exact cost. Getting a price is free.";
  refresh();
}
const signature = () => JSON.stringify([kind, options(), $("prompt").value.trim()]);
const matches = (snapshot) => snapshot.revision === revision && snapshot.apiKey === apiKey && snapshot.signature === signature();
function refresh() {
  const m = current();
  const locked = submitting || !!pending;
  document.querySelectorAll("#key, #prompt, #model, #options input, #options select, [data-kind], #check").forEach((control) => { control.disabled = locked; });
  $("quote").disabled = busy || !!pending || !m?.available;
  $("approve").disabled = busy || (!pending && !quote);
  $("approve").textContent = pending ? "Retry same request" : quote ? `Approve and generate - ${credits(quote.cents)}` : "Approve and generate";
}
async function getPrice() {
  if (busy || pending) return;
  clearQuote();
  const opts = options(), prompt = $("prompt").value.trim();
  if (!apiKey) return say("Enter your Polireum API key first.");
  if (!opts || !prompt) return say("Write a prompt first.");
  const snapshot = { revision, signature: signature(), apiKey };
  busy = true; say(""); refresh();
  try {
    const q = await api("POST", `/${kind}/quotes`, opts, undefined, snapshot.apiKey);
    if (!matches(snapshot)) return say("Your choices changed. Get a new price before approving.");
    const cents = q?.total?.amount_cents;
    if (typeof q?.id !== "string" || !Number.isInteger(cents) || cents <= 0) throw new Error("The price could not be read. Nothing was charged.");
    if (q.generation_open === false) throw new Error("Generation is not open for this model yet. Nothing was charged.");
    quote = { id: q.id, cents, kind, model: opts.model, prompt, ...snapshot };
    $("price").replaceChildren("This will cost ", el("strong", { textContent: credits(cents) }), " if the job succeeds. Failed jobs are not charged. Nothing is charged until you approve.");
  } catch (e) { if (matches(snapshot)) say(e.message); }
  finally { busy = false; refresh(); }
}
async function approve() {
  if (busy || (!pending && !quote)) return;
  if (!matches(pending ?? quote)) {
    if (!pending) clearQuote();
    return say(pending ? "Restore the original choices and key before retrying the same request." : "Your choices changed. Get a new price before approving.");
  }
  // The key is created once per approval. A retry re-sends exactly the same request and key, so it can never start a second job.
  const request = pending ?? { kind: quote.kind, model: quote.model, key: crypto.randomUUID(), revision: quote.revision, signature: quote.signature, apiKey: quote.apiKey, body: { quote_id: quote.id, max_spend_cents: quote.cents, prompt: quote.prompt } };
  busy = true; submitting = true; say(""); refresh();
  try {
    const job = await api("POST", `/${request.kind}/jobs`, request.body, request.key, request.apiKey);
    pending = null; quote = null;
    track(request.kind, job);
    $("price").textContent = "Job started. Press Get price for the next one.";
  } catch (e) {
    if (e.status && e.status < 500 && e.status !== 408 && e.status !== 429) { pending = null; quote = null; say(e.message + " Get a new price to try again."); }
    else { pending = request; say((e.message || "The answer was lost.") + " Press Retry same request: it uses the same job key, so you are not charged twice."); }
  }
  busy = false; submitting = false; refresh();
}

// ---- Jobs: status checks are free ----
function track(k, j) {
  const urls = j.status === "succeeded" ? (j.audio?.variations ?? [j.image?.url ?? j.video?.url ?? j.audio?.url]).filter((u) => typeof u === "string" && u.startsWith("https://")) : [];
  const row = { kind: k, id: j.id, model: j.model, status: j.status, cents: j.charged_cents || j.held_cents || j.amount_cents || 0, charged: j.charged_cents > 0, urls, error: j.error?.message ?? "" };
  const at = jobs.findIndex((x) => x.id === j.id);
  if (at >= 0) jobs[at] = row; else jobs.unshift(row);
  renderJobs();
}
const waiting = (j) => j.status === "queued" || j.status === "processing";
async function poll(j) {
  try { track(j.kind, await api("GET", `/${j.kind}/jobs/${j.id}`)); } catch { /* the next check tries again */ }
}
setInterval(() => { if (!document.hidden) jobs.filter(waiting).forEach(poll); }, 5000);
function renderJobs() {
  $("no-jobs").hidden = jobs.length > 0;
  $("jobs").replaceChildren(...jobs.map((j) => {
    const li = el("li", {}, el("div", { className: "meta" }, el("span", { textContent: `${j.model} - ${j.status}` }), el("span", { textContent: `${credits(j.cents)} ${j.charged ? "charged" : waiting(j) ? "on hold" : j.status === "failed" ? "not charged" : ""}` })));
    j.urls.forEach((u, i) => {
      if (j.kind === "image") li.append(el("img", { src: u, alt: "Result", referrerPolicy: "no-referrer", loading: "lazy" }));
      else if (j.kind === "video") li.append(el("video", { src: u, controls: true, playsInline: true, preload: "metadata" }));
      else li.append(el("audio", { src: u, controls: true, preload: "none" }));
      li.append(el("a", { href: u, target: "_blank", rel: "noopener noreferrer", textContent: j.urls.length > 1 ? `Open file ${i + 1}` : "Open or save the file" }));
    });
    if (j.error) li.append(el("span", { className: "small", textContent: j.error }));
    if (waiting(j)) li.append(el("button", { type: "button", textContent: "Check now", onclick: () => poll(j) }));
    return li;
  }));
}

// ---- Wiring ----
$("key").addEventListener("input", (e) => {
  if (submitting || pending) { e.target.value = apiKey; return; }
  apiKey = e.target.value.trim(); clearQuote();
});
$("check").addEventListener("click", async () => {
  if (!apiKey) return say("Enter your Polireum API key first.");
  try {
    const a = await api("GET", "/account");
    say("");
    $("balance").textContent = `Available: ${credits(a.balance.available_cents)}${a.livemode === false ? " (test mode)" : ""}. Add credits in your Polireum dashboard.`;
  } catch (e) { say(e.message); }
});
document.querySelectorAll("[data-kind]").forEach((b) => b.addEventListener("click", () => {
  if (busy || pending) return;
  kind = b.dataset.kind;
  document.querySelectorAll("[data-kind]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
  renderModels();
}));
$("model").addEventListener("change", renderOptions);
$("prompt").addEventListener("input", clearQuote);
$("quote").addEventListener("click", getPrice);
$("approve").addEventListener("click", approve);
(async () => {
  try { models = (await api("GET", "/models")).data ?? []; renderModels(); }
  catch (e) { say("The model list could not be loaded. " + e.message); }
  refresh();
})();
