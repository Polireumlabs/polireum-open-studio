import {
  $,
  el,
  icon,
  button,
  label,
  note,
  openPanel,
  close,
  toast,
  link,
  safeURL,
  shot,
  addFile,
  setupTimeline,
  exportPanel,
} from "./timeline.js";
import { chooseFrame } from "./frames.js";
setupTimeline();
let models = [],
  kind = "video",
  email = "",
  canSave = false,
  remembered = false,
  wallet,
  quote,
  retry,
  working = false,
  revision = 0,
  owner = 0,
  choice,
  enabled = false,
  loading = false;
const jobs = new Map(),
  pending = (j) => ["processing", "queued"].includes(j?.status);
const credits = (c) =>
  Number.isSafeInteger(c) ? (c * 2).toLocaleString("en-US") + " credits" : "—";
const price = (c) => credits(c) + " · $" + (c / 100).toFixed(2);
const current = () => models.find((m) => m.id === $("model").value);
const setStatus = (msg) => $("status").replaceChildren(msg);
const samplePrompts = {
  video: $("prompt").value,
  image:
    "A Bengal tiger in a rainforest at sunrise, mist glowing in shafts of warm light.",
  audio: "Quiet rainforest ambience at dawn.",
};
const prompts = { ...samplePrompts };
async function request(data, frame) {
  const epoch = owner;
  const response = await fetch(frame ? "/api/frame" : "/api/desktop", {
    method: "POST",
    headers: frame
      ? {
          "X-Open-Studio": "1",
          "Content-Type": "image/jpeg",
          "X-Frame-Key": data.key,
        }
      : { "X-Open-Studio": "1", "Content-Type": "application/json" },
    body: frame || JSON.stringify(data),
  });
  const r = await response.json();
  if (epoch !== owner) throw Error("Account changed.");
  if (response.status === 401) {
    clearAccount();
    update();
  }
  if (!response.ok || r.error)
    throw Object.assign(
      Error(
        typeof r.error === "string"
          ? r.error
          : r.error?.message || "Please check your connection.",
      ),
      { status: response.status },
    );
  return r;
}
function clearAccount() {
  owner++;
  Object.assign(prompts, samplePrompts);
  $("prompt").value = prompts[kind];
  if ($("modal").open) close();
  email = "";
  wallet = null;
  remembered = false;
  jobs.clear();
  retry = null;
  quote = null;
  resetChoice();
  revision++;
  setStatus("");
  $("after").textContent = "";
  $("graph").replaceChildren();
  showReference();
}
function update() {
  $("account").replaceChildren(
    email ? email.slice(0, 2).toUpperCase() : icon("UserRound"),
  );
  $("balance").textContent = !email
    ? "Sign in"
    : wallet
      ? (wallet.sandbox ? "Test · " : "") + credits(wallet.availableCents)
      : "Account";
  const low = wallet && quote && wallet.availableCents < quote.cents;
  $("generate").replaceChildren(
    icon("Sparkles"),
    working
      ? "Please wait…"
      : !email
        ? "Sign in to generate"
        : retry
          ? "Retry same request"
          : low
            ? "Add credits"
            : quote
              ? "Generate · " + credits(quote.cents)
              : "Get price",
  );
  $("generate").disabled =
    working || loading || (!!email && !current() && !retry);
  $("after").textContent = !email
    ? "Email code · No API key"
    : retry
      ? "Same request and spending limit"
      : quote && wallet
        ? low
          ? "You need " + credits(quote.cents - wallet.availableCents) + " more"
          : credits(wallet.availableCents - quote.cents) +
            " remaining after generation"
        : "Review the price before spending";
  for (const n of document.querySelectorAll(
    "#tabs button,#fields select,#fields input,#prompt,#choose,#frame",
  ))
    n.disabled = working || !!retry;
  $("sync").disabled = loading || working;
}
function change() {
  revision++;
  quote = null;
  if (!retry) setStatus("");
  update();
  if (!$("graph").hidden) drawGraph();
}
function saveJobs(list) {
  for (const j of list) if (j?.id) jobs.set(j.id, j);
}
async function overview() {
  const model = current()?.id,
    epoch = owner;
  if (!email || !model) return;
  const { snapshot } = await request({ action: "overview", model });
  if (epoch !== owner || model !== current()?.id) return;
  if (!snapshot || !Number.isSafeInteger(snapshot.availableCents))
    throw Error("Balance unavailable. Refresh to try again.");
  wallet = snapshot;
  saveJobs(snapshot.jobs || []);
  update();
}
async function init() {
  if (loading || working) return;
  loading = true;
  update();
  try {
    const r = await request({ action: "init" });
    models = r.models;
    email = r.email;
    canSave = r.canSave;
    remembered = r.remembered;
    enabled = true;
    drawModels();
    await overview();
  } catch (e) {
    setStatus(e.message + " Use refresh to reconnect.");
  } finally {
    loading = false;
    update();
  }
}
function account() {
  if (working) return;
  if (email) {
    const msg = note(
      wallet
        ? (wallet.sandbox ? "Test balance · " : "") +
            credits(wallet.availableCents) +
            " available · " +
            credits(wallet.heldCents) +
            " held"
        : "Refresh your balance to continue.",
    );
    openPanel(
      "Your Polireum account",
      el("p", {}, email),
      msg,
      note(
        remembered
          ? "Signed in on this device."
          : "Signed in for this session.",
      ),
      link(
        "Add credits on Polireum.dev ↗",
        "https://polireum.dev/dashboard/credits",
      ),
      link("All creations ↗", "https://polireum.dev/creations"),
      button("Refresh balance", async () => {
        try {
          await overview();
          close();
          toast("Balance refreshed.");
        } catch (e) {
          close();
          toast(e.message);
        }
      }),
      button("Sign out", async (e) => {
        e.currentTarget.disabled = true;
        try {
          await request({ action: "logout" });
          clearAccount();
          drawOptions();
          close();
          toast("Signed out. Imported media stays in this local project.");
        } catch {
          close();
          toast("Sign-out incomplete. Try again.");
        }
      }),
    );
    return;
  }
  const address = el("input", {
    type: "email",
    autocomplete: "email",
    placeholder: "you@example.com",
    required: true,
    maxLength: 254,
  });
  const code = el("input", {
    inputMode: "numeric",
    autocomplete: "one-time-code",
    placeholder: "Verification code",
    maxLength: 8,
  });
  const remember = el("input", { type: "checkbox" });
  const error = el("p", { className: "error", role: "alert" });
  const action = button(
    "Send email code",
    async () => {
      if (!address.reportValidity()) return;
      action.disabled = true;
      error.textContent = "";
      try {
        if (!enabled) await init();
        if (email) {
          close();
          return;
        }
        if (!enabled)
          throw Error(
            "Account service unavailable. Check your connection and retry.",
          );
        if (!sent) {
          await request({ action: "send", email: address.value });
          if (!action.isConnected) return;
          sent = true;
          address.disabled = true;
          action.textContent = "Sign in";
          $("content").replaceChildren(
            note("Enter the code sent to " + address.value + "."),
            label("Email code", code),
            ...(canSave
              ? [label("Remember me on this computer", remember)]
              : []),
            error,
            action,
            button("Use another email or resend", account),
          );
          code.focus();
        } else {
          const r = await request({
            action: "verify",
            code: code.value.trim(),
            remember: remember.checked,
          });
          owner++;
          email = r.email;
          remembered = r.remembered;
          code.value = "";
          close();
          change();
          toast(
            remember.checked && !remembered
              ? "Signed in for this session only."
              : "Signed in to Polireum.",
          );
          await overview().catch((e) => setStatus(e.message));
        }
      } catch (e) {
        error.textContent = e.message;
      } finally {
        action.disabled = false;
        update();
      }
    },
    "accent",
  );
  let sent = false;
  for (const field of [address, code])
    field.onkeydown = (e) => {
      if (e.key === "Enter") action.click();
    };
  openPanel(
    "Sign in with Polireum",
    note(
      "Use your Polireum.dev email to access the same credits and creations. New here? Verifying creates an account.",
    ),
    label("Email address", address),
    error,
    action,
    note("No API key. Signing in and checking prices are free."),
  );
  address.focus();
}
function option(id, title, values, initial, format = String) {
  if (!values?.length) return;
  const field = el(
    "select",
    { id },
    ...values.map((x) => el("option", { value: String(x) }, format(x))),
  );
  if (values.includes(initial)) field.value = String(initial);
  $("options").append(label(title, field));
}
function check(id, title, checked) {
  const n = label(title, el("input", { id, type: "checkbox", checked }));
  n.className = "wide";
  $("options").append(n);
}
function resetChoice() {
  if (choice?.preview) URL.revokeObjectURL(choice.preview);
  choice = null;
}
function hasImage() {
  return !!(choice?.url || choice?.blob);
}
function showReference() {
  const src = choice?.preview || (!choice?.type === "image" ? shot().src : "");
  $("frame").replaceChildren(
    src
      ? el("img", {
          src,
          alt: choice ? "Attached starting image" : "Storyboard preview only",
        })
      : icon(choice?.url ? "Check" : "Image"),
  );
  const status = $("refStatus");
  status.textContent = hasImage()
    ? choice.fromScene
      ? "Shot attached"
      : choice.blob
        ? "Photo attached"
        : "URL attached"
    : choice?.text || !current()?.reference
      ? "Text only"
      : "Choose image";
  status.title = choice?.name || "Select a shot, photo, link or text only";
  $("frame").title = status.title;
}
function choose() {
  if (working || retry || !current() || kind === "audio") return;
  chooseFrame({
    model: current(),
    current: choice,
    jobs,
    select(next) {
      resetChoice();
      choice = next;
      if (
        kind === "video" &&
        hasImage() &&
        $("prompt").value === samplePrompts.video
      )
        $("prompt").value =
          "Preserve the same subject, face, clothing and setting. Add subtle natural motion and keep the shot continuous.";
      showReference();
      change();
      setStatus(
        choice.text
          ? "Text only · The storyboard will not be used."
          : "Starting image · " +
              choice.name.slice(0, 55) +
              ". Describe the motion in your prompt.",
      );
    },
  });
}
function drawModels() {
  const last = $("model").value,
    list = models.filter((m) => m.kind === kind);
  $("model").replaceChildren(
    ...list.map((m) =>
      el(
        "option",
        { value: m.id },
        m.name +
          (kind === "video"
            ? m.reference
              ? " · Image + text"
              : " · Text only"
            : ""),
      ),
    ),
  );
  if (!list.length)
    $("model").append(el("option", { value: "" }, "Connect to load models"));
  else if (list.some((m) => m.id === last)) $("model").value = last;
  else if (list.some((m) => m.id === "kling-4.0"))
    $("model").value = "kling-4.0";
  drawOptions();
}
function drawOptions() {
  const m = current();
  wallet = null;
  if (!m?.reference || choice?.text) resetChoice();
  $("options").replaceChildren();
  $("promptLabel").textContent = m?.voices?.length ? "Text to speak" : "Prompt";
  $("prompt").maxLength = m?.maxChars || 4000;
  $("cameraRow").hidden = kind !== "video";
  $("reference").hidden =
    kind === "audio" || (kind === "image" && !m?.reference);
  showReference();
  if (m) {
    option("duration", "Duration", m.seconds, 5, (v) => v + " sec");
    option(
      "resolution",
      "Resolution",
      m.resolutions,
      m.resolutions.includes("1080p") ? "1080p" : m.initial,
    );
    option("voice", "Voice", m.voices);
    if (m.instrumental) check("instrumental", "Instrumental", false);
    if (m.sound) check("sound", "Include sound", true);
  }
  change();
}
function switchKind(next) {
  if (retry || working) return;
  prompts[kind] = $("prompt").value;
  if (kind !== next) resetChoice();
  kind = next;
  $("prompt").value = prompts[kind];
  for (const b of document.querySelectorAll("[data-kind]"))
    b.classList.toggle("on", b.dataset.kind === next);
  drawModels();
  overview().catch((e) => setStatus(e.message));
}
function params() {
  const m = current(),
    model = m.id;
  let prompt = $("prompt").value.trim();
  if (!prompt) throw Error("Write a prompt first.");
  if (kind === "video" && $("camera").value !== "Prompt only")
    prompt += "\nCamera: " + $("camera").value + ".";
  if (prompt.length > m.maxChars)
    throw Error(
      "Use up to " + m.maxChars + " characters including camera directions.",
    );
  const reference = hasImage();
  if (reference && !m.reference)
    throw Error("Select a model that supports images.");
  if (kind === "video" && !choice)
    throw Error("Choose a starting image or confirm text only.");
  const options = { model };
  if ($("resolution")) options.resolution = $("resolution").value;
  if ($("duration")) options.duration = Number($("duration").value);
  if ($("sound")) options.audio = $("sound").checked;
  if (kind === "video")
    options.mode = reference ? "image-to-video" : "text-to-video";
  if (kind !== "audio" && !(kind === "video" && reference) && m.ratios.length) {
    const ratio = $("shape").value;
    if (!m.ratios.includes(ratio))
      throw Error(
        "Choose a canvas shape supported by this model: " + m.ratios.join(", "),
      );
    options.aspect_ratio = ratio;
  }
  if ($("voice")) {
    options.voice = $("voice").value;
    options.text = prompt;
  }
  if ($("instrumental")) options.instrumental = $("instrumental").checked;
  return {
    model,
    options,
    prompt,
    frameId: choice?.id,
  };
}
function result(j) {
  const urls = (
    j.audio?.variations?.length
      ? j.audio.variations
      : [j.image?.url || j.video?.url || j.audio?.url]
  ).filter(safeURL);
  const nodes = [
    note(
      j.model +
        " · " +
        j.status +
        " · " +
        credits(j.charged_cents || 0) +
        " charged",
    ),
  ];
  for (const [i, u] of urls.entries()) {
    const add = button("Add to timeline", async () => {
      add.disabled = true;
      try {
        const res = await fetch(u, {
          credentials: "omit",
          referrerPolicy: "no-referrer",
        });
        if (!res.ok) throw Error();
        const blob = await res.blob();
        await addFile(
          new File([blob], j.model + " " + j.id.slice(0, 6), {
            type: blob.type,
          }),
        );
      } catch {
        close();
        toast(
          "Open the result in your browser, save the file and import it via Assets.",
        );
      } finally {
        add.disabled = false;
      }
    });
    nodes.push(link("Open result " + (i + 1) + " ↗", u), add);
  }
  if (j.error?.message) nodes.push(note(j.error.message));
  if (pending(j))
    nodes.push(
      button("Check status", () => {
        close();
        watch(j, owner, true);
      }),
    );
  openPanel(
    "Generation",
    ...nodes,
    note("Save results before their links expire."),
  );
}
function history() {
  if (!email) return account();
  const list = [...jobs.values()].sort((a, b) =>
    String(b.created_at).localeCompare(String(a.created_at)),
  );
  openPanel(
    "History",
    link("All creations on Polireum.dev ↗", "https://polireum.dev/creations"),
    note("Recent jobs for models opened this session."),
    ...list.map((j) =>
      button(j.model + " · " + j.status + " · " + j.id.slice(0, 6), () =>
        result(j),
      ),
    ),
    ...(!list.length ? [note("No recent jobs for this model.")] : []),
  );
}
function showJob(j) {
  setStatus(j.model + " · " + j.status + " ");
  $("status").append(
    button(pending(j) ? "Details" : "View result", () => result(j), "box"),
  );
}
async function watch(job, epoch, now = false) {
  if (epoch !== owner) return;
  saveJobs([job]);
  showJob(job);
  if (!pending(job)) {
    overview().catch(() => {});
    return;
  }
  if (!now) await new Promise((ok) => setTimeout(ok, 6000));
  if (epoch !== owner || !pending(jobs.get(job.id))) return;
  try {
    const r = await request({ action: "poll", model: job.model, id: job.id });
    if (!r.job) throw Error();
    void watch(r.job, epoch);
  } catch {
    if (epoch === owner)
      setStatus("Open History to check this job. Do not submit it again.");
  }
}
async function generate() {
  if (working || loading) return;
  if (!email) return account();
  if (!current() && !retry) return init();
  if (!retry && kind === "video" && !choice) return choose();
  if (!retry && quote && wallet?.availableCents < quote.cents) return account();
  working = true;
  update();
  const rev = revision;
  try {
    if (!retry && !quote) {
      const form = params();
      setStatus("Checking price…");
      await overview();
      if (rev !== revision) return;
      if (!wallet?.open)
        throw Error("Generation unavailable for this model. Choose another.");
      const { quote: q } = await request({
        action: "quote",
        model: form.model,
        options: form.options,
      });
      if (rev !== revision) return;
      if (
        !q?.id ||
        q.model !== form.model ||
        !Number.isSafeInteger(q.total?.amount_cents) ||
        q.total.amount_cents <= 0 ||
        q.generation_open === false
      )
        throw Error("Could not verify the price. No job submitted.");
      if (kind === "video" && q.params?.mode !== form.options.mode)
        throw Error("Wrong generation mode. No job submitted.");
      quote = {
        id: q.id,
        cents: q.total.amount_cents,
        form: JSON.stringify(form),
        ready: Date.now() + 900,
      };
      const source = hasImage()
        ? (choice.blob ? "Upload " : "Use ") + choice.name.slice(0, 40)
        : kind === "video"
          ? "Text only"
          : "Press Generate to approve";
      setStatus(price(quote.cents) + " · " + source);
      return;
    }
    if (!retry) {
      if (Date.now() < quote.ready) return;
      const form = params();
      if (JSON.stringify(form) !== quote.form) {
        change();
        throw Error("Your selections changed. Check the price again.");
      }
      const key = crypto.randomUUID();
      if (choice?.blob) {
        const frame = choice;
        setStatus("Uploading starting image privately…");
        const uploaded = await request({ key }, frame.blob);
        if (!uploaded.ready || revision !== rev || choice !== frame) {
          await request({ action: "discardFrame", key }).catch(() => {});
          throw Error(
            "Starting image changed. Nothing submitted. Check the price again.",
          );
        }
      }
      retry = {
        action: "start",
        model: form.model,
        key,
        ...(choice?.blob ? { localFrame: true } : {}),
        job: {
          prompt: form.prompt,
          quote_id: quote.id,
          max_spend_cents: quote.cents,
          ...(choice?.url ? { image_url: choice.url } : {}),
        },
      };
      quote = null;
    }
    setStatus("Submitting your approved request…");
    const { job } = await request(retry);
    if (!job?.id) throw Error("Status unknown.");
    retry = null;
    void watch(job, owner);
    if (pending(job)) void overview().catch(() => {});
  } catch (e) {
    if (e.status && e.status < 500 && ![408, 429].includes(e.status))
      retry = null;
    quote = null;
    setStatus(
      e.message + (retry ? " Retry only this request or check History." : ""),
    );
  } finally {
    working = false;
    update();
  }
}
function drawGraph() {
  const nodes = [
    ["Prompt", $("prompt").value.slice(0, 75), "promptNode"],
    [
      "Keyframe",
      hasImage() ? choice.name.slice(0, 40) : $("refStatus").textContent,
      "keyNode",
    ],
    ["Motion", kind === "video" ? $("camera").value : kind, "motionNode"],
    ["Output", current()?.name || "Studio", "outputNode"],
  ];
  $("graph").replaceChildren(
    ...nodes.flatMap(([n, detail, id], i) => {
      const b = button(el("strong", {}, n), () => $(id).click());
      b.append(el("small", {}, detail));
      return i ? [icon("MoveRight"), b] : [b];
    }),
  );
}
function view(graph) {
  $("graph").hidden = !graph;
  $("previewTab").classList.toggle("on", !graph);
  $("workflow").classList.toggle("on", graph);
  if (graph) drawGraph();
}
$("previewTab").onclick = () => view(false);
$("workflow").onclick = $("canvas").onclick = () => view(true);
$("create").onclick = () => {
  view(false);
  $("prompt").focus();
};
$("keyNode").onclick = $("frame").onclick = $("choose").onclick = choose;
$("motionNode").onclick = () => {
  if (kind !== "video") switchKind("video");
  $("camera").focus();
};
$("promptNode").onclick = () => $("prompt").focus();
$("outputNode").onclick = exportPanel;
$("credits").onclick = $("account").onclick = account;
$("history").onclick = history;
$("settings").onclick = () =>
  openPanel(
    "Studio settings",
    note("Polireum Open Studio · 1.2.1-beta.1"),
    button("Account and credits", account),
    button("Restore example prompt", () => {
      if (!working && !retry) {
        $("prompt").value = samplePrompts[kind];
        change();
      }
      close();
    }),
    link(
      "Code signing and privacy ↗",
      "https://github.com/Polireumlabs/polireum-open-studio#code-signing-policy",
    ),
    note(
      "Space plays or pauses. Double-click a shot to edit it. Save projects from the title bar before leaving.",
    ),
  );
$("audio").onclick = () => switchKind("audio");
for (const b of document.querySelectorAll("[data-kind]"))
  b.onclick = () => switchKind(b.dataset.kind);
$("model").onchange = () => {
  drawOptions();
  overview().catch((e) => setStatus(e.message));
};
$("prompt").oninput = $("options").onchange = $("camera").onchange = change;
$("generate").onclick = generate;
$("sync").onclick = () => {
  if (!retry) init();
  else overview().catch((e) => setStatus(e.message));
};
document.addEventListener("shapechange", change);
document.addEventListener("shotchange", () => {
  if (kind === "video" || choice?.fromScene) {
    resetChoice();
    change();
  }
  showReference();
});
window.addEventListener("focus", () => {
  if (email && !working && !loading) overview().catch(() => {});
});
drawModels();
void init();
