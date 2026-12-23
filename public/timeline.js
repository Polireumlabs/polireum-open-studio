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
  muted = [false, false, false],
  locks = [false, false, false],
  silent = false,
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
let context, output;
function audioBus() {
  if (!context) {
    context = new AudioContext();
    output = context.createMediaStreamDestination();
  }
  if (context.state === "suspended") context.resume().catch(() => {});
}
const connected = new WeakSet();
function wire(n) {
  if (connected.has(n)) return;
  audioBus();
  const source = context.createMediaElementSource(n);
  source.connect(context.destination);
  source.connect(output);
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
  $("time").textContent =
    fmt(pos) + ":" + z(Math.min(23, Math.floor((pos % 1) * 24 + 0.0001)));
  const a = $("preview");
  if (current !== shot()) {
    a.querySelector("video")?.pause();
    current = shot();
    a.replaceChildren(
      ...(current
        ? [media(current)]
        : [button("Add a shot", () => $("add").click())]),
    );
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
    n.muted = silent || muted[i];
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
  if (!shot()) return;
  audioBus();
  if (pos >= length()) seek(0);
  playing = true;
  started = performance.now() - pos * 1000;
  $("play").replaceChildren(icon("Pause"));
  tick();
}
function commit() {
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
  project = old.project;
  pos = old.pos;
  draw();
  document.dispatchEvent(new Event("shapechange"));
}
function editable(i = 0) {
  if (locks[i]) {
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
    if (!clip || !peaks)
      w.append(
        el(
          "small",
          {},
          clip
            ? clip.name
            : project.demo
              ? "Sample · Add audio"
              : "+ Add audio",
        ),
      );
    w.onclick = () => audioPanel(i);
    ctx.fillStyle = i ? "#b9a0d8" : "#76c8ac";
    const width = clip
      ? Math.ceil((1400 * clip.duration) / (length() || 1))
      : 1400;
    for (let k = 0; k < Math.min(width, 1400); k++) {
      // Decorative sample guides only. Imported tracks use decoded channel peaks.
      const val = peaks
        ? peaks[Math.floor((k / width) * peaks.length)]
        : project.demo && !clip
          ? (0.13 +
              0.43 *
                Math.pow(Math.sin(k * 0.011 + i) * Math.cos(k * 0.057), 2)) *
            (1 + Math.sin(k * k * 1.26) * 0.8)
          : 0.018;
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
  current = undefined;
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
      el("div", {}, media(c), el("small", {}, fmt(c.duration))),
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
    const n = el("span", {}, fmt(t));
    n.style.left = (t * 100) / total + "%";
    $("ruler").append(n);
  }
  $("trackNames").replaceChildren(el("span"));
  tracks.forEach((name, i) => {
    const title = button(icon(i ? "Music" : "Film"), () =>
      i ? audioPanel(i - 1) : edit(),
    );
    title.append(name);
    const mute = button(icon(muted[i] ? "VolumeX" : "Volume2"), () => {
      muted[i] = !muted[i];
      draw();
    });
    mute.title = "Mute or unmute " + name;
    const lock = button(icon(locks[i] ? "Lock" : "LockOpen"), () => {
      locks[i] = !locks[i];
      draw();
    });
    lock.title = "Lock or unlock " + name;
    $("trackNames").append(el("div", {}, title, mute, lock));
    if (i) {
      const c = project.tracks[i - 1];
      trackNodes[i - 1]?.pause();
      trackNodes[i - 1] = c ? new Audio(c.src) : null;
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
function audioPanel(i) {
  if (!editable(i + 1)) return;
  const audio = project.tracks[i];
  openPanel(
    tracks[i + 1],
    note(
      audio
        ? audio.name + " · " + fmt(audio.duration)
        : "Add an audio file to play with the timeline. Sample guides are silent.",
    ),
    button(audio ? "Replace audio" : "Import audio", () => pick(i), "accent"),
    ...(audio
      ? [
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
  const kind = file.type.split("/")[0];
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
    if (!Number.isFinite(n.duration) || n.duration < 0.1)
      throw Error("Unsupported duration.");
    c.limit = c.duration = n.duration;
  } else {
    const img = new Image();
    img.src = c.src;
    await img.decode();
  }
  if (kind === "audio") {
    const j = index ?? (project.tracks[0] ? 1 : 0);
    if (!editable(j + 1)) return;
    commit();
    project.tracks[j] = c;
  } else {
    if (!editable()) return;
    commit();
    pos = length();
    project.shots.push(c);
  }
  close();
  draw();
  $("shots").children[selected]?.scrollIntoView({ block: "nearest" });
}
async function files(list) {
  try {
    for (const f of list) await addFile(f, importing);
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
  locks = [false, false, false];
  close();
  draw();
}
function toData(blob) {
  return new Promise((ok, bad) => {
    const r = new FileReader();
    r.onload = () => ok(r.result);
    r.onerror = bad;
    r.readAsDataURL(blob);
  });
}
async function store() {
  const data = structuredClone(project);
  let bytes = 0;
  try {
    for (const c of [...data.shots, ...data.tracks].filter(Boolean))
      if (c.src.startsWith("blob:")) {
        const b = await (await fetch(c.src)).blob();
        bytes += b.size;
        if (bytes > 180 * 1024 * 1024) throw Error();
        c.src = await toData(b);
      }
    save(
      new Blob([JSON.stringify(data)], { type: "application/json" }),
      "Studio.polireum",
    );
    close();
  } catch {
    close();
    toast("Project files support up to 180 MB of embedded media.");
  }
}
async function loadProject(file) {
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
      c.src = URL.createObjectURL(await (await fetch(c.src)).blob());
    }
    commit();
    project = data;
    pos = 0;
    close();
    draw();
  } catch {
    close();
    toast("Unable to open this project. Choose a Studio project file.");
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
async function record() {
  if (!shot() || rendering) return;
  stop();
  audioBus();
  const old = pos;
  const canvas = canvasForExport(),
    stream = canvas.captureStream(30);
  const audio = output.stream.getAudioTracks()[0];
  if (
    audio &&
    !silent &&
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
      mimeType: "video/webm",
      videoBitsPerSecond: 5500000,
    }),
    parts = [];
  const progress = el("progress", { max: length(), value: 0 });
  let cancel = false;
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
    $("close").disabled = false;
    close();
    if (!cancel && parts.length)
      save(new Blob(parts, { type: "video/webm" }), "Studio.webm");
    else toast("Export stopped.");
  };
  recorder.onerror = () => {
    cancel = true;
  };
  seek(0);
  const first = $("preview").firstElementChild;
  if (first.tagName === "IMG") await first.decode().catch(() => {});
  else if (first.readyState < 2)
    await Promise.race([
      new Promise((ok) => (first.onloadeddata = ok)),
      new Promise((ok) => setTimeout(ok, 5000)),
    ]);
  recorder.start(1000);
  play();
  const paintFrame = () => {
    if (cancel || !playing) {
      if (recorder.state !== "inactive") recorder.stop();
      return;
    }
    progress.value = pos;
    drawMedia(canvas, $("preview").firstElementChild);
    requestAnimationFrame(paintFrame);
  };
  paintFrame();
}
export function exportPanel() {
  openPanel(
    "Export",
    note(project.name + " · " + fmt(length()) + " · " + project.shape),
    ...(!shot()
      ? []
      : [
          button(
            "Export timeline · WebM",
            () =>
              record().catch(() => {
                rendering = false;
                $("close").disabled = false;
                close();
                toast("Video export unavailable on this device.");
              }),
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
      "Video renders in real time at up to 1280 pixels on the long edge. Sample audio guides are silent. Unmute imported tracks to include them.",
    ),
  );
}
export function setupTimeline() {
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
    silent = !silent;
    paint();
    $("volume").replaceChildren(icon(silent ? "VolumeX" : "Volume2"));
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
    $("fit").textContent = $("preview").classList.toggle("contain")
      ? "Fill"
      : "Fit";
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
    if ((e.metaKey || e.ctrlKey) && e.key === "z") $("undo").click();
  });
  new ResizeObserver(scale).observe($("stage"));
  draw();
}
