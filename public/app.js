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
  isBusy,
  flushRecovery,
  recoveryList,
  restoreCopy,
  exportPanel,
  audioMenu,
} from "./timeline.js";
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
  reference = "",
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
async function request(data) {
  const epoch = owner;
  const response = await fetch("/api/desktop", {
    method: "POST",
    headers: { "X-Open-Studio": "1", "Content-Type": "application/json" },
    body: JSON.stringify(data),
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
  reference = "";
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
function showReference() {
  $("frame").replaceChildren(
    shot()?.type === "image"
      ? el("img", { src: shot().src, alt: "Storyboard preview" })
      : icon("Image"),
  );
  $("refStatus").textContent = reference ? "URL attached" : "Preview only";
  if (reference) $("frame").replaceChildren(icon("Check"));
}
function choose() {
  if (working || retry) return;
  if (!current()?.reference) {
    toast("Select a model that accepts a starting image.");
    return;
  }
  const field = el("input", {
    type: "url",
    value: reference,
    placeholder: "https://…",
  });
  const err = note("");
  const set = (url) => {
    reference = url;
    close();
    showReference();
    change();
  };
  openPanel(
    "Starting image",
    note(
      "Choose a generated image or paste a public HTTPS image URL. Local storyboard shots are never uploaded automatically.",
    ),
    label("Image URL", field),
    err,
    button(
      "Use this image",
      () => {
        if (!safeURL(field.value) || field.value.length > 2048)
          err.textContent = "Enter a public HTTPS link.";
        else set(field.value);
      },
      "accent",
    ),
    button("Use text only", () => set("")),
    ...[...jobs.values()]
      .filter((j) => safeURL(j.image?.url))
      .slice(0, 8)
      .map((j) =>
        button("Use " + j.model + " · " + j.id.slice(0, 6), () =>
          set(j.image.url),
        ),
      ),
  );
}
function drawModels() {
  const last = $("model").value,
    list = models.filter((m) => m.kind === kind);
  $("model").replaceChildren(
    ...list.map((m) => el("option", { value: m.id }, m.name)),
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
  reference = "";
  $("options").replaceChildren();
  $("promptLabel").textContent = m?.voices?.length ? "Text to speak" : "Prompt";
  $("prompt").maxLength = m?.maxChars || 4000;
  $("cameraRow").hidden = kind !== "video";
  $("reference").hidden = kind === "audio" || !!(m && !m.reference);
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
    ...(reference ? { image_url: reference } : {}),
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
        toast("Open the result in your browser, save the file and use Import.");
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
      quote = {
        id: q.id,
        cents: q.total.amount_cents,
        form: JSON.stringify(form),
        ready: Date.now() + 900,
      };
      setStatus(price(quote.cents) + " · Press Generate to approve.");
      return;
    }
    if (!retry) {
      if (Date.now() < quote.ready) return;
      const form = params();
      if (JSON.stringify(form) !== quote.form) {
        change();
        throw Error("Your selections changed. Check the price again.");
      }
      retry = {
        action: "start",
        model: form.model,
        key: crypto.randomUUID(),
        job: {
          prompt: form.prompt,
          quote_id: quote.id,
          max_spend_cents: quote.cents,
          ...(reference ? { image_url: reference } : {}),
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
    ["Keyframe", reference ? "Linked image" : "Text only", "keyNode"],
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
const host = window.studioHost;
let info = { version: "1.3.0-beta.1", phase: "idle" },
  dismissed = "",
  notice = "",
  files = [];
const activeJob = () => working || !!retry || [...jobs.values()].some(pending);
function showNotice() {
  $("updateBar").hidden = !notice;
  $("updateText").textContent = notice;
  $("settings").classList.toggle(
    "notify",
    ["ready", "manual"].includes(info.phase),
  );
}
function news() {
  openPanel(
    "What’s new in " + info.version,
    note(
      "Automatic checks find new releases on GitHub. Compatible signed updates download in the background. You choose when to restart.",
    ),
    note(
      "Studio now keeps the last three recovery copies on this computer. Use Save project for a permanent copy.",
    ),
    note(
      "Quick start walks you through your first video. Set audio levels, keep mute settings and split shots without restarting their sound.",
    ),
    button(
      "Show quick start",
      () => {
        $("guide").click();
      },
      "accent",
    ),
    button("Back to editor", close),
  );
  host?.seen().catch(() => {});
}
async function recover() {
  try {
    files = await recoveryList();
  } catch {
    close();
    toast("Unable to read local recovery files.");
    return;
  }
  openPanel(
    "Recover a project",
    note(
      files.length
        ? "Choose a local copy. You can undo restoring it. Save a separate file to keep your work permanently."
        : "Your first edit will create a local recovery copy.",
    ),
    ...files.map(({ time, bytes }, i) =>
      button(
        (i === 0 ? "Latest · " : "") +
          new Date(time).toLocaleString() +
          " · " +
          (bytes / 1048576).toFixed(1) +
          " MB",
        () => restoreCopy(time),
        i === 0 ? "accent" : "",
      ),
    ),
    button("Back to editor", close),
  );
}
function updatePanel() {
  const messages = {
    idle: "Ready to check GitHub.",
    development: "Updates are available in installed Windows and Mac builds.",
    checking: "Checking GitHub…",
    current: "You’re up to date.",
    manual: "Version " + info.target + " is available as a manual download.",
    downloading:
      "Downloading " + info.target + " · " + (info.percent || 0) + "%",
    ready: "Version " + info.target + " is ready to install.",
    installing: "Saving your timeline and preparing the update…",
    error:
      "Couldn’t check or verify the update. Your installed version is unchanged.",
  };
  const install = button(
    "Restart & update",
    async () => {
      if (isBusy() || activeJob()) {
        close();
        toast(
          "Finish your export, file transfer or generation first. Check History for pending requests.",
        );
        return;
      }
      install.disabled = true;
      const ok = await host.install().catch(() => false);
      if (!ok) {
        document.body.inert = false;
        close();
        toast(
          "Update paused. Finish active tasks and make sure the project can be saved.",
        );
      }
    },
    "accent",
  );
  const check = button(
    "Check for updates",
    () => {
      host
        .check()
        .then(onStatus)
        .catch(() => onStatus({ ...info, phase: "error" }));
    },
    "accent",
  );
  check.disabled = ["checking", "downloading", "installing"].includes(
    info.phase,
  );
  openPanel(
    "Studio updates",
    note("Polireum Open Studio · " + info.version),
    el("p", { id: "updateStatus", role: "status" }, messages[info.phase]),
    note(
      "Studio checks at launch and every six hours. Only compatible signed updates can install here. Other releases open on GitHub.",
    ),
    ...(info.phase === "ready"
      ? [
          note(
            "Your timeline will be saved locally. Copy any unsent prompts before restarting.",
          ),
          install,
        ]
      : [check]),
    ...(info.page ? [link("View release on GitHub ↗", info.page)] : []),
    button("Remind me later", () => {
      $("later").click();
      close();
    }),
  );
}
function onStatus(state) {
  info = state;
  if (["ready", "manual"].includes(state.phase) && dismissed !== state.target) {
    $("details").textContent = "Review";
    notice =
      "Studio " +
      state.target +
      (state.phase === "ready" ? " is ready to install" : " is available");
    $("details").onclick = () => {
      notice = "";
      showNotice();
      updatePanel();
    };
  }
  showNotice();
  if ($("modal").open && $("updateStatus") && state.phase !== "installing")
    updatePanel();
  if (state.phase === "installing" && $("updateStatus"))
    $("updateStatus").textContent = "Saving and preparing to restart…";
  if (state.phase === "error" || state.phase === "ready")
    document.body.inert = false;
}
$("later").onclick = () => {
  notice = "";
  if (!info.target && !files.length) host?.seen().catch(() => {});
  dismissed = info.target;
  showNotice();
  if (dismissed)
    setTimeout(
      () => {
        dismissed = "";
        onStatus(info);
      },
      60 * 60 * 1000,
    );
};
if (host) {
  host.onUpdate(onStatus);
  host.onPrepare(async (updating) => {
    if (isBusy() || working || (updating && activeJob())) {
      toast("Finish or cancel the current operation before closing Studio.");
      return "busy";
    }
    document.body.inert = true;
    try {
      await flushRecovery();
      if (isBusy() || (updating && activeJob())) return "busy";
      return "ok";
    } catch {
      return "failed";
    } finally {
      if (!updating) document.body.inert = false;
    }
  });
  Promise.all([host.info(), recoveryList().catch(() => [])])
    .then(([state, copies]) => {
      info = state;
      files = copies;
      if (copies.length) {
        notice = state.changed
          ? "Studio " + state.version + " · Continue your last project?"
          : "Continue your last project?";
        $("details").textContent = "Recover";
        $("details").onclick = () => {
          notice = "";
          showNotice();
          recover();
        };
      } else if (state.changed) {
        notice = "See what’s new in Studio " + state.version;
        $("details").onclick = () => {
          notice = "";
          showNotice();
          news();
        };
      }
      showNotice();
    })
    .catch(() => {});
}
$("settings").onclick = () =>
  openPanel(
    "Studio settings",
    note("Polireum Open Studio · " + info.version),
    ...(host
      ? [
          button("Check for updates", () => {
            updatePanel();
            if (!["ready", "installing", "downloading"].includes(info.phase))
              host
                .check()
                .then(onStatus)
                .catch(() => onStatus({ ...info, phase: "error" }));
          }),
          button("Recover a project", recover),
        ]
      : []),
    button("What’s new", news),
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
      "Save project keeps a separate copy of your edit. Your account, pending prompts and job history stay out of project files.",
    ),
  );
$("audio").onclick = () =>
  audioMenu(() => {
    close();
    view(false);
    switchKind("audio");
  });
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
document.addEventListener("projectchange", (event) => {
  view(false);
  if (working || retry) return;
  reference = "";
  for (const key of Object.keys(prompts)) {
    if (event.detail?.demo) prompts[key] = samplePrompts[key];
    else if (prompts[key] === samplePrompts[key]) prompts[key] = "";
  }
  if (event.detail?.demo || $("prompt").value === samplePrompts[kind])
    $("prompt").value = prompts[kind];
  $("prompt").placeholder = "Describe what you want to create…";
  showReference();
  change();
});
document.addEventListener("shapechange", change);
document.addEventListener("shotchange", showReference);
window.addEventListener("focus", () => {
  if (email && !working && !loading) overview().catch(() => {});
});
drawModels();
void init();
