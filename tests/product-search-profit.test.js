import test from 'node:test';
import assert from 'node:assert/strict';
import {createFixture,ids} from './helpers/active-search-fixture.js';

test('laboratorio y ganancias opcionales: consistencia con Ventas y permisos por sucursal',async t=>{
 const f=await createFixture();t.after(()=>f.close());
 const base='/api/products/search-profit?sucursal_id='+ids.sucursalA;
 const index='/api/products/search-index?sucursal_id='+ids.sucursalA;
 const get=(url,token=f.tokenA)=>f.request(url,{token});
 const verify=async()=>{
  const profit=await get(base),live=await get('/api/products?sucursal_id='+ids.sucursalA+'&product_id='+ids.productoA+'&search_scope=ventas');
  assert.equal(profit.status,200,JSON.stringify(profit.data));assert.equal(live.status,200);
  const row=profit.data.rows.find(p=>p.id===ids.productoA);
  assert.deepEqual(Object.keys(row).sort(),['costo_compra','ganancia_porcentaje','id']);
  assert.equal(row.costo_compra,Number(live.data[0].costo_compra));
  assert.equal(row.ganancia_porcentaje,live.data[0].ganancia_porcentaje);return row.ganancia_porcentaje;
 };
 await t.test('laboratorio se precarga sin consultar costos ni devolver ganancias en la respuesta base',async()=>{
  const lab=(await f.query('insert into laboratorios(empresa_id,nombre) values($1,$2) returning id',[ids.empresaA,'LAB DEMO A'])).rows[0].id;
  await f.query('update productos set laboratorio_id=$1 where id=$2',[lab,ids.productoA]);
  const result=await get(index);assert.equal(result.status,200);assert.equal(result.data.rows[0].laboratorio,'LAB DEMO A');
  assert.equal(result.data.can_preload_profit,true);assert(!JSON.stringify(result.data.rows).match(/costo|cost_basis|ganancia|utilidad/));
 });
 await t.test('solo consulta ganancias con sesión, sucursal y cursor válidos',async()=>{
  assert.equal((await get(base,null)).status,401);
  assert.equal((await get('/api/products/search-profit?sucursal_id='+ids.sucursalB)).status,403);
  assert.equal((await get(base+'&after=invalid')).status,400);
  assert.equal((await get('/api/products/search-profit')).status,400);
 });
 await t.test('porcentaje igual al de Ventas; costo desconocido, cero, negativo y positivo',async()=>{
  assert.equal(await verify(),null);
  await f.query('update lotes set costo_unitario=2 where producto_id=$1 and sucursal_id=$2',[ids.productoA,ids.sucursalA]);
  await f.query('insert into precios_producto(producto_id,sucursal_id,precio_venta) values($1,$2,5)',[ids.productoA,ids.sucursalA]);
  assert.equal(await verify(),150);
  await f.query('update precios_producto set precio_venta=2 where producto_id=$1 and sucursal_id=$2',[ids.productoA,ids.sucursalA]);assert.equal(await verify(),0);
  await f.query('update precios_producto set precio_venta=1 where producto_id=$1 and sucursal_id=$2',[ids.productoA,ids.sucursalA]);assert.equal(await verify(),-50);
  const other=await get('/api/products/search-profit?sucursal_id='+ids.sucursalA2);assert.equal(other.status,200);assert.equal(other.data.rows[0].ganancia_porcentaje,null);
 });
 await t.test('costo y ganancia usan compras y correcciones acumuladas, excluyendo compras anuladas',async()=>{
  await f.query('update precios_producto set precio_venta=5 where producto_id=$1 and sucursal_id=$2',[ids.productoA,ids.sucursalA]);
  const purchase=async(value,date,cancelled=false)=>{
   const id=(await f.query('insert into compras(empresa_id,sucursal_id,fecha,created_at,anulada_at) values($1,$2,$3::date,$3::timestamptz,case when $4 then now() end) returning id',[ids.empresaA,ids.sucursalA,date,cancelled])).rows[0].id;
   await f.query('insert into compra_detalles(compra_id,producto_id,cantidad,costo_unitario,total) values($1,$2,1,$3,$3)',[id,ids.productoA,value]);
  };
  await purchase(4,'2030-01-01');assert.equal(await verify(),25);
  await purchase(99,'2031-01-01',true);assert.equal(await verify(),25);
  await f.query("insert into movimientos_inventario(empresa_id,sucursal_id,producto_id,tipo,cantidad,costo_unitario,created_at) values($1,$2,$3,'REVALORIZACION_COSTO',1,3.05,'2032-01-01')",[ids.empresaA,ids.sucursalA,ids.productoA]);
  assert(Math.abs((await verify())-63.9344262295)<0.00001);
  await purchase(0,'2033-01-01');assert.equal(await verify(),null);
  assert.doesNotMatch(JSON.stringify((await get(base)).data),/cost_basis|sale_price/);
 });
 await t.test('paginación sin duplicados ni otras empresas',async()=>{
  await f.query("insert into productos(empresa_id,codigo_interno,nombre) select $1,'GAIN-'||n,'Ganancia prueba '||n from generate_series(1,65) n",[ids.empresaA]);
  await f.query("insert into producto_sucursal(producto_id,sucursal_id,origen) select id,$1,'operacion' from productos where empresa_id=$2 and codigo_interno like 'GAIN-%'",[ids.sucursalA,ids.empresaA]);
  const found=[];let after=null;
  do{
   const result=await get(base+'&limit=20'+(after?'&after='+after:''));assert.equal(result.status,200);assert(result.data.rows.length<=20);
   found.push(...result.data.rows.map(p=>p.id));after=result.data.next_cursor;
  }while(after);
  assert.equal(found.length,66);assert.equal(new Set(found).size,66);assert(!found.includes(ids.productoB));
 });
 await t.test('ganancias requieren permiso propio; tener acceso al costo no concede ganancias',async()=>{
  await f.query("update usuario_sucursal set rol_id=(select id from roles where nombre='Cajero / Vendedor') where usuario_id=$1",[ids.usuarioA]);
  for(const [module,allowed] of [['sales',true],['financialCost',true],['financialProfit',false]])await f.query('insert into usuario_permisos(usuario_id,modulo,puede_ver) values($1,$2,$3)',[ids.usuarioA,module,allowed]);
  let result=await get(base);assert.equal(result.status,200);assert.equal(result.data.financial_view,'cost');
  assert.deepEqual(Object.keys(result.data.rows[0]).sort(),['costo_compra','id']);
  assert.notEqual((await get(index)).data.can_preload_profit,true);assert.equal((await get(index)).data.can_preload_cost,true);
  await f.query("update usuario_permisos set puede_ver=(modulo='financialProfit' or modulo='sales') where usuario_id=$1",[ids.usuarioA]);
  result=await get(base);assert.equal(result.status,200);assert.equal(result.data.financial_view,'profit');assert.equal((await get(index)).data.can_preload_profit,true);
  assert.doesNotMatch(JSON.stringify((await get(base)).data),/cost_basis|sale_price|costo/);
  await f.query("update usuario_permisos set puede_ver=false where usuario_id=$1 and modulo='financialProfit'",[ids.usuarioA]);assert.equal((await get(base)).status,403);
  assert.notEqual((await get(index)).data.can_preload_cost,true);
 });
});
