// Offline Electron interaction test. Never connects to an auth service or a provider.
const { app, BrowserWindow } = require("electron"),
  { once } = require("node:events"),
  assert = require("node:assert/strict");
// CI Macs have no reliable GPU. Exercise Chromium’s software recorder.
app.disableHardwareAcceleration();
app.commandLine.appendSwitch("disable-backgrounding-occluded-windows");
app.commandLine.appendSwitch("disable-renderer-backgrounding");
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
      show: !!process.env.STUDIO_TEST_WAV,
      width: 1586,
      height: 992,
      useContentSize: true,
      webPreferences: {
        offscreen: !process.env.STUDIO_TEST_WAV,
        sandbox: true,
        backgroundThrottling: false,
      },
    });
    const wc = win.webContents;
    if (process.env.STUDIO_TEST_WAV) {
      win.show();
      win.focus();
    }
    wc.on("console-message", (_e, details) => {
      if (details.level === "error")
        console.log("Editor error", details.message?.slice(0, 150));
    });
    wc.session.webRequest.onBeforeSendHeaders((d, cb) =>
      cb({
        requestHeaders: { ...d.requestHeaders, "x-studio-session": "unit" },
      }),
    );
    await win.loadURL("http://127.0.0.1:" + s.address().port + "/");
    const js = (x) => wc.executeJavaScript(x, true);
    const wait = async (x) => {
      for (let i = 0; i < 280; i++) {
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
    await click("guide");
    await js("document.querySelector('#content .accent').click()");
    assert.equal(await js("document.querySelectorAll('.shot').length"), 0);
    assert.equal(await js("!!document.querySelector('#preview .empty')"), true);
    await js(`(async()=>{
      const {addFile}=await import('/timeline.js');
      const photo=await (await fetch('/scene1.webp')).blob();
      await addFile(new File([photo],'Test.webp',{type:'image/webp'}));
      document.querySelector('#trim').click();
      document.querySelector('#content input[type=number]').value='2.4';
      document.querySelector('#content .accent').click();
      document.querySelector('#trackNames > div:nth-of-type(3) button:nth-child(2)').click();
    })()`);
    assert.equal(await js("document.querySelectorAll('.shot').length"), 1);
    assert.equal(
      await js(
        "document.querySelector('#trackNames > div:nth-of-type(3) button:nth-child(2)').getAttribute('aria-pressed')",
      ),
      "true",
    );
    await click("begin");
    await js("document.querySelector('#content .accent').click()");
    assert.equal(
      await js(
        "document.querySelector('#trackNames > div:nth-of-type(3) button:nth-child(2)').getAttribute('aria-pressed')",
      ),
      "false",
    );
    await click("undo");
    assert.equal(
      await js(
        "document.querySelector('#trackNames > div:nth-of-type(3) button:nth-child(2)').getAttribute('aria-pressed')",
      ),
      "true",
    );
    console.log(
      "Quick start, local image, duration, empty timeline and scoped mute passed.",
    );
    // Use an existing, non-musical sound fixture. Nothing is uploaded or retained.
    if (process.env.STUDIO_TEST_WAV) {
      const bytes = require("node:fs").readFileSync(
        process.env.STUDIO_TEST_WAV,
      );
      assert.ok(bytes.length < 3000000);
      await js(`(async()=>{
        const {addFile}=await import('/timeline.js');
        const bytes=Uint8Array.from(atob('${bytes.toString("base64")}'),ch=>ch.charCodeAt(0));
        for(const name of ['First','Second','Extra'])
          await addFile(new File([bytes], name+'.wav',{type:'audio/wav'}));
        const waves=[...document.querySelectorAll('.wave')];
        if(!waves[0].textContent.includes('First.wav')||!waves[1].textContent.includes('Second.wav'))
          throw Error('Existing audio overwritten');
        waves[0].click();
        const level=document.querySelector('#content input[type=range]');
        level.value='65';level.dispatchEvent(new Event('change'));
        document.querySelector('#close').click();
        document.querySelector('#trackNames > div:nth-of-type(3) button:nth-child(2)').click();
        // Intercept only the save click, then analyze the actual MediaRecorder output.
        HTMLAnchorElement.prototype.click=async function(){
          try {
            const file=await (await fetch(this.href)).blob();
            if(this.download.endsWith('.polireum')){
              const data=JSON.parse(await file.text());
              window.savedCheck=[data.gains[1],data.muted[2],data.tracks[1].name];
            } else if(this.download.endsWith('.webm')){
              window.decodeInfo={bytes:file.size};
              setTimeout(()=>{if(!window.mediaCheck)window.mediaCheck={...window.decodeInfo,error:"Audio decode timeout"}},12000);
              const ctx=new OfflineAudioContext(2,1,48000);
              const decoded=await ctx.decodeAudioData(await file.arrayBuffer());
              let peak=0;
              for (const value of decoded.getChannelData(0)) peak=Math.max(peak,Math.abs(value));
              const v=document.createElement("video");
              v.muted=true;
              document.body.append(v);
              window.decodeInfo={bytes:file.size,peak,duration:decoded.duration};
              setTimeout(()=>{ if (!window.mediaCheck) window.mediaCheck={...window.decodeInfo,readyState:v.readyState,width:v.videoWidth,error:"Frame timeout"} },6000);
              await new Promise((resolve,reject)=>{
                v.onloadeddata=resolve;
                v.onerror=()=>reject(Error("Export has no decodable video"));
                v.src=this.href;
                v.preload="auto";
                v.play().catch(reject);
              });
              v.pause();
              const frame=document.createElement("canvas");
              frame.width=32;frame.height=18;
              const pixels=frame.getContext("2d");
              pixels.drawImage(v,0,0,32,18);
              const red=pixels.getImageData(0,0,32,18).data.filter((_,i)=>i%4===0);
              const contrast=Math.max(...red)-Math.min(...red);
              window.mediaCheck={bytes:file.size,peak,duration:decoded.duration,width:v.videoWidth,height:v.videoHeight,contrast};
              v.remove();
            }
          } catch(err){window.mediaCheck={...window.decodeInfo,error:err.message}}
        };
      })()`);
      await click("save");
      await wait("!!window.savedCheck");
      assert.deepEqual(await js("window.savedCheck"), [
        0.65,
        true,
        "Second.wav",
      ]);
      if (process.env.STUDIO_SIMULATE_FAILURE)
        await js(`
        window.attempts=0;
        const startRecording=MediaRecorder.prototype.start;
        MediaRecorder.prototype.start=function(...args){
          startRecording.call(this,...args);
          if(++window.attempts===1) setTimeout(()=>this.dispatchEvent(new Event('error')),320)
        };true
      `);
      await click("export");
      await js("document.querySelector('#content .accent').click()");
      try {
        await wait("!!window.mediaCheck");
      } catch (e) {
        console.error(
          await js(
            "({status:document.querySelector('#toast').textContent,modal:document.querySelector('#heading').textContent,progress:document.querySelector('progress')?.value,decode:window.decodeInfo})",
          ),
        );
        throw e;
      }
      const result = await js("window.mediaCheck");
      if (process.env.STUDIO_SIMULATE_FAILURE)
        assert.equal(await js("window.attempts"), 2);
      console.log("WebM audio analysis", result);
      assert.ok(
        result.bytes > 1000 &&
          result.peak > 0.0001 &&
          result.width === 1280 &&
          result.height === 720 &&
          result.contrast > 30 &&
          Math.abs(result.duration - 2.4) < 0.125,
      );
      console.log(
        "Two tracks, overflow guard, volume, mute, project file and audible WebM passed.",
      );
    }
    s.close();
    app.exit(0);
  })
  .catch((e) => {
    console.error(e);
    app.exit(1);
  });
