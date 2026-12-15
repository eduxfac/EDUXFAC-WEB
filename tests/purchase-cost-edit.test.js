import test from 'node:test';
import assert from 'node:assert/strict';
import {createFixture,ids} from './helpers/initial-inventory-template-fixture.js';

test('corrección de precio de compra: precisión, auditoría, aislamiento y permiso exclusivo de Administrador',async t=>{
 const f=await createFixture();t.after(()=>f.close());
 const route='/api/admin/products/'+ids.productoA+'/purchase-cost';
 const original=(await f.query('update lotes set costo_unitario=4.29,valor_base_costos=0 where producto_id=$1 and sucursal_id=$2 returning *',[ids.productoA,ids.sucursalA])).rows[0];
 await f.query(`insert into movimientos_inventario(empresa_id,sucursal_id,producto_id,lote_id,tipo,cantidad,costo_unitario,usuario_id)
 values($1,$2,$3,$4,'INVENTARIO_INICIAL',10,4.29,$5)`,[ids.empresaA,ids.sucursalA,ids.productoA,original.id,ids.usuarioA]);
 await f.query('insert into precios_producto(producto_id,sucursal_id,tipo,factor_unidades,precio_venta) values($1,$2,$3,1,3)',[ids.productoA,ids.sucursalA,'unidad']);
 const history=(await f.query('select * from movimientos_inventario order by id')).rows;
 const prices=(await f.query('select * from precios_producto order by id')).rows;
 const other=await f.snapshotB();
 const base={sucursal_id:ids.sucursalA,lote_id:original.id,costo_unitario:'1.025',costo_anterior:'4.29',stock_anterior:'10',motivo:'Corrección de costo inicial de prueba'};
 const save=body=>f.request(route,{token:f.tokenA,method:'PUT',body});
 const lots=await f.request(route+'?sucursal_id='+ids.sucursalA,{token:f.tokenA});assert.equal(lots.status,200);assert.equal(Number(lots.data.lots[0].costo_unitario),4.29);
 for(const invalid of ['',null,0,-1,'NaN','1.123456789','1e2',{},1000000000]){const r=await save({...base,costo_unitario:invalid});assert.equal(r.status,400,JSON.stringify(r));}
 assert.equal((await save({...base,motivo:''})).status,400);
 assert.equal((await save({...base,costo_anterior:'4.28'})).status,409);
 assert.equal((await save({...base,stock_anterior:'9'})).status,409);
 assert.equal((await f.query('select count(*)::int n from movimientos_inventario')).rows[0].n,1);
 const saved=await save(base);assert.equal(saved.status,200,JSON.stringify(saved));assert.equal(saved.data.changed,true);assert.equal(Number(saved.data.costo_unitario),1.025);
 const lot=(await f.query('select * from lotes where id=$1',[original.id])).rows[0];
 assert.deepEqual({...lot,costo_unitario:original.costo_unitario},original);
 const currentHistory=(await f.query('select * from movimientos_inventario order by id')).rows;
 for(const row of history)assert.deepEqual(currentHistory.find(r=>r.id===row.id),row);
 const ledger=(await f.query('select sum(cantidad)::text qty,sum(cantidad*costo_unitario)::text value from movimientos_inventario where lote_id=$1',[original.id])).rows[0];assert.equal(Number(ledger.qty),10);assert.equal(Number(ledger.value),10.25);
 assert.deepEqual((await f.query('select * from precios_producto order by id')).rows,prices);assert.deepEqual(await f.snapshotB(),other);
 const audit=(await f.query("select detalle from auditoria where accion='MODIFICAR_PRECIO_COMPRA'")).rows;assert.equal(audit.length,1);assert.equal(audit[0].detalle.costo_nuevo,'1.025');assert.equal(audit[0].detalle.motivo,base.motivo);
 assert.equal((await save(base)).status,409,'No repetir corrección con snapshot antiguo');
 const same=await save({...base,costo_anterior:'1.025'});assert.equal(same.status,200);assert.equal(same.data.changed,false);assert.equal((await f.query('select count(*)::int n from movimientos_inventario')).rows[0].n,3);
 const unauthorized=await f.request(route,{token:f.tokenB,method:'PUT',body:base});assert.equal(unauthorized.status,403);
 const otherLot=(await f.query('select id from lotes where producto_id=$1',[ids.productoB])).rows[0].id;
 assert.equal((await save({...base,costo_anterior:'1.025',lote_id:otherLot})).status,404);
 const warehouse=(await f.query("select id from roles where nombre='Almacén'")).rows[0].id;
 await f.query('update usuario_sucursal set rol_id=$3 where usuario_id=$1 and sucursal_id=$2',[ids.usuarioA,ids.sucursalA,warehouse]);
 // Sigue siendo administrador en A2: ese rol no autoriza corregir A.
 assert.equal((await save({...base,costo_anterior:'1.025',costo_unitario:'3.40'})).status,403);
 assert.equal((await f.request(route+'?sucursal_id='+ids.sucursalA,{token:f.tokenA})).status,403);
 await f.query('update usuario_sucursal set rol_id=$2 where usuario_id=$1',[ids.usuarioA,warehouse]);
 for(const module of ['productsAdmin','financialCost'])await f.query('insert into usuario_permisos(usuario_id,modulo,puede_ver,puede_editar,puede_crear) values($1,$2,true,true,true)',[ids.usuarioA,module]);
 assert.equal((await save({...base,costo_anterior:'1.025'})).status,403,'Los permisos delegados no sustituyen el rol de Administrador');
 assert.equal(Number((await f.query('select costo_unitario from lotes where id=$1',[original.id])).rows[0].costo_unitario),1.025);
});

test('fallo al auditar revierte costo y revalorizaciones en la misma transacción',async t=>{
 const f=await createFixture();t.after(()=>f.close());
 const lot=(await f.query('update lotes set costo_unitario=8.08 where producto_id=$1 returning *',[ids.productoA])).rows[0];
 await f.db.exec(`create function reject_cost_audit() returns trigger language plpgsql as $$ begin if NEW.accion='MODIFICAR_PRECIO_COMPRA' then raise exception 'fallo sintético de auditoría'; end if; return NEW; end; $$;
 create trigger reject_cost_audit before insert on auditoria for each row execute function reject_cost_audit();`);
 const result=await f.request('/api/admin/products/'+ids.productoA+'/purchase-cost',{token:f.tokenA,method:'PUT',body:{sucursal_id:ids.sucursalA,lote_id:lot.id,costo_unitario:'3.40',costo_anterior:'8.08',stock_anterior:'10',motivo:'Corrección sintética'}});
 assert.equal(result.status,400);assert.match(result.data.error,/fallo sintético/);
 assert.deepEqual((await f.query('select * from lotes where id=$1',[lot.id])).rows[0],lot);
 assert.equal((await f.query("select count(*)::int n from movimientos_inventario where tipo='REVALORIZACION_COSTO'")).rows[0].n,0);
 await f.db.exec('drop trigger reject_cost_audit on auditoria');
 const saved=await f.request('/api/admin/products/'+ids.productoA+'/purchase-cost',{token:f.tokenA,method:'PUT',body:{sucursal_id:ids.sucursalA,lote_id:lot.id,costo_unitario:'3.40',costo_anterior:'8.08',stock_anterior:'10',motivo:'Corrección sintética'}});
 assert.equal(saved.status,200,JSON.stringify(saved));assert.equal(Number(saved.data.costo_unitario),3.4);assert.equal(Number(saved.data.stock),10);
});
