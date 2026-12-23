// Offline Electron interaction test. Never connects to an auth service or a provider.
const { app, BrowserWindow } = require("electron"),
  { once } = require("node:events"),
  assert = require("node:assert/strict");
app.disableHardwareAcceleration();
app
  .whenReady()
  .then(async () => {
    const { createServer } = await import("./server.mjs"),
      { accountClient } = await import("./account.mjs");
    const jobs = [];
    const request = async (url, init) => {
      const d = JSON.parse(init.body || "{}"),
        send = (x, status = 200) => Response.json(x, { status });
      if (!init.body)
        return send({
          version: 1,
          authUrl: "https://example.invalid",
          publishableKey: "sb_publishable_test",
          models: ["video", "image", "audio"].map((kind, i) => ({
            id: kind + "-1",
            kind,
            name: ["Kling 4.0", "HappyWan", "Music V6"][i],
            seconds: i ? [] : [5, 10],
            initial: "1080p",
            resolutions: i === 2 ? [] : ["720p", "1080p"],
            ratios: ["16:9", "1:1"],
            reference: i === 0,
            voices: [],
            instrumental: i === 2,
            maxChars: 500,
          })),
        });
      if (url.endsWith("/verify"))
        return send({
          access_token: "test",
          refresh_token: "fake",
          user: { email: "mb@example.invalid" },
        });
      if (d.action === "overview")
        return send({
          snapshot: { availableCents: 620, heldCents: 0, open: true, jobs: [] },
        });
      if (d.action === "quote")
        return send({
          quote: {
            id: "quote",
            model: d.model,
            generation_open: true,
            total: { amount_cents: 30 },
          },
        });
      if (d.action === "start") {
        jobs.push(d);
        if (jobs.length === 1) return send({}, 502);
        return send({
          job: {
            id: "job",
            model: d.model,
            status: "succeeded",
            charged_cents: 30,
          },
        });
      }
      return send({});
    };
    const s = createServer({
      token: "unit",
      account: accountClient({ request }),
    }).listen(0, "127.0.0.1");
    await once(s, "listening");
    const win = new BrowserWindow({
      show: false,
      width: 1586,
      height: 992,
      useContentSize: true,
      webPreferences: {
        offscreen: true,
        sandbox: true,
        backgroundThrottling: false,
      },
    });
    const wc = win.webContents;
    wc.session.webRequest.onBeforeSendHeaders((d, cb) =>
      cb({
        requestHeaders: { ...d.requestHeaders, "x-studio-session": "unit" },
      }),
    );
    await win.loadURL("http://127.0.0.1:" + s.address().port + "/");
    const js = (x) => wc.executeJavaScript(x, true);
    const wait = async (x) => {
      for (let i = 0; i < 80; i++) {
        if (await js(x)) return;
        await new Promise((ok) => setTimeout(ok, 75));
      }
      throw Error(
        x + " timeout: " + (await js("document.body.innerText.slice(-690)")),
      );
    };
    const click = (id) => js("document.getElementById('" + id + "').click()");
    await wait("document.getElementById('model').value==='video-1'");
    await click("account");
    await js(
      "document.querySelector('input[type=email]').value='mb@example.invalid';document.querySelector('#content .accent').click()",
    );
    await wait("!!document.querySelector('input[autocomplete=one-time-code]')");
    await js(
      "document.querySelector('input[autocomplete=one-time-code]').value='123456';document.querySelector('#content .accent').click()",
    );
    await wait(
      "document.getElementById('balance').innerText.includes('1,240')",
    );
    await click("generate");
    await wait(
      "document.getElementById('generate').innerText.includes('60 credits')",
    );
    await click("generate");
    assert.equal(jobs.length, 0);

    await js(
      "document.getElementById('prompt').dispatchEvent(new Event('input'))",
    );
    assert.match(
      await js("document.getElementById('generate').innerText"),
      /Get price/,
    );
    await click("generate");
    await wait(
      "document.getElementById('generate').innerText.includes('60 credits')",
    );
    await new Promise((ok) => setTimeout(ok, 1000));
    await click("generate");
    await wait(
      "document.getElementById('generate').innerText.includes('Retry')",
    );
    await click("generate");
    await wait(
      "document.getElementById('status').innerText.includes('succeeded')",
    );
    assert.equal(jobs.length, 2);
    assert.deepEqual(jobs[0], jobs[1]);
    assert.equal(jobs[1].job.max_spend_cents, 30);
    await click("cut");
    assert.equal(await js("document.querySelectorAll('.shot').length"), 6);
    await click("undo");
    assert.equal(await js("document.querySelectorAll('.shot').length"), 5);
    await click("workflow");
    await click("previewTab");

    await click("account");
    await js(
      "[...document.querySelectorAll('#content button')].find(b=>b.innerText==='Sign out').click()",
    );
    await wait("document.getElementById('balance').innerText==='Sign in'");
    console.log(
      "Offline sign-in, balance, price invalidation, spend approval, retry, timeline and logout passed.",
    );
    s.close();
    app.exit(0);
  })
  .catch((e) => {
    console.error(e);
    app.exit(1);
  });
