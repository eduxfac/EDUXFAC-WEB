import test from 'node:test';
import assert from 'node:assert/strict';
import {createFixture,ids} from './helpers/active-search-fixture.js';
test('índice ligero: páginas completas, aislamiento, permisos y selección vigente',async t=>{
 const f=await createFixture();t.after(()=>f.close());
 const url=(scope='sales',branch=ids.sucursalA)=>`/api/${scope==='admin'?'admin/':''}products/search-index?sucursal_id=${branch}`;
 const get=(path,token=f.tokenA)=>f.request(path,{token});
 await t.test('identidad, stock y precio de venta; no devuelve costos ni datos de otras empresas',async()=>{
  const result=await get(url());assert.equal(result.status,200);assert.equal(result.data.rows.length,1);
  assert.deepEqual(Object.keys(result.data.rows[0]).sort(),['activo','codigo_anterior','codigo_barras','codigo_interno','fecha_vencimiento','id','laboratorio','nombre','precio','principio_activo','stock']);
  assert.equal(result.data.rows[0].fecha_vencimiento,null);
  assert.equal(Number(result.data.rows[0].precio),0);
  assert.equal(Number(result.data.rows[0].stock),10);
  assert.equal(result.data.rows[0].id,ids.productoA);assert.equal(result.data.next_cursor,null);
  assert.equal((await get(url('sales',ids.sucursalB))).status,403);
  assert.equal((await get(url(),null)).status,401);
  assert.equal((await get(url()+'&after=invalid')).status,400);
 });
 await t.test('precarga el vencimiento más próximo con stock de la sucursal y coincide con Ventas',async()=>{
  const lot=async(branch,name,date,qty)=>f.query('insert into lotes(producto_id,sucursal_id,numero_lote,fecha_vencimiento,cantidad_inicial,cantidad_disponible) values($1,$2,$3,$4,$5,$5)',[ids.productoA,branch,'IDX-EXP-'+name,date,qty]);
  const verify=async expected=>{
   const index=await get(url()),live=await get('/api/products?sucursal_id='+ids.sucursalA+'&product_id='+ids.productoA+'&search_scope=ventas');
   assert.equal(index.status,200);assert.equal(live.status,200);
   assert.equal(index.data.rows[0].fecha_vencimiento,expected);assert.equal(live.data[0].fecha_vencimiento,expected);
   assert.equal(Number(index.data.rows[0].stock),Number(live.data[0].stock));
  };
  await verify(null);await lot(ids.sucursalA,'POSTERIOR','2099-05-04',2);await lot(ids.sucursalA,'PRIMERO','2098-02-01',3);
  await lot(ids.sucursalA,'AGOTADO','2020-01-01',0);await lot(ids.sucursalA,'NEGATIVO','2019-01-01',-1);
  await lot(ids.sucursalA2,'OTRA-SUCURSAL','2021-01-01',7);await verify('2098-02-01');
  await f.query("update lotes set cantidad_disponible=0 where numero_lote='IDX-EXP-PRIMERO' and producto_id=$1",[ids.productoA]);await verify('2099-05-04');
  await lot(ids.sucursalA,'VENCIDO-CON-STOCK','2020-01-01',1);await verify('2020-01-01');
  await f.query("delete from lotes where producto_id=$1 and numero_lote like 'IDX-EXP-%'",[ids.productoA]);await verify(null);
 });
 await t.test('precio coincide con Ventas: local antes que general, vigente y unidad base',async()=>{
  const price=async(branch,value,since,factor=1,until=null)=>f.query('insert into precios_producto(producto_id,sucursal_id,precio_venta,vigente_desde,factor_unidades,vigente_hasta) values($1,$2,$3,$4,$5,$6)',[ids.productoA,branch,value,since,factor,until]);
  const verify=async(branch,expected)=>{
   const index=await get(url('sales',branch));assert.equal(index.status,200);
   assert.equal(Number(index.data.rows.find(p=>p.id===ids.productoA).precio),expected);
   const live=await get('/api/products?sucursal_id='+branch+'&product_id='+ids.productoA+'&search_scope=ventas');assert.equal(live.status,200);assert.equal(Number(live.data[0].precio),expected);
  };
  await price(null,4.5,'2020-01-01');await price(ids.sucursalA2,99,'2020-01-01');
  await verify(ids.sucursalA,4.5);await verify(ids.sucursalA2,99);
  await price(null,5,'2025-01-01');await verify(ids.sucursalA,5);await verify(ids.sucursalA2,99);
  await price(ids.sucursalA,19.9,'2021-01-01');await price(ids.sucursalA,100,'2026-01-01',10);
  await price(ids.sucursalA,88,'2026-01-01',1,'2026-02-01');await verify(ids.sucursalA,19.9);
  const admin=await get(url('admin'));assert.equal(Number(admin.data.rows[0].precio),19.9);
  await price(ids.sucursalA,0,'2026-03-01');await verify(ids.sucursalA,0);
 });
 await t.test('stock suma lotes solo en la sucursal elegida, con fracciones y sin modificar otras empresas',async()=>{
  const before=await f.snapshotB();
  await f.query("insert into lotes(producto_id,sucursal_id,numero_lote,cantidad_inicial,cantidad_disponible) values($1,$2,'IDX-FRACCION',1.125,1.125)",[ids.productoA,ids.sucursalA]);
  await f.query("insert into lotes(producto_id,sucursal_id,numero_lote,cantidad_inicial,cantidad_disponible) values($1,$2,'IDX-OTRA',99,99)",[ids.productoA,ids.sucursalA2]);
  assert.equal(Number((await get(url())).data.rows[0].stock),11.125);
  assert.equal(Number((await get(url('sales',ids.sucursalA2))).data.rows[0].stock),99);
  assert.deepEqual(await f.snapshotB(),before);
  await f.query("delete from lotes where numero_lote in ('IDX-FRACCION','IDX-OTRA')");
 });
 await t.test('65 productos adicionales recorren todas las páginas sin duplicados',async()=>{
  await f.query("insert into productos(empresa_id,codigo_interno,nombre) select $1,'IDX-'||n,'Shampoo Prueba '||n from generate_series(1,65) n",[ids.empresaA]);
  await f.query("insert into producto_sucursal(producto_id,sucursal_id,origen) select id,$1,'operacion' from productos where empresa_id=$2 and codigo_interno like 'IDX-%'",[ids.sucursalA,ids.empresaA]);
  const all=[];let after=null;
  do{
   const result=await get(url()+'&limit=20'+(after?'&after='+after:''));assert.equal(result.status,200);
   assert(result.data.rows.length<=20);all.push(...result.data.rows.map(p=>p.id));after=result.data.next_cursor;
  }while(after);
  assert.equal(all.length,66);assert.equal(new Set(all).size,66);
  const otherBranch=await get(url('sales',ids.sucursalA2));assert.equal(otherBranch.data.rows.length,1);
  const initial=await get('/api/products?sucursal_id='+ids.sucursalA+'&search_scope=ventas&limit=30&q=');
  const sorted=(await f.query("select p.id from productos p join producto_sucursal ps on ps.producto_id=p.id where p.empresa_id=$1 and ps.sucursal_id=$2 and ps.activo=true order by p.nombre,p.id limit 30",[ids.empresaA,ids.sucursalA])).rows;
  assert.equal(initial.status,200);assert.equal(initial.data.length,30);assert.deepEqual(initial.data.map(p=>p.id),sorted.map(p=>p.id));
  assert((await get(url())).data.rows.some(p=>p.codigo_interno.startsWith('IDX-')&&Number(p.stock)===0));
 });
 await t.test('Ventas excluye desactivados; Productos los conserva para administración',async()=>{
  await f.query('update producto_sucursal set activo=false where producto_id=$1 and sucursal_id=$2',[ids.productoA,ids.sucursalA]);
  assert(!(await get(url())).data.rows.some(p=>p.id===ids.productoA));
  const admin=await get(url('admin'));assert.equal(admin.status,200);assert.equal(admin.data.rows.find(p=>p.id===ids.productoA).activo,false);
 });
 await t.test('seleccionar por ID respeta empresa, sucursal y estado vigentes',async()=>{
  const select=id=>get('/api/products?sucursal_id='+ids.sucursalA+'&product_id='+id+'&search_scope=ventas');
  assert.deepEqual((await select(ids.productoA)).data,[]);assert.deepEqual((await select(ids.productoB)).data,[]);
  assert.equal((await select('bad-id')).status,400);
  await f.query('update producto_sucursal set activo=true where producto_id=$1 and sucursal_id=$2',[ids.productoA,ids.sucursalA]);
  await f.query('update lotes set cantidad_disponible=7 where producto_id=$1 and sucursal_id=$2',[ids.productoA,ids.sucursalA]);
  const response=await select(ids.productoA);assert.equal(response.status,200);assert.equal(response.data.length,1);assert.equal(Number(response.data[0].stock),7);
 });
 await t.test('revocar permisos impide descargar ambos índices',async()=>{
  await f.query("update usuario_sucursal set rol_id=(select id from roles where nombre='Cajero / Vendedor') where usuario_id=$1",[ids.usuarioA]);
  for(const module of ['sales','productsAdmin'])await f.query('insert into usuario_permisos(usuario_id,modulo,puede_ver) values($1,$2,false)',[ids.usuarioA,module]);
  assert.equal((await get(url())).status,403);assert.equal((await get(url('admin'))).status,403);
 });
});
