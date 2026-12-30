import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFileSync,existsSync,mkdirSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {createFixture,ids} from './helpers/initial-inventory-template-fixture.js';
if(process.platform!=='win32'||process.env.EDUXFAC_EXPIRY_BROWSER!=='synthetic-only')throw Error('Explicit synthetic browser test required');
const out=path.resolve(process.env.EDUXFAC_EXPIRY_BROWSER_OUT||'../outputs/expiry-history-20261230'),profile=path.join(out,'browser-'+Date.now());mkdirSync(profile,{recursive:true});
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

 const lot=(await f.query('select id from lotes where producto_id=$1',[ids.productoA])).rows[0].id;
 await ev("state.cashPromptSkipped=true;hideCashWelcome();await showModule('inventory');$('inventorySearch').value='Producto';await loadInventoryProducts()");
 await wait("document.querySelector('[data-expiry-product]')");
 await ev("document.querySelector('[data-expiry-product]').click()");
 await wait("$('lotExpiryDialog').open&&!$('lotExpirySave').disabled");
 assert.equal(await ev("$('lotExpiryLot').options.length"),1);
 assert.match(await ev("$('lotExpiryCurrent').textContent"),/Sin registro/);
 await send('Page.captureScreenshot',{format:'png'}).then(r=>writeFileSync(path.join(out,'expiry-form.png'),Buffer.from(r.data,'base64')));
 check('Inventory action opens the actual lot and its missing expiry');
 await ev("$('lotExpiryValue').value='2028-02-29';$('lotExpiryReason').value='Correccion sintetica de inventario inicial';$('lotExpirySave').click()");
 await wait("!$('appDialogModal').classList.contains('hidden')");
 assert.match(await ev("$('appDialogMessage').textContent"),/2028-02-29/);
 await ev("$('appDialogCancel').click()");
 await wait("$('lotExpiryDialog').open&&!$('lotExpirySave').disabled");
 assert.equal((await f.query('select fecha_vencimiento from lotes where id=$1',[lot])).rows[0].fecha_vencimiento,null);
 check('Cancelling confirmation returns to the draft without changing the lot');
 await ev("$('lotExpirySave').click()");await wait("!$('appDialogModal').classList.contains('hidden')");await ev("$('appDialogAccept').click()");
 await wait("$('lotExpiryStatus').textContent.includes('Vencimiento corregido')&&!$('lotExpirySave').disabled");
 assert.equal((await f.query('select fecha_vencimiento::text fecha from lotes where id=$1',[lot])).rows[0].fecha,'2028-02-29');
 assert.equal((await f.query("select count(*)::int n from auditoria where entidad_id=$1 and accion='CORREGIR_VENCIMIENTO_LOTE'",[lot])).rows[0].n,1);
 check('Saving through the real confirmation persists and audits the date');
 await wait("$('inventoryHistoryRows').textContent.includes('Corrección de vencimiento')");
 assert.match(await ev("$('inventoryHistoryRows').textContent"),/LOTE-A/);
 assert.match(await ev("$('inventoryHistoryRows').textContent"),/Sin registro/);
 assert.match(await ev("$('inventoryHistoryRows').textContent"),/29\/02\/2028/);
 assert.match(await ev("$('inventoryHistoryRows').textContent"),/Usuario A/);
 await ev("saveInventoryHistoryItem({fecha_iso:new Intl.DateTimeFormat('en-CA',{timeZone:'America/Lima',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()),fecha:'Prueba local',producto:'Producto manual',codigo:'LOCAL',tipo:'AUMENTO',cantidad:3,stock_anterior:1,stock_nuevo:4,motivo:'Conteo sintetico',usuario:'Usuario A'});$('inventoryHistoryType').value='VENCIMIENTO';$('inventoryHistoryFind').click()");
 assert.equal(await ev("$('inventoryHistoryRows').rows.length"),1);
 assert.equal(await ev("$('inventoryHistoryRows').rows[0].cells[3].textContent"),'—');
 await ev("window.historyBlob=null;window.originalCreateUrl=URL.createObjectURL;URL.createObjectURL=b=>{window.historyBlob=b;return originalCreateUrl(b)};exportInventoryHistoryCsv()");
 const csv=await ev('await historyBlob.text()');assert.match(csv,/Vencimiento anterior/);assert.match(csv,/29\/02\/2028/);assert.doesNotMatch(csv,/Producto manual/);
 await ev("URL.createObjectURL=originalCreateUrl;$('inventoryHistorySearch').value='no existe';$('inventoryHistoryFind').click()");
 assert.match(await ev("$('inventoryHistoryRows').textContent"),/No hay movimientos/);
 await ev("$('inventoryHistorySearch').value='';$('inventoryHistoryType').value='AUMENTO';$('inventoryHistoryFind').click()");
 assert.match(await ev("$('inventoryHistoryRows').textContent"),/Producto manual/);
 await ev("$('inventoryHistoryType').value='';$('inventoryHistoryFind').click()");
 check('History shows audited dates and actor, preserves manual stock rows, and exports the selected filter');

 await ev("$('lotExpiryValue').value='2029-01-01';$('lotExpiryReason').value='Conflicto sintetico'");
 await f.query("update lotes set fecha_vencimiento='2030-01-01' where id=$1",[lot]);
 await ev("$('lotExpirySave').click()");await wait("!$('appDialogModal').classList.contains('hidden')");await ev("$('appDialogAccept').click()");
 await wait("$('lotExpiryStatus').textContent.includes('Cierra')");assert.equal(await ev("$('lotExpirySave').disabled"),true);
 await ev("$('lotExpiryClose').click();document.querySelector('[data-expiry-product]').click()");await wait("$('lotExpiryValue').value==='2030-01-01'");
 check('A stale form cannot overwrite another correction and reopening loads the current date');
 await ev("$('lotExpiryClose').click();state.branches.find(b=>b.id===state.branchId).rol='Vendedor';renderInventoryRows(inventoryAllRows)");
 assert.equal(await ev("document.querySelectorAll('[data-expiry-product]').length"),0);
 check('Non-administrator inventory rows hide the correction action');

 await send('Page.reload');await wait("typeof state!=='undefined'&&state.user?.empresa_id");
 await ev("state.cashPromptSkipped=true;hideCashWelcome();await showModule('inventory');await loadInventoryProducts()");
 await wait("$('inventoryHistoryRows').textContent.includes('Corrección de vencimiento')");
 check('Reload restores corrections from the server audit');
 await ev("$('inventoryHistoryFind').scrollIntoView({block:'center'})");
 await send('Page.captureScreenshot',{format:'png'}).then(r=>writeFileSync(path.join(out,'history-search-button.png'),Buffer.from(r.data,'base64')));
 await ev("state.branchId="+JSON.stringify(ids.sucursalA2)+";await loadInventoryProducts()");
 assert.doesNotMatch(await ev("$('inventoryHistoryRows').textContent"),/Corrección de vencimiento|Producto manual/);
 check('Switching branch clears the previous branch history');
 assert.deepEqual(exceptions,[]);
 await send('Page.captureScreenshot',{format:'png'}).then(r=>writeFileSync(path.join(out,'browser-final.png'),Buffer.from(r.data,'base64')));
 writeFileSync(path.join(out,'BROWSER_RESULT.json'),JSON.stringify({passed:true,checks,exceptions,syntheticDatabase:true},null,2));
 await send('Browser.close').catch(()=>{});
}catch(e){writeFileSync(path.join(out,'BROWSER_RESULT.json'),JSON.stringify({passed:false,error:e.stack,exceptions,checks},null,2));console.error(e);process.exitCode=1;}
finally{if(ws)ws.close();if(chrome&&chrome.exitCode===null)chrome.kill();await f.close();}
