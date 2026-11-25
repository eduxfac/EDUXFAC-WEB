import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {createFixture,ids} from './helpers/initial-inventory-template-fixture.js';

const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
test('Vencimiento: fecha local legible y ausencia de registro',()=>{
 const context=vm.createContext({});
 vm.runInContext(html.slice(html.indexOf('function saleProductExpiryHtml('),html.indexOf('function renderProducts(){')),context);
 assert.match(context.saleProductExpiryHtml('2029-05-04'),/datetime="2029-05-04">04\/05\/2029<\/time>/);
 for(const value of [null,undefined,'','<img src=x onerror=alert(1)>']){
  assert.match(context.saleProductExpiryHtml(value),/>Sin registro<\/div>/);
 }
});

test('Colores: límites por meses calendario, vencidos y fecha de Lima',()=>{
 const context=vm.createContext({});
 vm.runInContext(html.slice(html.indexOf('function saleProductExpiryHtml('),html.indexOf('function renderProducts(){')),context);
 const now=new Date('2026-11-26T02:00:00Z'); // 25 de noviembre en Lima.
 for(const [date,color] of [['2026-11-24','expired'],['2026-11-25','red'],['2026-12-01','red'],['2027-02-25','red'],['2027-02-26','orange'],['2027-05-25','orange'],['2027-05-26','green'],['2027-06-25','green'],['2027-07-25','green'],['2027-11-25','green'],['2027-11-26','blue']]){
  const result=context.saleProductExpiryHtml(date,now);
  assert.ok(result.includes('sale-expiry-'+color+'"'),date+': '+result);
  assert.match(result,/sale-expiry-dot/);
 }
 assert.match(context.saleProductExpiryHtml('2027-02-28',new Date('2026-11-30T12:00:00Z')),/sale-expiry-red/);
 assert.match(context.saleProductExpiryHtml('2027-02-30',now),/Sin registro/);
 const render=html.slice(html.indexOf('function renderProducts(){'),html.indexOf('async function loadProducts('));
 assert.ok(!render.includes('p.codigo_anterior'));
 assert.ok(render.includes('saleProductExpiryHtml(p.fecha_vencimiento)'));
});

test('Buscador: vencimiento más próximo con stock, aislado por sucursal y empresa',async t=>{
 const f=await createFixture();t.after(()=>f.close());
 await f.query('delete from lotes where producto_id=$1',[ids.productoA]);
 const search=async()=>{
  const response=await f.request('/api/products?sucursal_id='+ids.sucursalA+'&search_scope=ventas&q=P-A',{token:f.tokenA});
  assert.equal(response.status,200,JSON.stringify(response.data));
  return response.data.find(p=>p.id===ids.productoA);
 };
 assert.equal((await search()).fecha_vencimiento,null);
 const lot=async(branch,number,date,qty)=>f.query('insert into lotes(producto_id,sucursal_id,numero_lote,fecha_vencimiento,cantidad_inicial,cantidad_disponible,costo_unitario) values($1,$2,$3,$4,$5,$5,1)',[ids.productoA,branch,number,date,qty]);
 await lot(ids.sucursalA,'SIN-FECHA',null,5);
 assert.equal((await search()).fecha_vencimiento,null);
 await lot(ids.sucursalA,'FECHA-POSTERIOR','2029-05-04',10);
 await lot(ids.sucursalA,'PRIMERO','2028-02-01',3);
 await lot(ids.sucursalA,'AGOTADO','2020-01-01',0);
 await lot(ids.sucursalA,'NEGATIVO','2019-01-01',-1);
 await lot(ids.sucursalA2,'OTRA-SUCURSAL','2021-01-01',7);
 const p=await search();
 assert.equal(p.fecha_vencimiento,'2028-02-01');
 assert.equal(Number(p.stock),17);
 const denied=await f.request('/api/products?sucursal_id='+ids.sucursalA+'&search_scope=ventas',{token:f.tokenB});
 assert.equal(denied.status,403);
 await f.query("update lotes set cantidad_disponible=0 where producto_id=$1 and numero_lote='PRIMERO'",[ids.productoA]);
 assert.equal((await search()).fecha_vencimiento,'2029-05-04');
});
