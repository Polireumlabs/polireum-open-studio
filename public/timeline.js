export const $ = (id) => document.getElementById(id);
export function el(tag, props = {}, ...kids) {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
}
export function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"),
    use = document.createElementNS(svg.namespaceURI, "use");
  use.setAttribute("href", "/icons.svg#" + name);
  svg.append(use);
  svg.setAttribute("aria-hidden", "true");
  return svg;
}
export const button = (name, onclick, cls = "") =>
  el("button", { onclick, className: cls }, name);
export const label = (name, control) => el("label", {}, name, control);
export const note = (t) => el("p", { className: "sub" }, t);
export const link = (s, url) =>
  el("a", { href: url, target: "_blank", rel: "noreferrer noopener" }, s);
export function openPanel(title, ...nodes) {
  stop();
  $("heading").textContent = title;
  $("content").replaceChildren(...nodes);
  if (!$("modal").open) $("modal").showModal();
}
export function close() {
  $("modal").close();
}
let timer;
export function toast(msg) {
  clearTimeout(timer);
  $("toast").hidden = false;
  $("toast").textContent = msg;
  timer = setTimeout(() => ($("toast").hidden = true), 4000);
}
export function save(blob, name) {
  const u = URL.createObjectURL(blob);
  el("a", { href: u, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(u), 60000);
}
export function safeURL(src) {
  try {
    const u = new URL(src);
    return (
      u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      !u.port &&
      !!u.hostname.includes(".") &&
      u.href.length < 16384
    );
  } catch {
    return false;
  }
}
const z = (n) => String(Math.floor(n)).padStart(2, "0");
const fmt = (s) => [z(s / 3600), z((s / 60) % 60), z(s % 60)].join(":");
const durationLabel = (t) =>
  Number.isInteger(t) ? fmt(t) : +t.toFixed(2) + " s";
const sample = () => ({
  name: "The Last Guardian",
  shape: "16:9",
  shots: [
    "The valley",
    "The trail",
    "Encounter",
    "The eye",
    "Into the wild",
  ].map((name, i) => ({
    name,
    src: "/scene" + (i + 1) + ".webp",
    type: "image",
    duration: 5,
    offset: 0,
  })),
  tracks: [null, null],
  demo: true,
});
let project = sample(),
  selected = 2,
  pos = 12 + 8 / 24,
  undo = [],
  redo = [],
  snap = true,
  playing = false,
  frame,
  started,
  current,
  rendering = false;
const tracks = ["Video 1", "Ambience", "Score"];
const length = () => project.shots.reduce((n, c) => n + c.duration, 0);
const start = (i) =>
  project.shots.slice(0, i).reduce((n, c) => n + c.duration, 0);
export const shot = () => project.shots[selected];
const trackNodes = [null, null],
  levels = new Map();
let context, output, mix;
function audioBus() {
  if (!context) {
    context = new AudioContext();
    output = context.createMediaStreamDestination();
    // Leave headroom for overlapping clip sound, ambience and score.
    mix = context.createDynamicsCompressor();
    mix.threshold.value = -5;
    mix.knee.value = 3;
    mix.ratio.value = 16;
    mix.attack.value = 0.002;
    mix.release.value = 0.12;
    const master = context.createGain();
    master.gain.value = 0.78;
    mix.connect(master);
    master.connect(context.destination);
    master.connect(output);
  }
  if (context.state === "suspended") context.resume().catch(() => {});
}
const connected = new WeakSet();
function wire(n) {
  if (connected.has(n)) return;
  audioBus();
  const source = context.createMediaElementSource(n);
  source.connect(mix);
  connected.add(n);
}
function scale() {
  const [w, h] = project.shape.split(":").map(Number),
    s = $("stage"),
    r = w / h;
  const a = $("preview");
  a.style.width = Math.min(s.clientWidth, s.clientHeight * r) + "px";
  a.style.height = Math.min(s.clientHeight, s.clientWidth / r) + "px";
}
function media(c) {
  return c.type === "image"
    ? el("img", { src: c.src, alt: c.name, draggable: false })
    : el("video", {
        src: c.src,
        muted: true,
        playsInline: true,
        preload: "auto",
      });
}
function paint() {
  $("needle").style.left = (100 * pos) / (length() || 1) + "%";
  const scroll = $("scroll");
  if (playing && scroll.scrollWidth > scroll.clientWidth) {
    const x = $("needle").offsetLeft;
    if (x < scroll.scrollLeft || x >= scroll.scrollLeft + scroll.clientWidth)
      scroll.scrollLeft = Math.max(0, x - scroll.clientWidth * 0.15);
  }
  $("time").textContent =
    fmt(pos) + ":" + z(Math.min(23, Math.floor((pos % 1) * 24 + 0.0001)));
  const a = $("preview");
  if (current !== shot()) {
    const next = shot();
    // Keep the decoder and its sound running across a split of the same take.
    const contiguous =
      playing &&
      current?.type === "video" &&
      next?.src === current.src &&
      Math.abs(current.offset + current.duration - next.offset) < 0.0001;
    if (!contiguous) a.querySelector("video")?.pause();
    current = shot();
    if (!contiguous) {
      a.replaceChildren(
        current
          ? media(current)
          : el(
              "div",
              { className: "empty" },
              el(
                "strong",
                {},
                project.tracks.some(Boolean)
                  ? "Audio added. Now add a visual."
                  : "Start your first scene",
              ),
              note(
                "Add a photo or video to play the timeline. Editing local files is free.",
              ),
              button("Import photo or video", () => $("add").click(), "accent"),
            ),
      );
    }
    if (!current) a.style.display = "grid";
    else a.style.display = "";
    for (const [i, c] of [...$("shots").children].entries()) {
      c.classList.toggle("selected", i === selected);
      $("film").children[i]?.classList.toggle("selected", i === selected);
    }
    document.dispatchEvent(new Event("shotchange"));
  }
  for (const [i, n] of [a.querySelector("video"), ...trackNodes].entries()) {
    if (!n) continue;
    const t = i ? pos : pos - start(selected) + (current.offset || 0);
    n.muted = project.silent || project.muted[i];
    n.volume = project.gains[i];
    if (Number.isFinite(n.duration) && t >= n.duration) {
      n.pause();
      continue;
    }
    if (Math.abs(n.currentTime - t) > (playing ? 0.24 : 0.02))
      n.currentTime = t;
    if (playing && n.paused && !n.ended) {
      wire(n);
      n.play().catch(() => {});
    }
  }
}
function seek(n) {
  const total = length();
  pos = Math.max(0, Math.min(n, total));
  let i = 0,
    at = 0;
  while (
    i < project.shots.length - 1 &&
    at + project.shots[i].duration <= pos + 0.00001
  )
    at += project.shots[i++].duration;
  selected = i;
  paint();
}
function select(i) {
  stop();
  seek(start(Math.min(Math.max(i, 0), project.shots.length - 1)));
  $("shots").children[selected]?.scrollIntoView({ block: "nearest" });
}
export function stop() {
  playing = false;
  cancelAnimationFrame(frame);
  $("play").replaceChildren(icon("Play"));
  for (const n of [$("preview").querySelector("video"), ...trackNodes])
    n?.pause();
}
function tick() {
  if (!playing) return;
  seek((performance.now() - started) / 1000);
  if (pos >= length()) {
    stop();
    return;
  }
  frame = requestAnimationFrame(tick);
}
function play() {
  if (playing) return stop();
  if (!shot()) return toast("Import a photo or video to play the timeline.");
  if (!$("graph").hidden) $("previewTab").click();
  audioBus();
  if (pos >= length()) seek(0);
  playing = true;
  started = performance.now() - pos * 1000;
  $("play").replaceChildren(icon("Pause"));
  tick();
}
let revision = 0,
  backedUp = 0,
  pendingWrite,
  autoTimer,
  copying = 0;
export const isBusy = () => rendering || copying > 0;
const showSave = (text) => {
  if ($("saved")) $("saved").textContent = text;
};
function changed() {
  if (!window.studioHost) return;
  revision++;
  showSave("Saving…");
  clearTimeout(autoTimer);
  autoTimer = setTimeout(() => flushRecovery().catch(() => {}), 1800);
}
async function persist() {
  while (backedUp < revision) {
    const target = revision;
    const data = await serialize();
    const response = await fetch("/api/recovery", {
      method: "POST",
      headers: { "x-open-studio": "1", "Content-Type": "application/json" },
      body: data,
      signal: AbortSignal.timeout(55000),
    });
    if (!response.ok) throw Error("Snapshot not saved");
    backedUp = target;
  }
  showSave("Saved locally");
}
export async function flushRecovery() {
  if (!window.studioHost || backedUp === revision) return;
  if (!pendingWrite)
    pendingWrite = persist()
      .catch((e) => {
        showSave("Autosave failed");
        toast(
          "Check disk space and save a project file. The embedded media limit is 180 MB.",
        );
        throw e;
      })
      .finally(() => {
        pendingWrite = null;
      });
  await pendingWrite;
  if (backedUp !== revision) await flushRecovery();
}
export async function recoveryList() {
  const res = await fetch("/api/recovery", {
    headers: { "x-open-studio": "1" },
  });
  if (!res.ok) throw Error();
  return res.json();
}
export async function restoreCopy(time) {
  if (isBusy()) return;
  copying++;
  try {
    const res = await fetch("/api/recovery/" + time, {
      headers: { "x-open-studio": "1" },
    });
    if (!res.ok) throw Error();
    await loadProject(await res.blob());
  } catch {
    close();
    toast("Cannot read this recovery copy. Try an earlier one.");
  } finally {
    copying--;
  }
}
function commit() {
  changed();
  stop();
  undo.push({ project: structuredClone(project), pos });
  if (undo.length > 18) undo.shift();
  redo = [];
}
function restore(from, to) {
  if (!from.length) return;
  stop();
  to.push({ project, pos });
  const old = from.pop();
  changed();
  project = old.project;
  pos = old.pos;
  draw();
  document.dispatchEvent(new Event("shapechange"));
}
function editable(i = 0) {
  if (project.locks[i]) {
    toast("Unlock " + tracks[i] + " to edit it.");
    return false;
  }
  return true;
}
function remove(i) {
  if (!editable()) return;
  commit();
  project.shots.splice(i, 1);
  pos = start(Math.min(i, project.shots.length - 1));
  close();
  draw();
}
function move(i, j) {
  if (!editable() || j < 0 || j >= project.shots.length || i === j) return;
  commit();
  project.shots.splice(j, 0, ...project.shots.splice(i, 1));
  pos = start(j);
  draw();
}
function edit() {
  const c = shot();
  if (!c || !editable()) return;
  const name = el("input", { value: c.name, maxLength: 60 }),
    d = el("input", {
      type: "number",
      value: +c.duration.toFixed(3),
      min: 0.1,
      max: c.limit ? c.limit - c.offset : 600,
      step: "any",
    });
  openPanel(
    "Edit shot",
    label("Name", name),
    label("Duration in seconds", d),
    note("Drag shots in the storyboard to change their order."),
    button(
      "Apply",
      () => {
        if (!name.value.trim() || !d.checkValidity() || !+d.value)
          return d.reportValidity();
        commit();
        c.name = name.value.trim();
        c.duration = +d.value;
        pos = start(selected);
        close();
        draw();
      },
      "accent",
    ),
    button("Duplicate", () => {
      if (project.shots.length >= 500) {
        close();
        return toast("A project can hold up to 500 shots.");
      }
      commit();
      project.shots.splice(selected + 1, 0, { ...c });
      close();
      draw();
    }),
    button("Remove shot", () => remove(selected)),
  );
}
function split() {
  const c = shot(),
    t = pos - start(selected);
  if (!c || !editable()) return;
  if (project.shots.length >= 500)
    return toast("A project can hold up to 500 shots.");
  if (t < 0.1 || c.duration - t < 0.1)
    return toast("Move the playhead inside a shot to split it.");
  commit();
  project.shots.splice(selected + 1, 0, {
    ...c,
    duration: c.duration - t,
    offset: c.offset + t,
  });
  c.duration = t;
  draw();
}
function waves() {
  document.querySelectorAll(".wave").forEach((w, i) => {
    const clip = project.tracks[i];
    const canvas = el("canvas", { width: 1400, height: 60 }),
      ctx = canvas.getContext("2d");
    const peaks = clip && levels.get(clip.src);
    w.replaceChildren(canvas);
    w.classList.toggle("filled", !!clip);
    const name = clip
      ? clip.name +
        " · " +
        (project.muted[i + 1]
          ? "Muted"
          : Math.round(project.gains[i + 1] * 100) + "%")
      : "+ Add audio" + (project.demo ? " · Silent sample" : "");
    w.append(el("small", {}, name));
    w.title = tracks[i + 1] + " · " + name;
    w.onclick = () => audioPanel(i);
    if (!clip || !peaks) return;
    ctx.fillStyle = i ? "#b9a0d8" : "#76c8ac";
    const width = clip
      ? Math.ceil((1400 * clip.duration) / (length() || 1))
      : 1400;
    for (let k = 0; k < Math.min(width, 1400); k++) {
      const val = peaks[Math.floor((k / width) * peaks.length)];
      ctx.fillRect(k, 30 - 28 * val, 1, Math.max(1, 56 * val));
    }
  });
}
async function analyze(src) {
  if (levels.has(src)) return;
  try {
    audioBus();
    const blob = await (await fetch(src)).arrayBuffer(),
      buf = await context.decodeAudioData(blob),
      a = buf.getChannelData(0),
      peaks = new Float32Array(1400);
    for (let k = 0; k < a.length; k += 8) {
      const j = Math.floor((k * 1400) / a.length);
      peaks[j] = Math.max(peaks[j], Math.abs(a[k]));
    }
    levels.set(src, peaks);
    waves();
  } catch {}
}
function draw() {
  stop();
  current = null;
  for (const key of ["muted", "locks"]) {
    project[key] = [0, 1, 2].map((i) => project[key]?.[i] === true);
  }
  project.gains = [0, 1, 2].map((i) => {
    const value = project.gains?.[i];
    return Number.isFinite(value) && value >= 0 && value <= 1 ? value : 1;
  });
  project.silent = project.silent === true;
  project.fit = project.fit === true;
  $("preview").classList.toggle("contain", project.fit);
  $("fit").textContent = project.fit ? "Fill" : "Fit";
  updateVolume();
  for (const id of ["trim", "cut", "prev", "next", "play"])
    $(id).disabled = !project.shots.length;

  $("title").textContent = project.name;
  $("shape").value = project.shape;
  scale();
  const total = length() || 1;
  $("undo").disabled = !undo.length;
  $("redo").disabled = !redo.length;
  $("shots").replaceChildren();
  $("film").replaceChildren();
  $("ruler").replaceChildren();
  let drag;
  project.shots.forEach((c, i) => {
    const card = button(
      el("div", {}, media(c), el("small", {}, durationLabel(c.duration))),
      () => select(i),
      "shot",
    );
    card.append(
      el(
        "div",
        { className: "caption" },
        el("span", {}, z(i + 1)),
        el("span", {}, c.name),
      ),
    );
    card.draggable = true;
    card.title = "Double-click to edit or drag to reorder";
    card.ondblclick = edit;
    card.ondragstart = () => (drag = i);
    card.ondragover = (e) => e.preventDefault();
    card.ondrop = (e) => {
      e.preventDefault();
      if (Number.isInteger(drag)) move(drag, i);
    };
    $("shots").append(card);
    const piece = el("button", {
      className: "piece",
      title: c.name,
      ondblclick: edit,
    });
    piece.style.width = (100 * c.duration) / total + "%";
    const count =
      c.type === "video"
        ? 1
        : Math.max(
            1,
            Math.min(
              12,
              Math.round(((c.duration / total) * $("scroll").clientWidth) / 64),
            ),
          );
    for (let k = 0; k < count; k++) {
      const item = media(c);
      item.style.width = 100 / count + "%";
      piece.append(item);
    }
    piece.onclick = (e) => scrub(e);
    $("film").append(piece);
  });
  const step =
    [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600].find(
      (t) => (t / total) * $("lanes").clientWidth > 86,
    ) || Math.ceil(total / 10);
  $("ruler").style.setProperty("--tick", (10 * step) / total + "%");
  for (let t = 0; t < total; t += step) {
    const n = el("span", {}, durationLabel(t));
    n.style.left = (t * 100) / total + "%";
    $("ruler").append(n);
  }
  $("trackNames").replaceChildren(el("span"));
  tracks.forEach((name, i) => {
    const title = button(icon(i ? "Music" : "Film"), () =>
      i ? audioPanel(i - 1) : edit(),
    );
    title.append(name);
    const mute = button(icon(project.muted[i] ? "VolumeX" : "Volume2"), () => {
      project.muted[i] = !project.muted[i];
      changed();
      mute.replaceChildren(icon(project.muted[i] ? "VolumeX" : "Volume2"));
      mute.setAttribute("aria-pressed", String(project.muted[i]));
      paint();
      waves();
    });
    mute.setAttribute("aria-pressed", String(project.muted[i]));
    mute.title = "Mute or unmute " + name;
    const lock = button(icon(project.locks[i] ? "Lock" : "LockOpen"), () => {
      project.locks[i] = !project.locks[i];
      changed();
      draw();
    });
    lock.setAttribute("aria-pressed", String(project.locks[i]));
    lock.title = "Lock or unlock " + name;
    $("trackNames").append(el("div", {}, title, mute, lock));
    if (i) {
      const c = project.tracks[i - 1];
      const player = trackNodes[i - 1];
      if (player?.src !== c?.src) {
        player?.pause();
        trackNodes[i - 1] = c ? new Audio(c.src) : null;
      }
      if (c) void analyze(c.src);
    }
  });
  waves();
  seek(pos);
}
function scrub(e) {
  stop();
  const rect = $("ruler").getBoundingClientRect();
  let at = ((e.clientX - rect.left) * length()) / rect.width;
  if (snap)
    for (let i = 0; i < project.shots.length; i++)
      if ((Math.abs(at - start(i)) * rect.width) / length() < 8) at = start(i);
  seek(at);
}
let importing;
function pick(i) {
  importing = i;
  const field = $("mediaInput");
  field.multiple = i === undefined;
  field.accept =
    i !== undefined
      ? "audio/*"
      : "image/png,image/jpeg,image/webp,video/mp4,video/webm,audio/*";
  field.value = "";
  field.click();
}
export function audioMenu(generate) {
  openPanel(
    "Audio",
    note(
      "Choose a track to add a file or adjust its volume. Both tracks start at the beginning of the video.",
    ),
    ...project.tracks.map((c, i) =>
      button(tracks[i + 1] + " · " + (c?.name || "Add audio"), () => {
        close();
        audioPanel(i);
      }),
    ),
    button("Generate audio with Polireum", generate),
    note(
      "Importing files is free. AI generation requires sign-in and price approval.",
    ),
  );
}
function volumeControls(i) {
  const slider = el("input", {
    type: "range",
    min: 0,
    max: 100,
    value: Math.round(project.gains[i] * 100),
  });
  const desc = el("span", {}, "Volume · " + slider.value + "%");
  slider.oninput = () => (desc.textContent = "Volume · " + slider.value + "%");
  slider.onchange = () => {
    commit();
    project.gains[i] = Number(slider.value) / 100;
    draw();
  };
  return el("label", {}, desc, slider);
}
function audioPanel(i) {
  if (!editable(i + 1)) return;
  const audio = project.tracks[i];
  openPanel(
    tracks[i + 1],
    note(
      audio
        ? audio.name + " · " + durationLabel(audio.duration)
        : "Choose a file from your computer. Playback starts with the first shot and stops at the end of the video.",
    ),
    button(audio ? "Replace audio" : "Import audio", () => pick(i), "accent"),
    ...(audio
      ? [
          volumeControls(i + 1),
          button("Done", close),
          button("Remove audio", () => {
            commit();
            project.tracks[i] = null;
            close();
            draw();
          }),
        ]
      : []),
  );
}
export async function addFile(file, index) {
  copying++;
  try {
    return await importMedia(file, index);
  } finally {
    copying--;
  }
}
async function importMedia(file, index) {
  const kind = file.type.split("/")[0];
  if (index !== undefined && kind !== "audio")
    throw Error("Select a supported audio file for this track.");
  if (kind !== "audio" && project.shots.length >= 500)
    throw Error("A project can hold up to 500 shots.");
  if (
    !["video", "audio", "image"].includes(kind) ||
    file.type.includes("svg") ||
    file.size > 180 * 1024 * 1024
  )
    throw Error("Choose an image, video or audio file under 180 MB.");
  const c = {
    type: kind,
    name: file.name?.slice(0, 60) || "Generation",
    offset: 0,
    src: URL.createObjectURL(file),
    duration: 5,
  };
  if (kind !== "image") {
    const n = el(kind, { preload: "metadata" });
    await new Promise((ok, bad) => {
      n.onloadedmetadata = ok;
      n.onerror = () => bad(Error("Unsupported media."));
      n.src = c.src;
    });
    if (n.duration === Infinity) {
      await new Promise((done) => {
        const id = setTimeout(done, 4000);
        n.ondurationchange = () => {
          clearTimeout(id);
          done();
        };
        n.currentTime = 1e8;
      });
    }
    if (!Number.isFinite(n.duration) || n.duration < 0.1 || n.duration > 86400)
      throw Error("Unsupported duration.");
    c.limit = c.duration = n.duration;
  } else {
    const img = new Image();
    img.src = c.src;
    await img.decode();
  }
  if (kind === "audio") {
    const j =
      index ??
      project.tracks.findIndex((track, i) => !track && !project.locks[i + 1]);
    if (j < 0) {
      URL.revokeObjectURL(c.src);
      close();
      toast(
        "No free audio track. Select an audio lane to replace its file or unlock an empty track.",
      );
      return;
    }
    if (!editable(j + 1)) return;
    commit();
    project.tracks[j] = c;
    project.muted[j + 1] = false;
    project.gains[j + 1] = 1;
    pos = 0;
  } else {
    if (!editable()) return;
    commit();
    pos = length();
    project.shots.push(c);
  }
  close();
  $("previewTab").click();
  draw();
  $("shots").children[selected]?.scrollIntoView({ block: "nearest" });
}
async function files(list) {
  try {
    for (const f of Array.from(list)) await addFile(f, importing);
  } catch (e) {
    close();
    toast(e.message);
  } finally {
    importing = undefined;
  }
}
function manage() {
  const field = el("input", { value: project.name, maxLength: 64 });
  openPanel(
    "Project",
    label("Project name", field),
    button("Rename", () => {
      if (field.value.trim()) {
        commit();
        project.name = field.value.trim();
        close();
        draw();
      }
    }),
    button("Save project to file", store, "accent"),
    button("Open project file", () => {
      $("openInput").value = "";
      $("openInput").click();
    }),
    button("New empty project", () => reset(false)),
    button("Open sample project", () => reset(true)),
    note(
      "Save a project file before you quit. Imported media is embedded. Your login is never included.",
    ),
  );
}
function reset(demo) {
  commit();
  project = demo
    ? sample()
    : {
        name: "Untitled",
        shape: "16:9",
        demo: false,
        shots: [],
        tracks: [null, null],
      };
  pos = demo ? 12.3334 : 0;
  close();
  draw();
  document.dispatchEvent(
    new CustomEvent("projectchange", { detail: { demo } }),
  );
}
function toData(blob) {
  return new Promise((ok, bad) => {
    const r = new FileReader();
    r.onload = () => ok(r.result);
    r.onerror = bad;
    r.readAsDataURL(blob);
  });
}
async function serialize() {
  // Only include editable media and timeline state, never session or generator data.
  const { name, shape, shots, tracks, muted, locks, gains, silent, fit, demo } =
    project;
  const copy = (c) =>
    c && {
      name: c.name,
      type: c.type,
      src: c.src,
      duration: c.duration,
      offset: c.offset,
      ...(Number.isFinite(c.limit) ? { limit: c.limit } : {}),
    };
  const data = structuredClone({
    name,
    shape,
    shots: shots.map(copy),
    tracks: tracks.map(copy),
    muted,
    locks,
    gains,
    silent,
    fit,
    demo: demo === true,
  });
  let bytes = 0;
  for (const c of [...data.shots, ...data.tracks].filter(Boolean))
    if (c.src.startsWith("blob:")) {
      const b = await (await fetch(c.src)).blob();
      bytes += b.size;
      if (bytes > 180 * 1024 * 1024) throw Error();
      c.src = await toData(b);
    }
  const blob = new Blob([JSON.stringify(data)], { type: "application/json" });
  if (blob.size > 255 * 1024 * 1024) throw Error("Project too large");
  return blob;
}
async function store() {
  copying++;
  try {
    save(await serialize(), "Studio.polireum");
    close();
  } catch {
    close();
    toast("Project files support up to 180 MB of embedded media.");
  } finally {
    copying--;
  }
}
async function loadProject(file) {
  copying++;
  try {
    if (file.size > 255 * 1024 * 1024) throw Error();
    const data = JSON.parse(await file.text());
    if (
      ![...$("shape").options].some((o) => o.value === data.shape) ||
      typeof data.name !== "string" ||
      !Array.isArray(data.shots) ||
      data.shots.length > 500 ||
      !Array.isArray(data.tracks) ||
      data.tracks.length !== 2
    )
      throw Error();
    const mediaByData = new Map();
    for (const [i, c] of [...data.shots, ...data.tracks].entries()) {
      const audio = i >= data.shots.length;
      if (audio && c === null) continue;
      if (
        typeof c.name !== "string" ||
        typeof c.src !== "string" ||
        (audio ? c.type !== "audio" : !["video", "image"].includes(c.type)) ||
        !Number.isFinite(c.duration) ||
        c.duration <= 0 ||
        c.duration > 86400 ||
        !Number.isFinite(c.offset) ||
        c.offset < 0
      )
        throw Error();
      if (/^\/scene[1-5]\.webp$/.test(c.src) && c.type === "image") continue;
      if (
        !/^data:(image\/(webp|jpeg|png|avif|gif)|video\/[a-z0-9.-]+|audio\/[a-z0-9.-]+);base64,/i.test(
          c.src,
        ) ||
        !c.src.startsWith("data:" + c.type + "/")
      )
        throw Error();
      // Split pieces of one source share a decoder on continuous playback.
      if (!mediaByData.has(c.src))
        mediaByData.set(
          c.src,
          URL.createObjectURL(await (await fetch(c.src)).blob()),
        );
      c.src = mediaByData.get(c.src);
    }
    commit();
    project = data;
    pos = 0;
    close();
    draw();
    document.dispatchEvent(new Event("projectchange"));
  } catch {
    close();
    toast("Unable to open this project. Choose a Studio project file.");
  } finally {
    copying--;
  }
}
function drawMedia(canvas, n) {
  const w = n.naturalWidth || n.videoWidth,
    h = n.naturalHeight || n.videoHeight;
  if (!w || !h) return;
  const fit = $("preview").classList.contains("contain");
  const scale = (fit ? Math.min : Math.max)(
    canvas.width / w,
    canvas.height / h,
  );
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "black";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(
    n,
    (canvas.width - w * scale) / 2,
    (canvas.height - h * scale) / 2,
    w * scale,
    h * scale,
  );
}
function canvasForExport() {
  const [w, h] = project.shape.split(":").map(Number),
    scale = 1280 / Math.max(w, h);
  return el("canvas", {
    width: 2 * Math.round((w * scale) / 2),
    height: 2 * Math.round((h * scale) / 2),
  });
}
async function record(retry = false) {
  if (!shot() || rendering) return;
  await flushRecovery().catch(() => {});
  if (rendering || !$("modal").open) return;
  stop();
  audioBus();
  const old = pos;
  const canvas = canvasForExport(),
    stream = canvas.captureStream(30);
  const audio = output.stream.getAudioTracks()[0];
  if (
    audio &&
    !project.silent &&
    (project.tracks.some(Boolean) ||
      project.shots.some((c) => c.type === "video"))
  )
    stream.addTrack(audio);
  // Empty tracks must not stall the recorder before a movie's first sound.
  let silence;
  if (stream.getAudioTracks().length) {
    silence = context.createConstantSource();
    silence.offset.value = 0;
    silence.connect(output);
    silence.start();
  }
  const recorder = new MediaRecorder(stream, {
      mimeType:
        retry && MediaRecorder.isTypeSupported("video/webm;codecs=vp8,opus")
          ? "video/webm;codecs=vp8,opus"
          : "video/webm",
      videoBitsPerSecond: 5500000,
    }),
    parts = [];
  const progress = el("progress", { max: length(), value: 0 });
  let cancel = false,
    failed = false;
  openPanel(
    "Exporting WebM",
    note("Keep Studio in front during real-time export."),
    progress,
    button("Cancel", () => {
      cancel = true;
    }),
  );
  $("close").disabled = true;
  rendering = true;
  recorder.ondataavailable = (e) => {
    if (e.data.size) parts.push(e.data);
  };
  recorder.onstop = () => {
    silence?.stop();
    silence?.disconnect();
    stream.getVideoTracks()[0].stop();
    stop();
    seek(old);
    rendering = false;
    if (!cancel && (failed || !parts.length) && !retry) {
      // Some systems lose their encoder during capture. Start over once,
      // keeping the modal open and discarding incomplete chunks.
      toast("Recording paused. Retrying export from the start…");
      record(true).catch(exportFailed);
      return;
    }
    $("close").disabled = false;
    close();
    if (cancel) toast("Export stopped.");
    else if (failed || !parts.length)
      toast("Recording failed. Your project is safe. Try exporting again.");
    else save(new Blob(parts, { type: "video/webm" }), "Studio.webm");
  };
  recorder.onerror = (event) => {
    failed = true;
    console.error(
      "WebM recording failed",
      event.error?.name || "Encoder error",
    );
  };
  seek(0);
  const first = $("preview").firstElementChild;
  if (first.tagName === "IMG") await first.decode().catch(() => {});
  else if (first.readyState < 2)
    await Promise.race([
      new Promise((ok) => (first.onloadeddata = ok)),
      new Promise((ok) => setTimeout(ok, 5000)),
    ]);
  // Wait for the source before starting the recorder clock, especially after seeking.
  const sources = [first, ...trackNodes].filter(
    (n) => n && n.tagName !== "IMG",
  );
  await Promise.all(
    sources.map(async (n) => {
      if (n.readyState >= 2 && !n.seeking) return;
      await new Promise((resolve) => {
        const done = () => {
          clearTimeout(timer);
          n.removeEventListener("loadeddata", done);
          n.removeEventListener("seeked", done);
          resolve();
        };
        const timer = setTimeout(done, 3500);
        n.addEventListener("loadeddata", done);
        n.addEventListener("seeked", done);
      });
    }),
  );
  if (!cancel && stream.getAudioTracks().length) {
    await Promise.race([
      context.resume(),
      new Promise((resolve) => setTimeout(resolve, 3000)),
    ]);
    if (context.state !== "running") {
      silence?.stop();
      silence?.disconnect();
      stream.getVideoTracks()[0].stop();
      throw Error("Audio unavailable");
    }
  }
  drawMedia(canvas, first);
  await new Promise((resolve) => requestAnimationFrame(resolve));
  recorder.start(1000);
  play();
  const paintFrame = () => {
    if (cancel || failed || !playing) {
      if (recorder.state !== "inactive") recorder.stop();
      return;
    }
    progress.value = pos;
    drawMedia(canvas, $("preview").firstElementChild);
    requestAnimationFrame(paintFrame);
  };
  paintFrame();
}
function exportFailed() {
  rendering = false;
  $("close").disabled = false;
  close();
  toast("Video export unavailable on this device.");
}
export function exportPanel() {
  openPanel(
    "Export",
    note(project.name + " · " + length().toFixed(2) + " s · " + project.shape),
    !shot()
      ? note("Add a photo or video to export your timeline.")
      : project.silent
        ? note(
            "Sound is off. This export will be silent. Unmute the speaker under the preview to include sound.",
          )
        : note(
            "Sound included · " +
              (tracks
                .filter(
                  (_, i) =>
                    !project.muted[i] &&
                    project.gains[i] &&
                    (i
                      ? project.tracks[i - 1]
                      : project.shots.some((c) => c.type === "video")),
                )
                .join(", ") || "None"),
          ),
    ...(!shot()
      ? []
      : [
          button(
            "Export timeline · WebM",
            () => record().catch(exportFailed),
            "accent",
          ),
          button("Save current frame · PNG", () => {
            const c = canvasForExport();
            drawMedia(c, $("preview").firstElementChild);
            c.toBlob((b) => {
              if (b) save(b, "Frame.png");
            });
            close();
          }),
        ]),
    button("Save editable project", store),
    note(
      "Keep Studio visible during export. The video renders in real time at up to 1280 pixels on the long edge. Video clips include their original sound if available.",
    ),
  );
}
function updateVolume() {
  $("volume").replaceChildren(icon(project.silent ? "VolumeX" : "Volume2"));
  $("volume").setAttribute("aria-pressed", String(project.silent));
  $("volume").title = project.silent
    ? "Unmute preview and export"
    : "Mute preview and export";
}
function guide() {
  openPanel(
    "Your first video",
    note(
      "1. Choose New project to clear the example, then Import a photo or video. You can also try editing the silent sample.",
    ),
    note(
      "2. Drag shots in the storyboard to reorder. Click the time ruler and choose Split, or double-click a shot to change its duration.",
    ),
    note(
      "3. Click Add audio to import sound. Press Space to play or pause. Muted tracks stay silent in your export.",
    ),
    note(
      "4. Save project to edit later. Choose Export for a finished WebM video. Keep Studio open until it finishes.",
    ),
    note(
      "Local editing is free. To create with AI, sign in, choose a model, write a prompt and review the price before generating.",
    ),
    button("New empty project", () => reset(false), "accent"),
    button("Back to editor", close),
  );
}
export function setupTimeline() {
  $("guide").onclick = guide;
  $("save").onclick = () => {
    stop();
    store();
  };
  $("begin").onclick = () => {
    openPanel(
      "New project",
      note(
        "Save your current project first if you want to keep it. You can also undo this step.",
      ),
      button("New empty project", () => reset(false), "accent"),
      button("Save current project", store),
      button("Cancel", close),
    );
  };
  document
    .querySelectorAll("[data-i]")
    .forEach((i) => i.replaceWith(icon(i.dataset.i)));
  $("modal").oncancel = (e) => {
    if (rendering) e.preventDefault();
  };
  $("close").onclick = close;
  $("home").onclick = $("project").onclick = manage;
  $("assets").onclick = $("add").onclick = () => pick();
  $("mediaInput").onchange = (e) => files(e.target.files);
  $("openInput").onchange = (e) => {
    if (e.target.files.length) loadProject(e.target.files[0]);
  };
  $("export").onclick = exportPanel;
  $("play").onclick = play;
  $("prev").onclick = () => select(selected - 1);
  $("next").onclick = () => select(selected + 1);
  $("trim").onclick = edit;
  $("cut").onclick = split;
  $("snap").onclick = () => {
    $("snap").classList.toggle("on", (snap = !snap));
  };
  $("undo").onclick = () => restore(undo, redo);
  $("redo").onclick = () => restore(redo, undo);
  $("volume").onclick = () => {
    project.silent = !project.silent;
    changed();
    paint();
    updateVolume();
  };
  $("expand").onclick = () => {
    document.body.classList.toggle("focus");
    $("expand").replaceChildren(
      icon(document.body.classList.contains("focus") ? "Minimize" : "Maximize"),
    );
  };
  $("full").onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await $("viewer").requestFullscreen();
    } catch {
      $("expand").click();
    }
  };
  $("shape").onchange = () => {
    commit();
    project.shape = $("shape").value;
    scale();
    document.dispatchEvent(new Event("shapechange"));
  };
  $("fit").onclick = () => {
    project.fit = $("preview").classList.toggle("contain");
    changed();
    $("fit").textContent = project.fit ? "Fill" : "Fit";
  };
  $("zoom").oninput = () => {
    $("lanes").style.width = +$("zoom").value * 100 + "%";
    draw();
  };
  $("zoomIn").onclick = () => {
    $("zoom").stepUp();
    $("zoom").oninput();
  };
  $("zoomOut").onclick = () => {
    $("zoom").stepDown();
    $("zoom").oninput();
  };
  $("ruler").onpointerdown = (e) => {
    $("ruler").setPointerCapture(e.pointerId);
    scrub(e);
  };
  $("ruler").onpointermove = (e) => {
    if ($("ruler").hasPointerCapture(e.pointerId)) scrub(e);
  };
  document.addEventListener("keydown", (e) => {
    if ($("modal").open || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName))
      return;
    if (e.key === "Escape" && document.body.classList.contains("focus"))
      $("expand").click();
    if (e.code === "Space") {
      e.preventDefault();
      play();
    }
    if (e.key === "ArrowLeft") select(selected - 1);
    if (e.key === "ArrowRight") select(selected + 1);
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z")
      $(e.shiftKey ? "redo" : "undo").click();
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      $("save").click();
    }
  });
  new ResizeObserver(scale).observe($("stage"));
  draw();
}
