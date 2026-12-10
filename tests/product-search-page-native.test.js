import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createFixture,ids} from './helpers/catalog-native-fixture.js';
import {applyIndexes} from '../server/src/online-indexes.js';

test('Buscador paginado: precios locales, lotes, índices repetibles y rol con RLS',{
 skip:process.platform!=='win32'||process.env.EDUXFAC_CATALOG_NATIVE!=='yes'
},async t=>{
 const f=await createFixture();t.after(()=>f.close());
 const source=await readFile(new URL('../server/src/app.js',import.meta.url),'utf8');
 const start=source.indexOf('`with matching_products')+1;
 const sql=source.slice(start,source.indexOf('`, [req.user.empresa_id, branch, q, limit, searchActiveIngredient, offset]',start));
 const params=[ids.empresaA,ids.sucursalA,'Producto',30,true,0];
 await f.query("UPDATE productos SET stock_minimo=3 WHERE id=$1",[ids.productoA]);
 await f.query('UPDATE producto_sucursal SET stock_minimo=7 WHERE producto_id=$1 AND sucursal_id=$2',[ids.productoA,ids.sucursalA]);
 await f.query("INSERT INTO precios_producto(producto_id,sucursal_id,tipo,factor_unidades,precio_venta,vigente_desde) VALUES($1,NULL,'UNIDAD',1,2,now()),($1,$2,'UNIDAD',1,5,'2020-01-01'),($1,$2,'CAJA',10,45,now())",[ids.productoA,ids.sucursalA]);
 await f.query("INSERT INTO lotes(producto_id,sucursal_id,numero_lote,cantidad_inicial,cantidad_disponible,costo_unitario,fecha_vencimiento) VALUES($1,$2,'FEFO',3,3,1.12345678,'2028-01-01'),($1,$3,'OTRA',999,999,999,'2027-01-01')",[ids.productoA,ids.sucursalA,ids.sucursalA2]);
 const first=(await f.query(sql,params)).rows;
 assert.equal(first.length,1);assert.equal(first[0].id,ids.productoA);
 assert.equal(Number(first[0].stock),13);assert.equal(Number(first[0].precio),5);
 assert.equal(Number(first[0].stock_minimo),7);assert.equal(Number(first[0].costo_compra),1.12345678);
 assert.equal(first[0].fecha_vencimiento,'2028-01-01');assert.equal(first[0].has_equivalencias,true);
 const snapshot=async()=>{
  const data={};for(const table of ['productos','producto_sucursal','lotes','precios_producto','ventas','compras','movimientos_inventario'])data[table]=(await f.query('SELECT * FROM '+table+' ORDER BY 1')).rows;
  return data;
 };
 const before=await snapshot();
 const manifest=JSON.parse(await readFile(new URL('../database/online-indexes/20261202-search.json',import.meta.url),'utf8'));
 const client=await f.db.connect();
 try{
  await applyIndexes(client,manifest,'postgres');
  assert.equal((await applyIndexes(client,manifest,'postgres')).created.length,0);
  assert.deepEqual((await client.query(sql,params)).rows,first);
  await client.query('CREATE ROLE product_search_reader NOLOGIN NOSUPERUSER NOBYPASSRLS');
  await client.query('GRANT USAGE ON SCHEMA public TO product_search_reader; GRANT SELECT ON ALL TABLES IN SCHEMA public TO product_search_reader');
  await client.query(`ALTER TABLE productos ENABLE ROW LEVEL SECURITY;
   ALTER TABLE productos FORCE ROW LEVEL SECURITY;
   CREATE POLICY search_company ON productos TO product_search_reader USING (empresa_id=current_setting('app.search_company')::uuid);
   ALTER TABLE lotes ENABLE ROW LEVEL SECURITY;
   ALTER TABLE lotes FORCE ROW LEVEL SECURITY;
   CREATE POLICY search_branch ON lotes TO product_search_reader USING (sucursal_id=current_setting('app.search_branch')::uuid)`);
  await client.query('BEGIN READ ONLY');
  try{
   await client.query('SET LOCAL ROLE product_search_reader');
   await client.query("SELECT set_config('app.search_company',$1,true),set_config('app.search_branch',$2,true)",[ids.empresaA,ids.sucursalA]);
   assert.deepEqual((await client.query(sql,params)).rows,first);
   assert.equal((await client.query('SELECT count(*)::int n FROM productos WHERE empresa_id=$1',[ids.empresaB])).rows[0].n,0);
   assert.equal((await client.query('SELECT count(*)::int n FROM lotes WHERE sucursal_id=$1',[ids.sucursalA2])).rows[0].n,0);
   const other=[...params];other[0]=ids.empresaB;
   assert.equal((await client.query(sql,other)).rows.length,0);
  }finally{await client.query('ROLLBACK');}
 }finally{client.release();}
 assert.deepEqual(await snapshot(),before);
});
