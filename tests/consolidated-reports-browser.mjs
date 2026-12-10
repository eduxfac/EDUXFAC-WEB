import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {createFixture,ids,PASSWORD} from './helpers/initial-inventory-template-fixture.js';
import ExcelJS from 'exceljs';
const root=fileURLToPath(new URL('../../',import.meta.url)),out=path.join(root,'outputs/consolidated-reports-20261129/ui');fs.mkdirSync(out,{recursive:true});
const profile=path.join(out,'profile-'+randomUUID());fs.mkdirSync(profile);
const f=await createFixture(),errors=[],checks=[];let chrome,ws,counter=0;const pending=new Map();
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
try{
 const role=(await f.query("select id from roles where nombre='Administrador'")).rows[0].id;
 for(let i=0;i<2;i++){const id=randomUUID();await f.query('insert into sucursales(id,empresa_id,codigo,nombre) values($1,$2,$3,$4)',[id,ids.empresaA,'EXTRA'+i,'Botica '+i]);await f.query('insert into usuario_sucursal(usuario_id,sucursal_id,rol_id) values($1,$2,$3)',[ids.usuarioA,id,role]);}
 for(const [branch,amount] of [[ids.sucursalA,10],[ids.sucursalA2,25]]){
  const sale=(await f.query("insert into ventas(empresa_id,sucursal_id,usuario_id,subtotal,total) values($1,$2,$3,$4,$4) returning id",[ids.empresaA,branch,ids.usuarioA,amount])).rows[0].id;
  await f.query('insert into venta_detalles(venta_id,producto_id,cantidad,cantidad_base,precio_unitario,total,importe_neto,costo_snapshot) values($1,$2,1,1,$3,$3,$3,2)',[sale,ids.productoA,amount]);
 }
 chrome=spawn('C:/Program Files/Google/Chrome/Application/chrome.exe',['--headless=new','--disable-gpu','--disable-background-networking','--no-first-run','--no-default-browser-check','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{windowsHide:true,stdio:'ignore'});
 chrome.on('error',e=>errors.push(e.message));
 for(let i=0;i<100&&!fs.existsSync(path.join(profile,'DevToolsActivePort'));i++)await sleep(100);
 const port=fs.readFileSync(path.join(profile,'DevToolsActivePort'),'utf8').split('\n')[0];
 const targets=await(await fetch('http://127.0.0.1:'+port+'/json/list')).json();ws=new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);await new Promise((ok,no)=>{ws.addEventListener('open',ok,{once:true});ws.addEventListener('error',no,{once:true});});
 ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);if(p){pending.delete(m.id);m.error?p.reject(Error(JSON.stringify(m.error))):p.resolve(m.result);}}else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);});
 const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++counter;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));setTimeout(()=>{if(pending.has(id)){pending.delete(id);reject(Error('CDP timeout '+method));}},30000).unref();});
 const ev=async expression=>{const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result?.value;};
 async function wait(expr){for(let i=0;i<100;i++){if(await ev(expr))return;await sleep(100);}throw Error('UI timeout: '+expr+' '+await ev("document.getElementById('repStatus')?.textContent"));}
 async function check(name,expr){assert(await ev(expr),name);checks.push(name);console.log('PASS '+name);}
 await send('Page.enable');await send('Runtime.enable');await send('Emulation.setDeviceMetricsOverride',{width:1600,height:1200,deviceScaleFactor:1,mobile:false});await send('Page.navigate',{url:f.base});await wait("typeof login==='function'&&!!document.getElementById('companyAll')");
 await ev(`(async()=>{showCashWelcome=()=>{};state.token=${JSON.stringify(f.tokenA)};localStorage.setItem('bw_token',state.token);await bootstrap();$('login').classList.add('hidden');$('app').classList.remove('hidden');})()`);
 await ev("(async()=>{showCashWelcome=()=>{};state.cashPromptSkipped=true;await showModule('reports');$('repFrom').value=peruISODate();$('repTo').value=peruISODate();$('companyAll').click();})()");
 await wait("reportCenterType==='management'&&reportCenterData?.rows?.length===4");
 await check('all four branches and reconciled total',"Number(reportCenterData.summary.ventas)===35&&$('repSalesRows').rows.length===5&&$('companyScopeTools').hidden===false");
 await check('export contains scope and dates',"reportCenterPayload().kpis.some(x=>x[0]==='Sucursales')&&reportScopeBody().report_scope===true");
 const downloads=path.join(out,'downloads');fs.mkdirSync(downloads,{recursive:true});
 await send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloads});
 await ev('exportReportCenter()');
 for(let i=0;i<100&&!fs.readdirSync(downloads).some(n=>n.endsWith('.xlsx'));i++)await sleep(100);
 const excel=fs.readdirSync(downloads).find(n=>n.endsWith('.xlsx'));assert(excel,'Excel downloaded');const wb=new ExcelJS.Workbook();await wb.xlsx.readFile(path.join(downloads,excel));assert(JSON.stringify(wb.worksheets[0].getSheetValues()).includes('Sucursales'));checks.push('Excel download includes selected scope');
 await ev('exportReportCenterPdf()');
 for(let i=0;i<100&&!fs.readdirSync(downloads).some(n=>n.endsWith('.pdf'));i++)await sleep(100);
 const pdf=fs.readdirSync(downloads).find(n=>n.endsWith('.pdf'));assert(pdf,'PDF downloaded');assert(fs.readFileSync(path.join(downloads,pdf)).subarray(0,4).toString()==='%PDF');checks.push('PDF download succeeds');
 await ev("document.querySelector('.company-report-tools').scrollIntoView({block:'start'})");
 const shot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});fs.writeFileSync(path.join(out,'admin-company.png'),Buffer.from(shot.data,'base64'));
 await ev("$('companyChoose').click();const boxes=[...$('companyBranchChoices').querySelectorAll('input')];boxes.forEach(c=>c.checked=false);boxes[0].checked=true;boxes[1].checked=true;boxes[0].dispatchEvent(new Event('change',{bubbles:true}));");
 await check('selection invalidates prior data and keeps operating branch',"reportCenterData===null&&reportScopeKey().split(',').length===2&&!!state.branchId");
 await ev('loadReportCenter()');await check('subset shows only two branches',"reportCenterData.rows.length===2");
 await ev("$('repSalesRows').querySelector('[data-company-drill]').click()");await wait("reportCenterType==='sales'&&reportCenterData!==null");
 await check('branch drill-down loads sales with a branch column',"!!$('repBranch').value&&$('rcHead').innerText.includes('Sucursal')");
 await ev("$('companyAll').click()");await wait("reportCenterType==='management'&&reportCenterData?.rows?.length===4");
 await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
 await ev("document.querySelector('.company-report-tools').scrollIntoView({block:'start'})");
 const mobile=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});fs.writeFileSync(path.join(out,'mobile-company.png'),Buffer.from(mobile.data,'base64'));
 await check('quick dates respect Peru and month starts',"EDUXFACReportPeriod.range('today',new Date('2026-11-30T02:00:00Z'))[0]==='2026-11-29'&&EDUXFACReportPeriod.range('month',new Date('2026-03-01T16:00:00Z'))[0]==='2026-03-01'");
 const cashier=randomUUID(),cashRole=(await f.query("select id from roles where nombre='Cajero / Vendedor'")).rows[0].id,hash=(await f.query('select password_hash from usuarios where id=$1',[ids.usuarioA])).rows[0].password_hash;
 await f.query("insert into usuarios(id,empresa_id,nombre,usuario,password_hash) values($1,$2,'Cajero ficticio','browser-cashier',$3)",[cashier,ids.empresaA,hash]);await f.query('insert into usuario_sucursal(usuario_id,sucursal_id,rol_id) values($1,$2,$3)',[cashier,ids.sucursalA,cashRole]);
 const token=(await f.request('/api/auth/login',{method:'POST',body:{empresa_codigo:'EMPRESA-A',usuario:'browser-cashier',password:PASSWORD}})).data.token;
 await ev(`(async()=>{state.token=${JSON.stringify(token)};state.branchId=null;await bootstrap();})()`);
 await check('cashier never sees consolidated controls or the management tab',"state.reportGlobal===false&&$('companyScopeTools').hidden&&document.querySelector('[data-report-type=management]').hidden&&![...$('repBranch').options].some(o=>o.value==='')");
 assert.deepEqual(errors,[],'No JavaScript errors');
 fs.writeFileSync(path.join(out,'results.json'),JSON.stringify({passed:true,checks,errors},null,2));
}catch(e){fs.writeFileSync(path.join(out,'results.json'),JSON.stringify({passed:false,checks,errors,error:e.stack},null,2));console.error(e);process.exitCode=1;}
finally{ws?.close();chrome?.kill();await f.close();}
