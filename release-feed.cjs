// Generate a single-file update manifest only after platform verification.
// Run on the matching native host after signing, before publishing a release.
const fs = require("node:fs/promises"),
  path = require("node:path"),
  os = require("node:os");
const { createHash } = require("node:crypto");
const run = require("node:util").promisify(
  require("node:child_process").execFile,
);
const { version } = require("./package.json");
const { verifyWindows } = require("./updates.cjs");
async function main() {
  const folder = path.resolve(process.argv[2] || "signed");
  const mac = process.platform === "darwin";
  const file = mac
    ? "Polireum-Open-Studio-Mac.zip"
    : "Polireum-Open-Studio-Windows.exe";
  const target = path.join(folder, file);
  const channel = version.includes("-beta.") ? "beta" : "latest";
  const output = path.join(folder, channel + (mac ? "-mac" : "") + ".yml");
  if (!/^\d+\.\d+\.\d+(-beta\.\d+)?$/.test(version))
    throw Error("Unexpected release version");
  if (mac) {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "studio-check-"));
    try {
      await run("/usr/bin/ditto", ["-x", "-k", target, dir]);
      const bundle = path.join(dir, "Polireum Open Studio.app");
      await run("/usr/bin/codesign", [
        "--verify",
        "--deep",
        "--strict",
        '-R=anchor apple generic and identifier "dev.polireum.openstudio" and certificate leaf[field.1.2.840.113635.100.6.1.13] exists',
        bundle,
      ]);
      await run("/usr/sbin/spctl", ["--assess", "--type", "execute", bundle]);
      await run("/usr/bin/xcrun", ["stapler", "validate", bundle]);
      const { stdout } = await run("/usr/libexec/PlistBuddy", [
        "-c",
        "Print :CFBundleShortVersionString",
        path.join(bundle, "Contents", "Info.plist"),
      ]);
      if (stdout.trim() !== version) throw Error("Wrong Mac version");
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  } else {
    await verifyWindows(target, version);
  }
  const data = await fs.readFile(target);
  const sha512 = createHash("sha512").update(data).digest("base64");
  const manifest = {
    version,
    files: [{ url: file, sha512, size: data.length }],
    path: file,
    sha512,
    releaseDate: new Date().toISOString(),
  };
  // JSON is a safe subset of YAML.
  await fs.writeFile(output, JSON.stringify(manifest, null, 2) + "\n", {
    flag: "wx",
  });
  console.log("Verified update metadata written to " + output);
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
