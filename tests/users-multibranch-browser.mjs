import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {spawn} from 'node:child_process';import {randomUUID} from 'node:crypto';
import {createFixture,ids} from './helpers/initial-inventory-template-fixture.js';
const out=path.resolve('../outputs/web-multibranch-20261207');if(!out.toLowerCase().startsWith('d:\\'))throw Error('D: required');fs.mkdirSync(out,{recursive:true});process.env.TEMP=out;process.env.TMP=out;
const f=await createFixture();let chrome,ws;const pending=new Map(),errors=[];let sequence=0;
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
try{
 const adminRole=(await f.query("select id from roles where nombre='Administrador'")).rows[0].id;
 for(let index=3;index<=4;index++){const id=randomUUID();await f.query('insert into sucursales(id,empresa_id,codigo,nombre) values($1,$2,$3,$4)',[id,ids.empresaA,'TEST-'+index,'Sucursal ficticia '+index]);await f.query('insert into usuario_sucursal(usuario_id,sucursal_id,rol_id) values($1,$2,$3)',[ids.usuarioA,id,adminRole]);}
 const profile=path.join(out,'chrome-'+Date.now());
 chrome=spawn('C:/Program Files/Google/Chrome/Application/chrome.exe',['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--remote-debugging-port=0','--remote-allow-origins=*','--user-data-dir='+profile,'about:blank'],{windowsHide:true,stdio:'ignore'});
 let port;for(let i=0;i<150;i++){try{port=Number(fs.readFileSync(path.join(profile,'DevToolsActivePort'),'utf8').split('\n')[0]);if(port)break;}catch{}await sleep(100);}assert(port,'Headless Chrome did not start');
 const targets=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();ws=new WebSocket(targets.find(x=>x.type==='page').webSocketDebuggerUrl);await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true});});
 ws.addEventListener('message',event=>{const message=JSON.parse(event.data);if(message.id){const item=pending.get(message.id);if(item){pending.delete(message.id);message.error?item.reject(Error(JSON.stringify(message.error))):item.resolve(message.result);}}else if(message.method==='Runtime.exceptionThrown')errors.push(message.params.exceptionDetails.exception?.description||message.params.exceptionDetails.text);});
 const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++sequence;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
 const evaluate=async expression=>{const result=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description||result.exceptionDetails.text);return result.result.value;};
 const wait=async expression=>{for(let i=0;i<160;i++){try{if(await evaluate(expression))return;}catch{}await sleep(100);}throw Error('Timeout: '+expression+' '+JSON.stringify(await evaluate("({status:document.getElementById('cfgPermStatus')?.textContent,user:document.getElementById('cfgPermUser')?.value,disabled:document.getElementById('saveUserPermissions')?.disabled,route:location.pathname})")));};
 const screenshot=async name=>{const image=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});fs.writeFileSync(path.join(out,name+'.png'),Buffer.from(image.data,'base64'));};
 await send('Page.enable');await send('Runtime.enable');await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
 await send('Page.navigate',{url:f.base});await wait("document.readyState==='complete'");await evaluate('localStorage.setItem("bw_token",'+JSON.stringify(f.tokenA)+')');await send('Page.reload');await wait("typeof state!=='undefined'&&!!state.user?.empresa_id");
 await evaluate("hideCashWelcome();showModule('usersAdmin')");await wait("document.querySelectorAll('#uaBranches [data-user-branch-row]').length===4");
 const name='Operador ficticio multisucursal';
 await evaluate(`document.getElementById('uaName').value=${JSON.stringify(name)};document.getElementById('uaUser').value='multi_browser';document.getElementById('uaPass').value='FAKE_BROWSER_PASSWORD_123';document.querySelector('#uaBranches [data-branches-all]').click()`);
 assert((await evaluate("EduxfacUserBranches.values(document.getElementById('uaBranches'))")).every(a=>String(a.rol_id)!==String(adminRole)),'Never grant administrator from an uninitialized role selector');
 await evaluate("document.getElementById('uaCreate').click()");
 await wait("state.adminUsers?.some(u=>u.usuario==='multi_browser')");
 const userId=await evaluate("state.adminUsers.find(u=>u.usuario==='multi_browser').id");
 await evaluate('openUserEdit('+JSON.stringify(userId)+')');assert.equal(await evaluate("document.querySelectorAll('#uaEditBranches input:checked').length"),4);
 const chosen=await evaluate("EduxfacUserBranches.values(document.getElementById('uaEditBranches'))");assert.equal(chosen.length,4);
 await screenshot('editor-cuatro-sucursales');
 await evaluate("document.getElementById('uaEditName').value='Operador ficticio editado';document.getElementById('uaEditSave').click()");await wait("state.adminUsers.some(u=>u.nombre==='Operador ficticio editado')");
 assert.equal((await f.query('select count(*)::int n from usuario_sucursal where usuario_id=$1',[userId])).rows[0].n,4);
 await evaluate('openUserPermissions('+JSON.stringify(userId)+')');await wait('document.getElementById("cfgPermUser").value==='+JSON.stringify(userId)+"&&!document.getElementById('cfg-permissions').classList.contains('hidden')");
 await evaluate("document.querySelectorAll('#cfgPermRows input').forEach(input=>input.checked=false);for(const action of ['ver','crear'])document.querySelector('#cfgPermRows input[data-perm-module=purchases][data-perm-action='+action+']').checked=true;for(const module of ['inventory','suppliers'])document.querySelector('#cfgPermRows input[data-perm-module='+module+'][data-perm-action=ver]').checked=true;document.getElementById('saveUserPermissions').click()");await wait("document.getElementById('cfgPermStatus').textContent.includes('Permisos guardados')");
 const permissions=(await f.request('/api/admin/users/'+userId+'/permissions',{token:f.tokenA})).data;assert.equal(permissions.is_admin,false);assert.equal(permissions.permissions.purchases.crear,true);assert.equal(permissions.permissions.sales.ver,false);assert.equal(permissions.permissions.inventory.ver,true);
 await screenshot('permisos-configurables');
 await evaluate("showModule('usersAdmin')");await wait("document.querySelector('[data-user-edit]')");await evaluate('openUserEdit('+JSON.stringify(userId)+')');
 await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});await screenshot('editor-movil');
 assert.equal(await evaluate("[...document.querySelectorAll('#uaEditBranches .user-branch-row')].every(row=>row.scrollWidth<=row.clientWidth+1)"),true);
 const assigned=(await f.query('select sucursal_id from usuario_sucursal where usuario_id=$1',[userId])).rows.map(x=>x.sucursal_id);
 for(const branch of assigned)await f.query("insert into producto_sucursal(producto_id,sucursal_id,origen) values($1,$2,'operacion') on conflict do nothing",[ids.productoA,branch]);
 const supplier=(await f.query("insert into proveedores(empresa_id,razon_social) values($1,'PROVEEDOR FICTICIO NAVEGADOR') returning id",[ids.empresaA])).rows[0].id;
 const login=await f.request('/api/auth/login',{method:'POST',body:{empresa_codigo:'EMPRESA-A',usuario:'multi_browser',password:'FAKE_BROWSER_PASSWORD_123'}});assert.equal(login.status,200);
 await evaluate('localStorage.setItem("bw_token",'+JSON.stringify(login.data.token)+')');await send('Page.reload');await wait('typeof state!=="undefined"&&state.user?.id==='+JSON.stringify(userId));
 await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
 await evaluate("hideCashWelcome();showModule('purchases')");await wait("suppliers.some(s=>s.id==="+JSON.stringify(supplier)+")");
 for(const [index,branch] of assigned.entries()){
  await evaluate('document.getElementById("branch").value='+JSON.stringify(branch)+';document.getElementById("branch").onchange()');
  await evaluate("document.getElementById('buySearch').value='P-A';searchPurchaseProducts()");assert.equal(await evaluate('purchaseSearchResults.some(p=>p.id==='+JSON.stringify(ids.productoA)+')'),true);
  await evaluate('addProductToPurchase(purchaseSearchResults.find(p=>p.id==='+JSON.stringify(ids.productoA)+'));purchaseItems[0].cantidad=2;purchaseItems[0].costo_unitario=3;purchaseItems[0].numero_lote="BROWSER-'+index+'";purchaseItems[0].fecha_vencimiento="2028-12-31";renderPurchaseItems();document.getElementById("buySupplier").value='+JSON.stringify(supplier)+';document.getElementById("buySeries").value="TEST";document.getElementById("buyDoc").value="BROWSER-'+index+'";document.getElementById("buyDate").value="2026-12-07";savePurchaseV10()');
  assert.equal((await f.query('select count(*)::int n from compras where usuario_id=$1 and sucursal_id=$2',[userId,branch])).rows[0].n,1,'Purchase UI failed in branch '+branch+' '+await evaluate("document.getElementById('purchaseStatus').textContent"));
 }
 assert.equal(await evaluate('state.permissions.sales.ver'),false);
 assert.deepEqual(errors,[]);
 const report={status:'PASS',createFourBranchesFromUI:true,editPreservesFourBranches:true,permissionsShortcutSelectsCorrectUser:true,customPurchasesAndInventorySaved:true,administratorNotGranted:true,operatorSearchAndPurchaseInFourBranches:true,salesAccessNotRequired:true,mobileRowsFit:true,browserExceptions:errors,productionModified:false};
 fs.writeFileSync(path.join(out,'BROWSER-VERIFIED.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
}finally{if(ws)ws.close();if(chrome)chrome.kill();await f.close();}
