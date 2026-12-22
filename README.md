# Polireum Open Studio

Create images, videos, music and speech from text. The app is free and open source. Generation runs online and uses Polireum credits after you approve a price.

**[Download the desktop beta](https://github.com/Polireumlabs/polireum-open-studio/releases/tag/v1.1.0-beta.1)** · [Use Studio in your browser](https://polireum.dev/studio) · [Original v1.0.0](https://github.com/Polireumlabs/polireum-open-studio/releases/tag/v1.0.0)

## Install

Choose the installer under **Assets**. You don't need the source ZIP, Node.js or a terminal to use the desktop app.

| Computer | Download | What to do |
| --- | --- | --- |
| Windows x64 | [Windows installer](https://github.com/Polireumlabs/polireum-open-studio/releases/download/v1.1.0-beta.1/Polireum-Open-Studio-Windows.exe) | Open the EXE. Studio installs for your account and launches. Open it again from Start. |
| Mac with Apple silicon or Intel | [Universal Mac disk image](https://github.com/Polireumlabs/polireum-open-studio/releases/download/v1.1.0-beta.1/Polireum-Open-Studio-Mac.dmg) | Open the DMG, drag Studio to Applications, then open it from there. |

**Beta signing status** — Windows has no publisher signature. The Mac app has an ad hoc signature and has not been notarized by Apple. Your computer may warn you or block launch. If that happens, keep the protection enabled and [open Studio in your browser](https://polireum.dev/studio). Download only from this repository. SHA256SUMS.txt is included with the release.

## Make your first creation

1. Click **Get an API key**. Sign into Polireum in your browser, create a key and copy it.
2. Paste the key in Studio and click **Connect**. The app shows your balance. On your own computer, you can check **Remember my key** before connecting.
3. Choose **Image**, **Video** or **Audio** and a model. Write a prompt or select **Try an example**.
4. Click **Get price** for a free quote. Check the cost in credits and dollars. Only **Approve and generate** submits a paid job.
5. Open the result in your browser and save the file before its link expires. The app shows this session's creations only.

If a request loses its connection, use **Retry same request**. Studio reuses the same job key and price limit. Before submitting a fresh job after restarting, check your account history to avoid paying twice.

## Code signing policy

**The current Windows beta is unsigned.** We are preparing an application for the Windows installer only. If accepted, the signing arrangement will be **Free code signing provided by [SignPath.io](https://about.signpath.io/), certificate by [SignPath Foundation](https://signpath.org/)**. The certificate would identify SignPath Foundation as publisher. This does not cover individual Electron binaries, the Mac app or earlier releases.

* **Author and reviewer** — [@Polireumlabs](https://github.com/Polireumlabs) maintains the source and build scripts and reviews outside contributions before merging.
* **Release approver** — [@Polireumlabs](https://github.com/Polireumlabs) must check the source commit, workflow and build results before manually approving each request. Team members must use MFA on GitHub and SignPath.
* See the [privacy policy](#privacy-policy) and [Windows signing procedure](SIGNING.md). To uninstall on Windows, go to **Settings → Apps → Installed apps → Polireum Open Studio → Uninstall**.

## Privacy policy

Studio fetches the public model list from Polireum at launch. Connecting sends your key to Polireum to check your account. If you saved a key, Studio reconnects automatically. Use **Disconnect & forget key** to stop automatic reconnection. Price requests send your model and settings. Approving a job sends your prompt, quote and spending limit to the service. Studio checks the status of submitted jobs. Online services can see your IP address. Opening or previewing media contacts the host of the result link. Avoid including sensitive information in prompts.


The desktop app runs the workspace on a private loopback port. It forwards approved API requests to https://polireum.dev/v1. Media previews load from HTTPS result links. The API key stays in memory unless you explicitly enable remembering it. On Windows and Mac that option uses Electron safeStorage with OS-backed encryption. Use **Disconnect & forget key** before uninstalling or sharing a computer. Removing a local key does not revoke it in your dashboard.

## For developers

Run the browser version with Node.js 20+ and `node server.mjs`, then visit http://localhost:4173. It needs no npm packages and never saves keys. Set POLIREUM_API_BASE to an HTTP mock on localhost or 127.0.0.1 with path /v1 for local CLI testing. The packaged app ignores this setting.

For desktop development use Node.js 24 and `npm ci`, then `npm run desktop`. Run `npm test` for server tests and `npx electron integration.cjs` for the mock interaction test. No live key is required. The mock test is separate from the packaged application.

* Windows build — `npm run dist -- --win nsis --x64`
* Universal Mac build on macOS — `npm run dist -- --mac dmg --universal`

Installers are written to dist. Desktop releases are built on GitHub-hosted Windows and Mac runners. Test any changes with a manual build before publishing another beta. There is no automatic updater. Check [Releases](https://github.com/Polireumlabs/polireum-open-studio/releases) for new versions.

## License

[MIT](LICENSE). Electron and bundled dependencies retain their own licenses.
