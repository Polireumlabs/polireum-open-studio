# Polireum Open Studio

A free, MIT-licensed desktop editor with a storyboard, preview, workflow view, generation controls and a multitrack timeline. Sign in with your Polireum.dev email to spend the same credits as the website. No developer API key is needed. Projects live on your computer.

**[Desktop beta 1.2.0-beta.1](https://github.com/Polireumlabs/polireum-open-studio/releases/tag/v1.2.0-beta.1)** · [Web Studio](https://polireum.dev/studio) · [Previous beta](https://github.com/Polireumlabs/polireum-open-studio/releases/tag/v1.1.0-beta.1) · [Original source release](https://github.com/Polireumlabs/polireum-open-studio/releases/tag/v1.0.0)

## Install

* [Windows x64](https://github.com/Polireumlabs/polireum-open-studio/releases/download/v1.2.0-beta.1/Polireum-Open-Studio-Windows.exe) — open the EXE to install for this user.
* [Mac, Intel or Apple silicon](https://github.com/Polireumlabs/polireum-open-studio/releases/download/v1.2.0-beta.1/Polireum-Open-Studio-Mac.dmg) — open the disk image and drag Studio to Applications.

Windows is unsigned. Mac has an ad hoc signature and is not notarized. If installation is blocked, leave protections on and use [Web Studio](https://polireum.dev/studio). The 1.2 beta has no automatic updates. Download future versions from [Releases](https://github.com/Polireumlabs/polireum-open-studio/releases).

If you used the previous beta's Remember key option, use Disconnect & forget key there before upgrading. This release does not read the old key file. You can revoke an unused key from the website.

## Open Studio 1.3 beta candidate

The links above still point to the previous public beta. That version needs one manual upgrade to get the updater. Save your current project before installing a new build.

* **Quick start** walks you through a first edit. Choose **New project** and **Import**, then drag shots in the storyboard, use the ruler and **Split**, and press Space to preview. Click **Add audio** to import a soundtrack. Each lane starts at the beginning of the video. Set its volume or mute it before exporting.
* **Save project** keeps a permanent editable file. Studio also saves up to three recent recovery copies locally after timeline edits, with a short delay. Choose **Settings → Recover a project** after an interruption. These are rolling snapshots across projects with up to 180 MB of embedded media per copy. Large projects, low disk space and an interruption during a save can prevent recovery of recent edits. Watch for the “Saved locally” status. Keep permanent copies before starting a different project.
* Recovery copies contain imported media, names and timeline settings. They are unencrypted files in the Recovery subfolder of the current operating system user's Studio data directory. They remain on the device after sign-out. People using that same computer account can read them. Unsent prompts, credentials, job history and account balances are excluded.
* **Settings → Check for updates** checks this repository's public releases. Installed apps also check at launch and every six hours. The request goes directly to GitHub and includes no Polireum account, project or session data. The beta accepts newer beta and stable releases. Stable builds skip prereleases. A matching signed update can download in the background. Choose **Restart & update** or **Remind me later**. Save any unsent prompts before restarting. Restart waits for project recovery and is blocked during active exports, transfers and pending or unresolved generation requests.
* **Settings → What’s new** explains changes. The current Windows candidate is unsigned. Mac builds use an ad hoc signature until Developer ID signing and notarization are available. Mac automatic installation needs a signed baseline, so users of an ad hoc beta will need to install a signed Mac build manually.

## Preparing an update

1. Increment the version in both package files. Use the matching GitHub tag `vX.Y.Z` or `vX.Y.Z-beta.N`. Run the native desktop checks. The candidate workflow stages a draft only. The previous public release stays available. Never publish unsigned builder-generated update manifests.
2. For Windows, use the existing approved SignPath workflow on main. Review the signed installer and its freshly computed channel file. The updater checks the installer signature, timestamp, publisher, product and version. An unsigned installer is ineligible for automatic installation.
3. For macOS, use Developer ID Application signing, hardened runtime, notarization and stapling. Build a universal DMG and zip the same stapled application as `Polireum-Open-Studio-Mac.zip`. On the signing Mac, run `node release-feed.cjs signed` against that folder to validate the bundle and write the channel metadata.
4. Attach the final signed installer, Mac DMG and ZIP, and verified channel files to the corresponding GitHub release. Use `beta.yml` and `beta-mac.yml` for betas or `latest.yml` and `latest-mac.yml` for stable versions. Recompute the public checksums from final files. Withhold each platform's manifest until its verified package is ready. Incompatible releases offer a manual GitHub link.
5. Before rollout, test a real signed upgrade from the prior installed version on each supported platform, including postponement, offline launch and project recovery. No signing secrets belong in the repository.

## Using the previously published beta

1. Explore the silent sample storyboard. Open the project title to start a new project, save a file or reopen one. Save before quitting. There is no automatic project sync or autosave.
2. Choose **Sign in**. Enter the email you use at Polireum.dev and the code in your inbox. Verifying a new address creates a new account. On a private Windows or Mac computer, you may select **Remember me**. Use the account menu to refresh your balance, open the web credit store or sign out.
3. Choose Image, Video or Audio and a model. The sample thumbnail is a local preview. For supported models select a generated image or supply a public HTTPS image URL to attach a starting image. Camera direction is added to video prompts. Set the aspect ratio above the preview.
4. **Get price** requests a free quote. Only **Generate** approves paid work with the quoted spending limit. A retry reuses the same job ID key. After an interruption check [Creations](https://polireum.dev/creations) before starting a new job.
5. Check **History** for recent jobs from models opened this session. Save results before links expire. Use **Add to timeline** when the provider allows it. Otherwise open the result, save it, then import via **Assets**.
6. Import local media with Assets or +. Drag shots to reorder, double-click to edit, use the ruler to seek, scissors to split and Space to play. Select Ambience or Score to add or replace an audio file. Sample waveforms are silent design guides. Workflow shows the current generation steps and shortcuts.
7. Export a PNG, a real-time WebM up to 1280 pixels on its longer side, or an editable project including up to 180 MB of local media. Keep the window in front during recording. Project files store the cut and embedded media, not your session, unsent prompts, or account history.

## Code signing policy

**The current Windows beta is unsigned.** We have applied for the Windows installer only. If accepted, the signing arrangement will be **Free code signing provided by [SignPath.io](https://about.signpath.io/), certificate by [SignPath Foundation](https://signpath.org/)**. The certificate would identify SignPath Foundation as publisher. This does not cover individual Electron binaries, the Mac app or earlier releases.

* **Author and reviewer** — [@Polireumlabs](https://github.com/Polireumlabs) maintains the source and build scripts and reviews outside contributions before merging.
* **Release approver** — [@Polireumlabs](https://github.com/Polireumlabs) must check the source commit, workflow and build results before manually approving each request. Team members must use MFA on GitHub and SignPath.
* See the [privacy policy](#privacy-policy) and [Windows signing procedure](SIGNING.md). To uninstall on Windows, go to **Settings → Apps → Installed apps → Polireum Open Studio → Uninstall**.

## Privacy policy

Studio requests its model catalog and public login settings at launch. A private loopback server serves the editor. The desktop process sends your email and verification code to Polireum's Supabase authentication service over HTTPS. Sessions stay in process memory. If requested, an encrypted refresh token is saved using Electron safeStorage on Windows or macOS for automatic reconnection. Sign out before sharing the device. Signing out clears the local login and requests revocation of this session. Imported and saved media remain on your device.

Studio sends your user session to Polireum.dev for your balance, model availability, job status, result history and generation. Quotes include settings and speech text where applicable. Approved jobs include your prompt, spending limit and any chosen reference URL. Result hosts see requests when you download or open media. Online services can see your IP address. Do not submit sensitive content. [Supabase privacy policy](https://supabase.com/privacy).

## Development

Use Node.js 24 and `npm ci`, then `npm run desktop`. The desktop client discovers its public settings at `https://polireum.dev/api/public/desktop`. Signed-in requests use the website's verified user, quote, job and wallet services. No service keys belong in this repository. The standalone command `npm start` is a local editing preview with account operations disabled.

After `npm ci`, run `npm test` for boundary and session tests and `npx electron integration.cjs` for the offline interaction test. Neither needs an account or submits paid work. Build with `npm run dist -- --win nsis --x64` or on macOS `npm run dist -- --mac dmg --universal`. GitHub Actions verifies the built installers prior to the beta release.

## License

[MIT](LICENSE). [Lucide icons](public/LUCIDE.txt), Electron and dependencies retain their respective licenses. The included storyboard uses artwork from the Polireum Open Studio concept.
