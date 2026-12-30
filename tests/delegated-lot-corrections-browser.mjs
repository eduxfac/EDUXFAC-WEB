import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFileSync,existsSync,mkdirSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {createFixture,ids,PASSWORD} from './helpers/initial-inventory-template-fixture.js';
if(process.platform!=='win32'||process.env.EDUXFAC_EXPIRY_BROWSER!=='synthetic-only')throw Error('Explicit synthetic browser test required');
const out=path.resolve(process.env.EDUXFAC_EXPIRY_BROWSER_OUT||'../outputs/delegated-lot-edits-20261230'),profile=path.join(out,'browser-'+Date.now());mkdirSync(profile,{recursive:true});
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


 const seller=randomUUID(),role=(await f.query("select id from roles where nombre='Cajero / Vendedor'")).rows[0].id;
 await f.query("insert into usuarios(id,empresa_id,nombre,usuario,password_hash) select $1,empresa_id,'Vendedor autorizado','delegado',password_hash from usuarios where id=$2",[seller,ids.usuarioA]);
 await f.query('insert into usuario_sucursal(usuario_id,sucursal_id,rol_id) values($1,$2,$3)',[seller,ids.sucursalA,role]);
 const lot=(await f.query('update lotes set costo_unitario=4.29 where producto_id=$1 returning *',[ids.productoA])).rows[0];
 await ev('state.cashPromptSkipped=true;hideCashWelcome();await openUserPermissions('+JSON.stringify(seller)+')');
 await wait("$('cfgPermUser').value==="+JSON.stringify(seller)+"&&document.querySelector('[data-perm-module=lotExpiryEdit]')");
 assert.equal(await ev("document.querySelector('[data-perm-module=lotExpiryEdit]').checked"),false);
 assert.equal(await ev("document.querySelector('[data-perm-module=purchaseCostEdit]').checked"),false);
 assert.equal(await ev("document.querySelectorAll('[data-perm-module=lotExpiryEdit]').length"),1);
 await ev("document.querySelector('[data-perm-module=lotExpiryEdit]').click();document.querySelector('[data-perm-module=purchaseCostEdit]').click();$('saveUserPermissions').click()");
 await wait("$('cfgPermStatus').textContent.includes('Permisos guardados')");
 assert.equal(await ev("document.querySelector('[data-perm-module=inventory][data-perm-action=editar]').checked"),false);
 await ev("$('cfgPermRows').lastElementChild.scrollIntoView({block:'end'})");
 await send('Page.captureScreenshot',{format:'png'}).then(r=>writeFileSync(path.join(out,'permission-options.png'),Buffer.from(r.data,'base64')));
 check('Administrator sees two optional independent correction checkboxes and saves them without inventory editing');
 const login=await f.request('/api/auth/login',{method:'POST',body:{usuario:'delegado',password:PASSWORD,empresa_codigo:'EMPRESA-A'}});assert.ok(login.data.token);
 await ev('localStorage.setItem("bw_token",'+JSON.stringify(login.data.token)+')');await send('Page.reload');await wait("typeof state!=='undefined'&&state.user?.nombre==='Vendedor autorizado'");
 await ev("state.cashPromptSkipped=true;hideCashWelcome();await showModule('inventory');$('inventorySearch').value='Producto';await loadInventoryProducts()");
 await wait("document.querySelector('[data-expiry-product]')&&document.querySelector('[data-cost-product]')");
 assert.equal(await ev('state.permissions.inventory.editar'),false);
 assert.equal(await ev('state.permissions.productsAdmin.editar'),false);
 assert.equal(await ev("document.querySelector('[data-set-stock]').disabled"),true);
 await ev("document.querySelector('[data-expiry-product]').click()");await wait("$('lotExpiryDialog').open&&!$('lotExpirySave').disabled");
 await ev("$('lotExpiryValue').value='2028-02-29';$('lotExpiryReason').value='Vencimiento corregido por vendedor';$('lotExpirySave').click()");await wait("!$('appDialogModal').classList.contains('hidden')");await ev("$('appDialogAccept').click()");await wait("$('lotExpiryStatus').textContent.includes('Vencimiento corregido')&&!$('lotExpirySave').disabled");
 assert.equal((await f.query('select fecha_vencimiento::text fecha from lotes where id=$1',[lot.id])).rows[0].fecha,'2028-02-29');
 await ev("$('lotExpiryClose').click();document.querySelector('[data-cost-product]').click()");await wait("$('purchaseCostDialog').open&&!$('paCostFields').hidden");
 assert.match(await ev("$('paCostCurrent').textContent"),/4.29/);
 await ev("$('paCostValue').value='1.025';$('paCostReason').value='Costo corregido por vendedor';$('paCostSave').click()");await wait("!$('appDialogModal').classList.contains('hidden')");await ev("$('appDialogAccept').click()");await wait("$('paCostStatus').textContent.includes('guardado correctamente')&&!$('paCostSave').disabled");
 assert.equal(Number((await f.query('select costo_unitario from lotes where id=$1',[lot.id])).rows[0].costo_unitario),1.025);
 await send('Page.captureScreenshot',{format:'png'}).then(r=>writeFileSync(path.join(out,'seller-cost-correction.png'),Buffer.from(r.data,'base64')));
 check('Seller corrects expiry and purchase cost through Inventory without general product or stock edit permission');
 const url='/api/admin/users/'+seller+'/permissions',perms=(await f.request(url,{token:f.tokenA})).data.permissions;
 perms.purchaseCostEdit.editar=false;
 assert.equal((await f.request(url,{token:f.tokenA,method:'PUT',body:{permissions:perms}})).status,200);
 await ev('await window.refreshSelfPermissions()');
 assert.equal(await ev("$('purchaseCostDialog').open"),false);
 assert.equal(await ev("document.querySelectorAll('[data-cost-product]').length"),0);
 assert.equal(await ev("document.querySelectorAll('[data-expiry-product]').length"),1);
 check('Revoking cost permission closes its editor and preserves the independent expiry action');
 perms.lotExpiryEdit.editar=false;
 assert.equal((await f.request(url,{token:f.tokenA,method:'PUT',body:{permissions:perms}})).status,200);
 await ev('await window.refreshSelfPermissions()');
 assert.equal(await ev("document.querySelectorAll('[data-expiry-product]').length"),0);
 const audit=(await f.query("select accion from auditoria where usuario_id=$1 and accion in ('MODIFICAR_PRECIO_COMPRA','CORREGIR_VENCIMIENTO_LOTE') order by id",[seller])).rows;
 assert.deepEqual(audit.map(x=>x.accion),['CORREGIR_VENCIMIENTO_LOTE','MODIFICAR_PRECIO_COMPRA']);
 check('Revoking expiry permission removes its action and both corrections retain the seller audit');
 assert.deepEqual(exceptions,[]);
 await send('Page.captureScreenshot',{format:'png'}).then(r=>writeFileSync(path.join(out,'browser-final.png'),Buffer.from(r.data,'base64')));
 writeFileSync(path.join(out,'BROWSER_RESULT.json'),JSON.stringify({passed:true,checks,exceptions,syntheticDatabase:true},null,2));
 await send('Browser.close').catch(()=>{});
}catch(e){writeFileSync(path.join(out,'BROWSER_RESULT.json'),JSON.stringify({passed:false,error:e.stack,exceptions,checks},null,2));console.error(e);process.exitCode=1;}
finally{if(ws)ws.close();if(chrome&&chrome.exitCode===null)chrome.kill();await f.close();}
