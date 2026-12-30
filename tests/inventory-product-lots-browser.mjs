import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFileSync,existsSync,mkdirSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {createFixture,ids} from './helpers/initial-inventory-template-fixture.js';
if(process.platform!=='win32'||process.env.EDUXFAC_EXPIRY_BROWSER!=='synthetic-only')throw Error('Explicit synthetic browser test required');
const out=path.resolve(process.env.EDUXFAC_EXPIRY_BROWSER_OUT||'../outputs/inventory-all-lots-20261230'),profile=path.join(out,'browser-'+Date.now());mkdirSync(profile,{recursive:true});
const f=await createFixture(),exceptions=[],checks=[];let chrome,ws,counter=0;const pending=new Map(),sleep=ms=>new Promise(r=>setTimeout(r,ms));
try{
 let stderr='';chrome=spawn('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',['--headless=new','--disable-gpu','--disable-background-networking','--disable-sync','--no-first-run','--no-default-browser-check','--remote-debugging-port=0','--remote-debugging-address=127.0.0.1','--user-data-dir='+profile,'about:blank'],{windowsHide:true,stdio:['ignore','ignore','pipe']});chrome.stderr.on('data',b=>stderr+=b);
 for(let i=0;i<150&&!existsSync(path.join(profile,'DevToolsActivePort'));i++){if(chrome.exitCode!==null)throw Error(stderr.slice(-1000));await sleep(100);}
 const port=readFileSync(path.join(profile,'DevToolsActivePort'),'utf8').split('\n')[0].trim(),targets=await(await fetch('http://127.0.0.1:'+port+'/json/list')).json();
 ws=new WebSocket(targets.find(x=>x.type==='page').webSocketDebuggerUrl);await new Promise((ok,no)=>{ws.addEventListener('open',ok,{once:true});ws.addEventListener('error',no,{once:true});});
 ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);if(p){pending.delete(m.id);m.error?p.reject(Error(JSON.stringify(m.error))):p.resolve(m.result);}}else if(m.method==='Runtime.exceptionThrown')exceptions.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);});
 const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++counter;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));setTimeout(()=>{if(pending.has(id)){pending.delete(id);reject(Error(method+' timeout'));}},20000).unref();});
 async function ev(expression){const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,replMode:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result?.value;}
 async function wait(expression){for(let i=0;i<120;i++){if(await ev(expression))return;await sleep(100);}throw Error('UI timeout '+expression+' '+JSON.stringify(await ev("({paid:document.getElementById('expensePaid')?.textContent,status:document.getElementById('expenseStatus')?.textContent,report:document.getElementById('repStatus')?.textContent,hidden:document.getElementById('managementExpenses')?.hidden})")));}
 const check=(name)=>{checks.push(name);console.log('PASS '+name);};
 await send('Runtime.enable');await send('Page.enable');await send('Emulation.setDeviceMetricsOverride',{width:1600,height:1100,deviceScaleFactor:1,mobile:false});
 await send('Page.navigate',{url:f.base});await wait("document.readyState==='complete'");await ev('localStorage.setItem("bw_token",'+JSON.stringify(f.tokenA)+')');await send('Page.reload');await wait("typeof state!=='undefined'&&state.user?.empresa_id&&window.managementExpenses");
 await wait("loadedModules.has('cash')&&loadedModules.has('sales')");


 const lot=(await f.query("update lotes set fecha_vencimiento='2028-02-29' where producto_id=$1 returning id",[ids.productoA])).rows[0].id;
 for(const [number,expiry,qty] of [['SEGUNDO','2040-12-31',3],['AGOTADO','2027-01-01',0],[null,null,2]])await f.query('insert into lotes(producto_id,sucursal_id,numero_lote,fecha_vencimiento,cantidad_inicial,cantidad_disponible) values($1,$2,$3,$4,$5,$5)',[ids.productoA,ids.sucursalA,number,expiry,qty]);
 await f.query("insert into lotes(producto_id,sucursal_id,numero_lote,fecha_vencimiento,cantidad_inicial,cantidad_disponible) values($1,$2,'OTRA SUCURSAL','2030-01-01',1,1)",[ids.productoA,ids.sucursalA2]);
 await ev("state.cashPromptSkipped=true;hideCashWelcome();await showModule('inventory');$('inventorySearch').value='Producto';await loadInventoryProducts()");
 await wait("document.querySelectorAll('#inventoryRows .inventory-lot-detail').length===4");
 const text=await ev("$('inventoryRows').rows[0].cells[1].textContent");
 for(const value of ['LOTE-A','29/02/2028','SEGUNDO','31/12/2040','AGOTADO','01/01/2027','Sin número','Sin registro'])assert.ok(text.includes(value),value);
 assert.equal(await ev("$('inventoryRows').rows[0].cells[2].textContent"),'15');
 assert.doesNotMatch(text,/OTRA SUCURSAL/);
 check('All dated, depleted, distant, and undated lots appear below the product name without another branch data');
 await ev("document.querySelector('[data-expiry-product]').click()");await wait("$('lotExpiryDialog').open&&!$('lotExpirySave').disabled");
 await ev("$('lotExpiryLot').value="+JSON.stringify(lot)+";$('lotExpiryLot').dispatchEvent(new Event('change'));$('lotExpiryValue').value='2029-02-01';$('lotExpiryReason').value='Correccion sintetica de fecha';$('lotExpirySave').click()");
 await wait("!$('appDialogModal').classList.contains('hidden')");await ev("$('appDialogAccept').click()");
 await wait("$('lotExpiryStatus').textContent.includes('Vencimiento corregido')&&!$('lotExpirySave').disabled");
 await ev("$('lotExpiryClose').click()");
 assert.ok((await ev("$('inventoryRows').rows[0].cells[1].textContent")).includes('01/02/2029'));
 assert.equal(await ev("document.querySelectorAll('#inventoryRows .inventory-lot-detail').length"),4);
 check('Saving an expiry correction refreshes the corresponding lot line and retains all other lots');
 const role=(await f.query("select id from roles where nombre='Cajero / Vendedor'")).rows[0].id;
 await f.query('update usuario_sucursal set rol_id=$2 where usuario_id=$1',[ids.usuarioA,role]);
 await f.query("insert into usuario_permisos(usuario_id,modulo,puede_ver) values($1,'inventory',true)",[ids.usuarioA]);
 await ev("state.branches.forEach(b=>b.rol='Cajero / Vendedor');await window.refreshSelfPermissions();updateChrome();await loadInventoryProducts()");
 assert.equal(await ev("document.querySelectorAll('#inventoryRows .inventory-lot-detail').length"),4);
 assert.equal(await ev("document.querySelectorAll('[data-expiry-product],[data-cost-product]').length"),0);
 await ev("$('inventoryRows').scrollIntoView({block:'center'})");
 await send('Page.captureScreenshot',{format:'png'}).then(r=>writeFileSync(path.join(out,'all-lots-under-name.png'),Buffer.from(r.data,'base64')));
 check('Inventory-only sellers can read all lot dates without modification permission');
 assert.deepEqual(exceptions,[]);
 await send('Page.captureScreenshot',{format:'png'}).then(r=>writeFileSync(path.join(out,'browser-final.png'),Buffer.from(r.data,'base64')));
 writeFileSync(path.join(out,'BROWSER_RESULT.json'),JSON.stringify({passed:true,checks,exceptions,syntheticDatabase:true},null,2));
 await send('Browser.close').catch(()=>{});
}catch(e){writeFileSync(path.join(out,'BROWSER_RESULT.json'),JSON.stringify({passed:false,error:e.stack,exceptions,checks},null,2));console.error(e);process.exitCode=1;}
finally{if(ws)ws.close();if(chrome&&chrome.exitCode===null)chrome.kill();await f.close();}
