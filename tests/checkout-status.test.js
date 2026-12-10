import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {createFixture,ids} from './helpers/initial-inventory-template-fixture.js';

const source=readFileSync(new URL('../public/sale-recovery.js',import.meta.url),'utf8');
function browser(check){
 const ctx=vm.createContext({});vm.runInContext(source,ctx);
 const data=new Map();let sent=0;
 const make=()=>ctx.createWebSaleRecovery({storage:{getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)},scope:()=>({empresa:'A',usuario:'U',sucursal:'S'}),send:async()=>{sent++;throw Object.assign(Error('Conexión interrumpida'),{status:503});},check,uuid:randomUUID,locks:{request:(k,o,fn)=>fn()}});
 return {make,data,sent:()=>sent};
}
const payload={sucursal_id:'S',items:[{producto_id:'P',cantidad:1,precio_unitario:3}],pagos:[{metodo:'Efectivo',monto:3}]};
test('recarga: verifica una venta ya registrada sin volver a enviarla y libera solo ese intento',async()=>{
 let checked;
 const f=browser(async p=>{checked=p;return {state:'CONFIRMED',sale:{id:'SALE'}};});
 const first=f.make();await assert.rejects(first.submit(payload));const command=first.read().command_id;
 const restored=f.make();assert.equal(restored.read().last_error.message,'Conexión interrumpida');
 assert.equal((await restored.verify()).id,'SALE');assert.equal(restored.read(),null);
 assert.equal(checked.command_id,command);assert.equal(checked.sucursal_id,'S');assert.equal(f.sent(),1);
});
test('sin confirmación, permiso denegado, fallo de red o respuesta incompleta nunca descarta el pendiente',async()=>{
 for(const check of [async()=>({state:'UNCONFIRMED'}),async()=>{throw Object.assign(Error('Sin permiso'),{status:403});},async()=>{throw Error('Sin conexión');},async()=>({state:'CONFIRMED',sale:{}})]){
  const f=browser(check),m=f.make();await assert.rejects(m.submit(payload));const original=m.read();
  await m.verify().catch(()=>{});assert.equal(m.read().command_id,original.command_id);assert.equal(m.read().fingerprint,original.fingerprint);assert.equal(m.isProcessing(),false);assert.equal(f.sent(),1);
 }
});
test('el verificador no borra un intento que cambió mientras esperaba al servidor',async()=>{
 const f=browser(async()=>{const key=[...f.data.keys()][0],saved=JSON.parse(f.data.get(key));saved.command_id=randomUUID();f.data.set(key,JSON.stringify(saved));return {state:'CONFIRMED',sale:{id:'SALE'}};});
 const m=f.make();await assert.rejects(m.submit(payload));await assert.rejects(m.verify(),/Cambió el intento/);assert.ok(m.read());
});

test('interfaz: al entrar verifica una vez, desbloquea al confirmar y no imprime automáticamente',async()=>{
 let checks=0;const f=browser(async()=>{checks++;return {state:'CONFIRMED',sale:{id:'SALE'}};});
 const recovery=f.make();await assert.rejects(recovery.submit(payload));
 const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
 const elements=new Map(),jobs=[],completed=[];
 const element=()=>({disabled:false,dataset:{},children:[],textContent:'',setAttribute(){},contains(el){return this.children.includes(el);},append(el){this.children.push(el);}});
 for(const id of ['saleStatus','checkout','branch','search'])elements.set(id,element());
 elements.get('saleStatus').before=el=>elements.set(el.id,el);
 const sandbox={Map,Set,JSON,state:{user:{id:'U',empresa_id:'A'},branchId:'S',permissions:{sales:{crear:true}}},saleRecovery:recovery,checkoutPending:false,$:id=>elements.get(id),queueMicrotask:fn=>jobs.push(fn),completeSaleUi:async(sale,options)=>completed.push({sale,options}),document:{createElement:element,querySelectorAll:()=>[elements.get('search'),elements.get('checkout')]}};
 vm.createContext(sandbox);
 vm.runInContext(html.slice(html.indexOf('const recoveryDisabled=new Map();'),html.indexOf('var saleRecovery=createWebSaleRecovery')),sandbox);
 vm.runInContext('renderSaleRecovery();renderSaleRecovery()',sandbox);
 assert.equal(jobs.length,1);assert.equal(elements.get('search').disabled,true);
 assert.equal(elements.get('saleRecoveryNotice').children[1].textContent,'Verificar estado');
 assert.equal(elements.get('saleRecoveryNotice').children[2].textContent,'Último error: Conexión interrumpida');
 await jobs.shift()();
 assert.equal(checks,1);assert.equal(completed[0].sale.id,'SALE');assert.equal(completed[0].options.autoPrint,false);
 assert.equal(elements.get('search').disabled,false);assert.equal(elements.get('checkout').disabled,false);assert.equal(recovery.read(),null);assert.equal(f.sent(),1);
});

