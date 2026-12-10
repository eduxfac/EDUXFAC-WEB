import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
function fixture(){
 const elements=new Map(),requests=[],events=new Map();
 const element=id=>{if(!elements.has(id)){const classes=new Set(id==='salesDetailModal'?['hidden']:[]);elements.set(id,{textContent:'',innerHTML:'',attrs:{},classList:{add:c=>classes.add(c),remove:c=>classes.delete(c),contains:c=>classes.has(c)},setAttribute(k,v){this.attrs[k]=v},addEventListener(name,fn){events.set(id+name,fn)}})}return elements.get(id)};
 const context={state:{token:'user-A',branchId:'branch-A'},$:element,window:{addEventListener:(name,fn)=>events.set(name,fn)},api:url=>new Promise((resolve,reject)=>requests.push({url,resolve,reject})),esc:v=>String(v??''),money:v=>'S/ '+Number(v||0).toFixed(2),showReceipt(){},openReturnSale(){}};vm.createContext(context);
 const start=html.indexOf('let reportSaleDetailVersion='),end=html.indexOf("$('branch').addEventListener('change',()=>{reportSaleDetailPending.clear();closeSalesDetail()});",start);assert(start>0&&end>start);
 vm.runInContext(html.slice(start,end)+"function closeSalesDetail(){++reportSaleDetailVersion;$('salesDetailContent').setAttribute('aria-busy','false');$('salesDetailModal').classList.add('hidden')}",context);
 const receipt=(id,total=10)=>({venta:{id,tipo_comprobante:'FACTURA',serie:'FT01',numero:'1',created_at:'2026-12-09T12:00:00Z',total,estado:'EMITIDA'},items:[{nombre:'Producto '+id,cantidad:1,total,costo_snapshot:2,cantidad_devolvible:1}],pagos:[{metodo:'Efectivo'}]});
 return {context,element,requests,events,receipt,open:id=>context.showSalesDetail(id),close:()=>context.closeSalesDetail()};
}
test('Detalle abre inmediatamente, usa respuesta ligera y no duplica peticiones pendientes',async()=>{
 const f=fixture(),a=f.open('venta-A'),b=f.open('venta-A');assert.equal(f.requests.length,1);assert.match(f.requests[0].url,/receipt\?view=detail$/);assert(!f.element('salesDetailModal').classList.contains('hidden'));assert.match(f.element('salesDetailContent').innerHTML,/Cargando/);assert.equal(f.element('salesDetailContent').attrs['aria-busy'],'true');
 f.requests[0].resolve(f.receipt('A'));await Promise.all([a,b]);assert.match(f.element('salesDetailContent').innerHTML,/Producto A/);assert.equal(f.element('salesDetailContent').attrs['aria-busy'],'false');
 const next=f.open('venta-A');assert.equal(f.requests.length,2,'No cachear datos después de devoluciones');f.requests[1].resolve(f.receipt('A',7));await next;assert.match(f.element('salesDetailContent').innerHTML,/S\/ 7.00/);
});
test('Respuestas tardías no reabren un detalle cerrado ni sustituyen otra venta',async()=>{
 const f=fixture(),a=f.open('venta-A');f.close();f.requests[0].resolve(f.receipt('A'));await a;assert(f.element('salesDetailModal').classList.contains('hidden'));
 const b=f.open('venta-B'),c=f.open('venta-C');f.requests[2].resolve(f.receipt('C'));await c;f.requests[1].resolve(f.receipt('B'));await b;assert.match(f.element('salesDetailContent').innerHTML,/Producto C/);assert(!f.element('salesDetailContent').innerHTML.includes('Producto B'));
});
test('Cambio de sucursal o sesión descarta la respuesta; error aparece en el modal',async()=>{
 const f=fixture(),a=f.open('venta-A');f.context.state.branchId='otra';f.requests[0].resolve(f.receipt('A'));await a;assert(!f.element('salesDetailContent').innerHTML.includes('Producto A'));
 const b=f.open('venta-B');f.requests[1].reject(Error('No autorizado'));await b;assert.match(f.element('salesDetailContent').innerHTML,/No autorizado/);assert.equal(f.element('salesDetailContent').attrs['aria-busy'],'false');
});
