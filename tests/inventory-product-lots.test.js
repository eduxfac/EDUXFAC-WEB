import test from 'node:test';
import assert from 'node:assert/strict';
import {createFixture,ids} from './helpers/initial-inventory-template-fixture.js';

test('Inventory readers see all product lots in their branch without cost or edit permission',async t=>{
 const f=await createFixture();t.after(()=>f.close());
 await f.query("update lotes set fecha_vencimiento='2028-02-29' where producto_id=$1",[ids.productoA]);
 for(const [number,expiry,qty] of [['SEGUNDO','2040-12-31',3],['AGOTADO','2027-01-01',0],[null,null,2]]){
  await f.query('insert into lotes(producto_id,sucursal_id,numero_lote,fecha_vencimiento,cantidad_inicial,cantidad_disponible) values($1,$2,$3,$4,$5,$5)',[ids.productoA,ids.sucursalA,number,expiry,qty]);
 }
 await f.query("insert into lotes(producto_id,sucursal_id,numero_lote,fecha_vencimiento,cantidad_inicial,cantidad_disponible) values($1,$2,'OTRA SUCURSAL','2030-01-01',1,1)",[ids.productoA,ids.sucursalA2]);
 const sellerRole=(await f.query("select id from roles where nombre='Cajero / Vendedor'")).rows[0].id;
 await f.query('update usuario_sucursal set rol_id=$2 where usuario_id=$1',[ids.usuarioA,sellerRole]);
 await f.query("insert into usuario_permisos(usuario_id,modulo,puede_ver) values($1,'inventory',true)",[ids.usuarioA]);
 const url='/api/inventory/products?sucursal_id='+ids.sucursalA+'&q=exclusivo';
 const result=await f.request(url,{token:f.tokenA});assert.equal(result.status,200,JSON.stringify(result.data));assert.equal(result.data.length,1);
 const p=result.data[0];assert.equal(Number(p.stock),15);assert.equal(p.fecha_vencimiento,'2028-02-29');
 assert.equal(p.lotes.length,4);assert.deepEqual(p.lotes.map(x=>x.numero_lote),['AGOTADO','LOTE-A','SEGUNDO',null]);assert.deepEqual(p.lotes.map(x=>x.fecha_vencimiento),['2027-01-01','2028-02-29','2040-12-31',null]);
 assert.equal('costo_compra' in p,false);assert.equal('costo_unitario' in p.lotes[0],false);
 assert.equal((await f.request('/api/products?sucursal_id='+ids.sucursalA,{token:f.tokenA})).status,403,'No Sales permission is needed to read Inventory');
 assert.equal((await f.request('/api/inventory/products/'+p.id+'/lots?sucursal_id='+ids.sucursalA,{token:f.tokenA})).status,403,'Reading lots does not grant expiry editing');
 assert.equal((await f.request('/api/inventory/products?sucursal_id='+ids.sucursalB,{token:f.tokenA})).status,403);
 assert.equal((await f.request(url)).status,401);
 const other=(await f.request('/api/inventory/products?sucursal_id='+ids.sucursalB,{token:f.tokenB})).data;assert.equal(other.length,1);assert.equal(other[0].lotes.length,1);assert.equal(other[0].lotes[0].numero_lote,'LOTE-B');
 // Sales retains its previous payload and stock-based expiry selection.
 const sales=(await f.request('/api/products?sucursal_id='+ids.sucursalB,{token:f.tokenB})).data;assert.equal('lotes' in sales[0],false);
 await f.query('delete from lotes where producto_id=$1',[ids.productoA]);
 const empty=(await f.request(url,{token:f.tokenA})).data[0];assert.deepEqual(empty.lotes,[]);assert.equal(Number(empty.stock),0);
});