test('API: vendedor confirma su checkout sin nueva venta; aísla empresa, usuario y sucursal',async t=>{
 const f=await createFixture();t.after(()=>f.close());
 await f.db.exec(readFileSync(new URL('../database/migrations/010_checkout_idempotencia.sql',import.meta.url),'utf8'));
 await f.query('update lotes set costo_unitario=1 where producto_id=$1',[ids.productoA]);
 const role=(await f.query("select id from roles where nombre='Cajero / Vendedor'")).rows[0].id;
 await f.query('update usuario_sucursal set rol_id=$2 where usuario_id=$1',[ids.usuarioA,role]);
 const cash=(await f.request('/api/cash/open',{token:f.tokenA,method:'POST',body:{sucursal_id:ids.sucursalA,monto_apertura:0}})).data;
 const command=randomUUID(),body={sucursal_id:ids.sucursalA,sesion_caja_id:cash.id,command_id:command,tipo_comprobante:'ORDEN',items:[{producto_id:ids.productoA,cantidad:1,factor_unidades:1,tipo_venta:'UNIDAD',precio_unitario:3}],pagos:[{metodo:'Efectivo',monto:3}]};
 const sale=await f.request('/api/sales',{token:f.tokenA,method:'POST',body});assert.equal(sale.status,201,JSON.stringify(sale));
 const status=(cmd=command,branch=ids.sucursalA,token=f.tokenA)=>f.request('/api/sales/checkout/'+cmd+'/status?sucursal_id='+branch,{token});
 const snapshot=async()=>{const out={};for(const table of ['ventas','venta_pagos','venta_detalles','movimientos_caja','movimientos_inventario','lotes','auditoria','venta_checkout_comandos'])out[table]=(await f.query('select * from '+table)).rows;return out;};
 const before=await snapshot();
 for(let i=0;i<2;i++){const result=await status();assert.equal(result.status,200);assert.equal(result.data.state,'CONFIRMED');assert.equal(result.data.sale.id,sale.data.id);}
 assert.equal((await status(randomUUID())).data.state,'UNCONFIRMED');
 assert.equal((await status(command,ids.sucursalA2)).data.state,'UNCONFIRMED');
 assert.equal((await status(command,ids.sucursalA,f.tokenB)).status,403);
 assert.equal((await status('invalid')).status,400);
 assert.equal((await f.request('/api/sales/checkout/'+command+'/status?sucursal_id='+ids.sucursalA)).status,401);
 await f.query('update ventas set usuario_id=$2 where id=$1',[sale.data.id,ids.usuarioB]);
 assert.equal((await status()).data.state,'UNCONFIRMED');
 await f.query('update ventas set usuario_id=$2 where id=$1',[sale.data.id,ids.usuarioA]);
 assert.deepEqual(await snapshot(),before);
});

