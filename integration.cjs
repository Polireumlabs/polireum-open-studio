const {app, BrowserWindow}=require('electron');
const assert=require("node:assert/strict");
const {once}=require("node:events");
const http=require("node:http");
app.disableHardwareAcceleration();
app.whenReady().then(async()=>{
 const {createServer}=await import("./server.mjs");
 const jobs=[];
 const mock=http.createServer(async(req,res)=>{
   let raw="";for await(const c of req) raw+=c;
   const json=d=>res.end(JSON.stringify(d)), u=req.url.split('/').pop();
   if (u==='models') return json({data:['image','video','audio'].map((modality,i)=>({name:['Studio Image','Studio Video','Studio Music'][i],id:modality+'-1',modality,modes:['text-to-video'],available:true,pricing:{rates:[{option:'1k'}]},resolutions:['720p'],durations_seconds:[5]}))});
   if(u==='account') return json({balance:{available_cents:480}});
   if(u==='quotes') return json({id:'abc',total:{amount_cents:15}});
   jobs.push([req.headers['idempotency-key'],JSON.parse(raw)]);
   if(jobs.length===1) res.statusCode=502;
   json({status:'succeeded',id:'foo',model:'image-1',charged_cents:15});
 }).listen(0,'127.0.0.1');await once(mock,'listening');
 const server=createServer({port:0,api:'http://127.0.0.1:'+mock.address().port+'/v1'}).listen(0,'127.0.0.1');await once(server,'listening');
 const win=new BrowserWindow({width:1150,height:780,useContentSize:true,show:false,webPreferences:{offscreen:true,sandbox:true,backgroundThrottling:false}});
 const wc=win.webContents;win.setContentSize(1150,780);
 await win.loadURL('http://127.0.0.1:'+server.address().port+'/');
 const run=s=>wc.executeJavaScript(s);
 const wait=async s=>{for(let i=0;i<140;i++){if(await run(s))return;await new Promise(r=>setTimeout(r,30))}throw Error('Timeout '+s+' '+await run('document.body.innerText'))};
 await run('window.el=id=>document.getElementById(id);true');
 await wait("el('model').value");await new Promise(r=>setTimeout(r,350));
 await run("el('key').value='mock-test-only';el('check').click()");
 await wait("!el('refresh').hidden");
 for (const kind of ['video','audio','image']) {
   await run(`document.querySelector('[data-kind="${kind}"]').click();el('prompt').value='';el('prompt').dispatchEvent(new Event('input'));el('example').click();el('quote').click()`);
   await wait("!el('approve').hidden");
   assert.ok(await run("el('approve').disabled && el('prompt').value.length>0"));
   assert.ok(await run("el('prompt').value='New';el('prompt').dispatchEvent(new Event('input'));el('approve').hidden"));
 }
 assert.equal(jobs.length,0);
 await run("el('quote').click()");await wait("!el('approve').disabled");await run("el('approve').click()");
 await wait("el('approve').innerText.includes('Retry')");await run("el('approve').click()");await wait("el('jobs').children.length===1");
 assert.deepEqual(jobs[0],jobs[1]);assert.equal(jobs[0][1].max_spend_cents,15);assert.equal(jobs.length,2);
 await run("el('forget').click()");await wait("!el('key').value && !el('jobs').children.length");
 for (const width of [680,900,1150,340]) {win.setContentSize(width,720);await wait("document.body.scrollWidth<=window.innerWidth && window.innerWidth==="+width)}
 console.log('PASS: mock onboarding, 3 prompt types, quote invalidation, double-click protection, retry, disconnect, 4 widths');app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});
