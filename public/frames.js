import {
  $,
  el,
  note,
  button,
  label,
  openPanel,
  close,
  shot,
  safeURL,
} from "./timeline.js";

const types = ["image/jpeg", "image/png", "image/webp"];
const limit = 8 * 1024 * 1024;

// Always flatten to one clean frame. Never send EXIF, file names, video or audio.
async function still(source) {
  const w = source.videoWidth || source.width,
    h = source.videoHeight || source.height;
  if (w < 16 || h < 16 || !w || !h) throw Error("Choose a larger picture.");
  const scale = Math.min(1, 4096 / Math.max(w, h));
  const canvas = el("canvas", {
    width: Math.round(w * scale),
    height: Math.round(h * scale),
  });
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((done) =>
    canvas.toBlob(done, "image/jpeg", 0.92),
  );
  if (!blob?.size || blob.size > limit)
    throw Error("Choose a smaller picture.");
  return blob;
}
async function photo(file) {
  if (!file?.size || file.size > limit || !types.includes(file.type))
    throw Error("Choose a JPEG, PNG or WebP up to 8 MB.");
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const head = Array.from(bytes, (n) => n.toString(16).padStart(2, "0")).join(
    "",
  );
  const type = head.startsWith("ffd8ff")
    ? types[0]
    : head.startsWith("89504e470d0a1a0a")
      ? types[1]
      : /^52494646.{8}57454250/.test(head)
        ? types[2]
        : "";
  if (file.type !== type)
    throw Error("This file does not match its image type.");
  const bitmap = await createImageBitmap(file, {
    imageOrientation: "from-image",
  });
  try {
    return await still(bitmap);
  } finally {
    bitmap.close();
  }
}
async function storyboard(scene) {
  if (!scene || scene !== shot()) throw Error("Select a shot first.");
  if (scene.type === "video") {
    const v = $("preview").querySelector("video");
    if (!v || v.src !== scene.src || v.readyState < 2 || v.seeking || !v.paused)
      throw Error("Pause on a loaded video frame and try again.");
    return still(v);
  }
  const image = $("preview").querySelector("img");
  if (
    !image ||
    !image.complete ||
    !image.naturalWidth ||
    image.getAttribute("src") !== scene.src ||
    !/^(blob:|\/scene[1-5]\.webp$)/.test(scene.src)
  )
    throw Error("Wait for the selected shot to load, then try again.");
  return still(image);
}

export function chooseFrame({ model, current, jobs, select }) {
  const scene = shot();
  const err = el("p", { className: "error", role: "alert" });
  const text = button("Use text only", () =>
    apply({ text: true, name: "Text only" }),
  );
  function apply(choice) {
    if (!err.isConnected || !$("modal").open || shot() !== scene) return;
    select({ ...choice, id: crypto.randomUUID() });
    close();
    $("content").replaceChildren();
  }
  if (!model.reference) {
    openPanel(
      "Text-only model",
      err,
      note(
        model.name +
          " cannot use a starting image. Switch to a model marked “Image + text” to keep the person in your shot, or continue without an image.",
      ),
      button("Back to model selection", close, "accent"),
      text,
    );
    return;
  }
  const field = el("input", {
    type: "url",
    value: current?.url || "",
    placeholder: "https://…",
  });
  const file = el("input", {
    type: "file",
    accept: types.join(","),
    hidden: true,
  });
  let busy = false;
  async function prepare(read, name, fromScene = false) {
    if (busy) return;
    busy = true;
    err.textContent = "Preparing locally…";
    for (const b of $("content").querySelectorAll("button")) b.disabled = true;
    try {
      const blob = await read();
      if (!err.isConnected || !$("modal").open || shot() !== scene) return;
      apply({ blob, preview: URL.createObjectURL(blob), name, fromScene });
    } catch (e) {
      err.textContent =
        e.name === "Error"
          ? e.message
          : "This picture could not be read. Try another file.";
    } finally {
      busy = false;
      if (err.isConnected)
        for (const b of $("content").querySelectorAll("button"))
          b.disabled = false;
    }
  }
  file.onchange = () => {
    const f = file.files[0];
    file.value = "";
    if (f) void prepare(() => photo(f), f.name);
  };
  const local =
    scene &&
    button(
      scene.type === "video"
        ? "Use current video frame"
        : "Use selected storyboard shot",
      () =>
        prepare(
          () => storyboard(scene),
          scene.name +
            (scene.type === "video" ? " · " + $("time").textContent : ""),
          true,
        ),
      "accent",
    );
  const useURL = (url, name) => {
    if (
      !safeURL(url) ||
      url.length > 2048 ||
      !url.startsWith("https://") ||
      /[\s"'<>\\]/.test(url)
    )
      err.textContent = "Enter a public HTTPS link.";
    else apply({ url, name });
  };
  openPanel(
    "Starting image",
    ...(scene ? [note("Selected shot · " + scene.name), local] : []),
    button("Upload from computer", () => file.click(), scene ? "" : "accent"),
    file,
    note(
      "JPEG, PNG or WebP up to 8 MB. Only the chosen frame is uploaded when you press Generate. It guides appearance but can’t guarantee an exact match.",
    ),
    err,
    label("Image URL", field),
    button("Use this image", () => useURL(field.value.trim(), "Image URL")),
    ...[...jobs.values()]
      .filter((j) => safeURL(j.image?.url))
      .slice(0, 8)
      .map((j) =>
        button("Use " + j.model + " · " + j.id.slice(0, 6), () =>
          useURL(j.image.url, j.model),
        ),
      ),
    text,
  );
}