test('regresión DAREK: boleta rechazada por SUNAT revierte todo y libera al vendedor tras recarga',async t=>{
 const f=await createFixture();t.after(()=>f.close());
 for(const file of ['008_sunat_cpe.sql','009_sunat_checkout_admin.sql','010_checkout_idempotencia.sql','011_sunat_series_notas_admin.sql','012_sunat_comprobantes_sucursal.sql','013_sunat_programacion.sql'])await f.db.exec(readFileSync(new URL('../database/migrations/'+file,import.meta.url),'utf8'));
 const old={CPE_API_URL:process.env.CPE_API_URL,CPE_TEST_ALLOW:process.env.CPE_TEST_ALLOW};
 process.env.CPE_API_URL='http://127.0.0.1:1';process.env.CPE_TEST_ALLOW='yes';
 t.after(()=>{for(const [key,value] of Object.entries(old)){if(value===undefined)delete process.env[key];else process.env[key]=value;}});
 const role=(await f.query("select id from roles where nombre='Cajero / Vendedor'")).rows[0].id;
 await f.query('update usuario_sucursal set rol_id=$2 where usuario_id=$1',[ids.usuarioA,role]);
 await f.query('update lotes set costo_unitario=1 where producto_id=$1',[ids.productoA]);
 const cash=(await f.request('/api/cash/open',{token:f.tokenA,method:'POST',body:{sucursal_id:ids.sucursalA,monto_apertura:0}})).data;
 const body={sucursal_id:ids.sucursalA,sesion_caja_id:cash.id,tipo_comprobante:'BOLETA',items:[{producto_id:ids.productoA,cantidad:2,factor_unidades:1,tipo_venta:'UNIDAD',precio_unitario:10}],pagos:[{metodo:'Efectivo',monto:20}]};
 const data=new Map(),storage={getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
 const ctx=vm.createContext({});vm.runInContext(source,ctx);let first=true;
 const make=()=>ctx.createWebSaleRecovery({storage,scope:()=>({empresa:ids.empresaA,usuario:ids.usuarioA,sucursal:ids.sucursalA}),uuid:randomUUID,locks:{request:(k,o,fn)=>fn()},send:async payload=>{if(first){first=false;throw Error('Respuesta original perdida');}const r=await f.request('/api/sales',{token:f.tokenA,method:'POST',body:payload});if(r.status!==201)throw Object.assign(Error(r.data.error),{status:r.status,code:r.data.code});return r.data;}});
 await assert.rejects(make().submit(body));assert.equal(data.size,1);
 const restored=make();await assert.rejects(restored.retry(),e=>e.status===403&&e.code==='CPE_BRANCH_DISABLED');assert.equal(restored.read(),null);
 for(const table of ['ventas','venta_detalles','venta_pagos','movimientos_caja','movimientos_inventario','sunat_outbox','venta_checkout_comandos'])assert.equal((await f.query('select count(*)::int n from '+table)).rows[0].n,0,table);
 assert.equal(Number((await f.query('select cantidad_disponible from lotes where producto_id=$1 and sucursal_id=$2',[ids.productoA,ids.sucursalA])).rows[0].cantidad_disponible),10);
 await f.query("insert into sunat_sucursales(empresa_id,sucursal_id,ambiente,habilitado,fiscal_json,comprobantes_habilitados) values($1,$2,'beta',true,'{}','[\"01\"]')",[ids.empresaA,ids.sucursalA]);
 await assert.rejects(make().submit(body),e=>e.code==='CPE_DOCUMENT_DISABLED');assert.equal(data.size,0);
 await assert.rejects(make().submit({...body,tipo_comprobante:'NOTA DE CREDITO'}),e=>e.code==='CPE_NOTE_REFERENCE_REQUIRED');assert.equal(data.size,0);
 const order=await make().submit({...body,tipo_comprobante:'ORDEN'});assert.ok(order.id);assert.equal(data.size,0);assert.equal((await f.query('select count(*)::int n from ventas')).rows[0].n,1);
});
