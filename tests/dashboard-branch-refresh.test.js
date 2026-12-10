import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const dashboard=html.slice(html.indexOf('const monthlyDashboard='),html.indexOf('function renderDashWeek('));
const recent=html.slice(html.indexOf('let recentSalesPage='),html.indexOf('let recentSaleDetailVersion='));
const handler=html.slice(html.indexOf("$('branch').onchange=async()=>{"),html.indexOf(";$('saleSearchMore').onclick=",html.indexOf("$('branch').onchange=async()=>{")));
const settle=async()=>{for(let i=0;i<8;i++)await Promise.resolve();};
function harness(){
 const nodes=new Map(),requests=[],renders=[];
 const $=id=>{if(!nodes.has(id))nodes.set(id,{textContent:'old',innerHTML:'old',value:'B',disabled:false,selectedOptions:[{textContent:'Branch B'}],classList:{add(){},remove(){},toggle(){}}});return nodes.get(id);};
 const c={AbortController,URLSearchParams,Intl,Date,console:{error(){}},state:{branchId:'A',token:'session',user:{nombre:'Admin'},permissions:{},cart:new Map(),salePrices:new Map(),productCache:new Map()},$: $,window:{createMonthlySales:()=>({load:async()=>{}}),eduxfacSunat:{updatePos:async()=>{}}},money:n=>'S/ '+Number(n).toFixed(2),setDashLowCount:n=>{$('dLow').textContent=n;},renderDashWeek:d=>renders.push(['week',d]),renderDashPayments:d=>renders.push(['payments',d]),renderDashRecent:d=>{$('dashRecent').textContent=d[0]?.id||'none';},renderDashExpiry:d=>renders.push(['expiry',d]),renderDashLowStock:d=>renders.push(['low',d]),recentSalesData:{rows:[{id:'old'}]},esc:String,recentSaleTime:()=>'',recentSaleKey:r=>r.id,api:(url,options)=>new Promise((resolve,reject)=>requests.push({url,options,resolve,reject})),rememberSelectedBranch(){},renderCart(){},syncBranchSelectors(){},updateChrome(){},loadProducts:async()=>{},loadCash:async()=>{},loadedModules:new Set(),masterProducts:[],document:{querySelector:()=>({id:'dashboard'})},lazyLoadModule:async()=>{throw Error('dashboard must not be loaded twice');},setTimeout(){},showCashWelcome(){}};
 vm.createContext(c);vm.runInContext(dashboard+'\n'+recent+'\n'+handler,c);
 return {c,$,requests,renders};
}
const payload=n=>({ventas_hoy:n,tickets:n,semana:[],pagos:[],ultimas_ventas:[{id:String(n)}]});
test('sucursal nueva se consulta aunque la anterior siga cargando y descarta su respuesta',async()=>{
 const {c,$,requests}=harness();c.state.permissions=Object.fromEntries(['purchases','productsAdmin','customers','alerts','replenishment'].map(k=>[k,{ver:false}]));
 const a=c.loadDashboard();c.state.branchId='B';const b=c.loadDashboard();assert.equal(requests.length,2);assert.equal(requests[0].options.signal.aborted,true);assert.equal($('dSales').textContent,'—');assert.match($('dashRecent').innerHTML,/Consultando/);
 requests[1].resolve(payload(20));await b;assert.equal($('dSales').textContent,'S/ 20.00');requests[0].resolve(payload(10));await a;assert.equal($('dSales').textContent,'S/ 20.00');assert.equal($('dashRecent').textContent,'20');
});
test('cada tarjeta se actualiza sin esperar la consulta auxiliar más lenta',async()=>{
 const {c,$,requests}=harness();const pending=c.loadDashboard();requests[0].resolve(payload(30));await settle();
 const products=requests.find(r=>r.url.startsWith('/api/admin/products'));products.resolve([{},{}]);await settle();assert.equal($('dProductsCount').textContent,2);assert.equal($('dClientsCount').textContent,'—');assert.equal($('dSales').textContent,'S/ 30.00');
 for(const r of requests.slice(1))r.resolve(null);await pending;
});
test('respuestas auxiliares anteriores no sobrescriben las tarjetas de otra sucursal',async()=>{
 const {c,$,requests}=harness();const a=c.loadDashboard();requests[0].resolve(payload(10));await settle();const oldParts=requests.slice(1);
 c.state.branchId='B';const b=c.loadDashboard();const newMain=requests.at(-1);newMain.resolve(payload(50));await settle();const newParts=requests.filter(r=>!oldParts.includes(r)&&r!==requests[0]&&r!==newMain);
 for(const r of newParts)r.resolve(r.url.startsWith('/api/admin/products')?[{},{}]:null);await b;
 for(const r of oldParts)r.resolve(r.url.startsWith('/api/admin/products')?Array(9).fill({}):null);await a;assert.equal($('dProductsCount').textContent,2);assert.equal($('dSales').textContent,'S/ 50.00');
});
test('últimas ventas oculta datos anteriores y solo acepta la respuesta más nueva',async()=>{
 const {c,$,requests}=harness();const a=c.loadRecentSales();assert.equal(c.recentSalesData.rows.length,0);assert.match($('recentSaleRows').innerHTML,/Consultando/);c.state.branchId='B';const b=c.loadRecentSales();
 requests[1].resolve({rows:[{id:'new',cliente:'New',total:4}],page:1,pages:1,total:1,snapshot:'B'});await b;requests[0].resolve({rows:[{id:'old',cliente:'Old',total:8}],page:1,pages:1,total:1,snapshot:'A'});await a;assert.equal(c.recentSalesData.rows[0].id,'new');assert(!$('recentSaleRows').innerHTML.includes('Old'));
});
test('cambio de sucursal inicia ventas antes de que SUNAT termine y no duplica Inicio',async()=>{
 const {c,$}=harness(),loads=[];let finishSunat;
 c.window.eduxfacSunat.updatePos=()=>new Promise(resolve=>{finishSunat=resolve;});
 for(const name of ['loadProducts','loadDashboard','loadCash','loadRecentSales'])c[name]=async()=>{loads.push([name,c.state.branchId]);};
 $('branch').value='B';const changing=$('branch').onchange();assert.equal(loads.length,4);assert(loads.every(([,branch])=>branch==='B'));finishSunat();await changing;assert.equal(loads.length,4);
});
test('los scripts de la página siguen siendo JavaScript válido',()=>{for(const m of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi))if(m[1].trim())new vm.Script(m[1]);});
test('inventario activo se carga antes de Inicio y SUNAT sin repetir su carga al terminar',async()=>{
 const {c,$}=harness(),loads=[];let finishSunat;
 c.document.querySelector=()=>({id:'inventory'});c.window.eduxfacSunat.updatePos=()=>new Promise(resolve=>{finishSunat=resolve;});
 for(const name of ['loadInventoryProducts','loadProducts','loadDashboard','loadCash','loadRecentSales'])c[name]=async()=>{loads.push(name);};
 $('branch').value='B';const p=$('branch').onchange();assert.equal(loads[0],'loadInventoryProducts');assert.equal(loads.length,5);finishSunat();await p;assert.equal(loads.filter(n=>n==='loadInventoryProducts').length,1);
});
