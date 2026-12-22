import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFileSync,existsSync,mkdirSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {createFixture,ids} from './helpers/initial-inventory-template-fixture.js';
if(process.platform!=='win32'||process.env.EDUXFAC_EXPENSE_BROWSER!=='synthetic-only')throw Error('Explicit synthetic browser test required');
const out=path.resolve('../outputs/gastos-gerencial-20261221'),profile=path.join(out,'browser-'+Date.now());mkdirSync(profile,{recursive:true});
const f=await createFixture(),exceptions=[],checks=[];let chrome,ws,counter=0;const pending=new Map(),sleep=ms=>new Promise(r=>setTimeout(r,ms));
try{
 const sale=(await f.query("insert into ventas(empresa_id,sucursal_id,subtotal,total,usuario_id,created_at) values($1,$2,18877.29,18877.29,$3,'2026-12-15 12:00:00-05') returning id",[ids.empresaA,ids.sucursalA,ids.usuarioA])).rows[0].id;
 await f.query('insert into venta_detalles(venta_id,producto_id,cantidad,precio_unitario,costo_snapshot,total) values($1,$2,1,18877.29,10157.02,18877.29)',[sale,ids.productoA]);
 for(const [concepto,monto,pagado] of [['Alquiler del local','2000',true],['Personal 1 · Ana','1600',true],['Personal 2 · Luis','1600',true],['Personal 3 · María','1600',false],['Agua','70',true],['Luz','180',true],['Químico farmacéutico','700',true],['Internet','100',true],['Otros','150',true]]){
  const r=await f.request('/api/management-expenses',{token:f.tokenA,method:'POST',body:{id:randomUUID(),sucursal_id:ids.sucursalA,mes:'2026-12',concepto,monto,pagado,fecha_pago:pagado?'2026-12-20':null}});assert.equal(r.status,201,JSON.stringify(r.data));
 }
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
 await ev("state.cashPromptSkipped=true;hideCashWelcome();showModule('reports')");await wait("loadedModules.has('reports')");await sleep(100);
 await ev("selectReportCenter('management');document.getElementById('repBranch').value="+JSON.stringify(ids.sucursalA)+";document.getElementById('repFrom').value='2026-12-01';document.getElementById('repTo').value='2026-12-21';await loadReportCenter()");
 await wait("!document.getElementById('managementExpenses').hidden&&document.querySelectorAll('[data-expense-pay]').length===9");
 assert.equal(await ev("document.getElementById('expenseResult').textContent"),'S/ 720.27');check('Real application renders result and nine expenses');
 await ev("document.getElementById('expenseAdd').click();document.getElementById('expenseConcept').value='Alquiler sin perder borrador';document.getElementById('expenseAmount').value='1234.56';document.getElementById('expenseNotes').value='Borrador de prueba';await refreshSelfPermissions()");
 assert.equal(await ev("document.getElementById('expenseModal').hidden"),false,'An unchanged permission refresh must preserve the open expense form');
 await sleep(16000);
 assert.deepEqual(await ev("({hidden:document.getElementById('expenseModal').hidden,concept:document.getElementById('expenseConcept').value,amount:document.getElementById('expenseAmount').value,notes:document.getElementById('expenseNotes').value})"),{hidden:false,concept:'Alquiler sin perder borrador',amount:'1234.56',notes:'Borrador de prueba'});
 await ev("document.getElementById('expenseClose').click()");check('Draft survives permission refresh and the real periodic timer');
 const exported=await ev('reportCenterPayload()');const expenseColumn=exported.headers.indexOf('Gastos'),resultColumn=exported.headers.indexOf('Resultado después de gastos');assert.ok(expenseColumn>=0&&resultColumn>=0);assert.equal(exported.rows[0][expenseColumn],'S/ 8000.00');assert.equal(exported.rows[0][resultColumn],'S/ 720.27');check('Management export keeps expense columns aligned');
 const before=await ev("document.getElementById('expensePaid').textContent");assert.equal(before,'Pagado: S/ 6400.00');
 await ev("const c=[...document.querySelectorAll('[data-expense-pay]')].find(x=>!x.checked);c.click()");await wait("document.getElementById('expensePaid').textContent==='Pagado: S/ 8000.00'");assert.equal(await ev("document.getElementById('expenseResult').textContent"),'S/ 720.27');check('Paid checkbox persists without changing result');
 await ev("document.getElementById('expenseAdd').click();document.getElementById('expenseConcept').value='Gasto ficticio adicional';document.getElementById('expenseAmount').value='100';document.getElementById('expenseForm').requestSubmit()");await wait("document.getElementById('expenseResult').textContent==='S/ 620.27'");check('Add expense from real form updates result');
 await ev("[...document.querySelectorAll('[data-expense-edit]')].find(x=>x.closest('tr').textContent.includes('Gasto ficticio adicional')).click();document.getElementById('expenseAmount').value='900';document.getElementById('expenseForm').requestSubmit()");await wait("document.getElementById('expenseResult').textContent==='S/ -179.73'");assert.equal(await ev("document.getElementById('expenseResultCard').classList.contains('expense-loss')"),true);check('Edit expense renders loss in red');
 await ev("hideCashWelcome();document.getElementById('managementExpenses').scrollIntoView({block:'start'})");await sleep(100);const screenshot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});writeFileSync(path.join(out,'GERENCIAL_GASTOS_REAL.png'),Buffer.from(screenshot.data,'base64'));
 await ev("document.getElementById('expenseAdd').click();document.getElementById('repFrom').dispatchEvent(new Event('change'))");assert.equal(await ev("document.getElementById('expenseModal').hidden"),true);assert.equal(await ev("document.getElementById('managementExpenses').hidden"),true);check('Filter changes clear stale expense controls');
 await ev("await loadReportCenter();document.getElementById('expenseAdd').click();state.permissions.reports.crear=false;window.dispatchEvent(new Event('eduxfac-permissions-changed'))");assert.equal(await ev("document.getElementById('expenseModal').hidden"),true);check('Actual permission revocation still closes the expense form');
 assert.deepEqual(exceptions,[]);writeFileSync(path.join(out,'BROWSER_RESULT.json'),JSON.stringify({passed:true,checks,exceptions,syntheticDatabase:true},null,2));
 await send('Browser.close').catch(()=>{});
}catch(e){writeFileSync(path.join(out,'BROWSER_RESULT.json'),JSON.stringify({passed:false,error:e.stack,exceptions,checks},null,2));console.error(e);process.exitCode=1;}
finally{if(ws)ws.close();if(chrome&&chrome.exitCode===null)chrome.kill();await f.close();}
