import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import ExcelJS from 'exceljs';
const {createFixture,ids}=await import(process.env.EDUXFAC_CATALOG_NATIVE==='yes'?'./helpers/catalog-native-fixture.js':'./helpers/initial-inventory-template-fixture.js');
import {INITIAL_COLUMNS} from '../server/src/initial-inventory.js';

test('Independent branch catalogs preserve history and isolate identities and operations',async t=>{
 const f=await createFixture();t.after(()=>f.close());
 const company=ids.empresaA,a=ids.sucursalA,b=ids.sucursalA2;
 const request=(route,options={})=>f.request(route,{token:f.tokenA,...options});
 const activation=await readFile(new URL('../database/activate_catalogo_20606624043.sql',import.meta.url),'utf8');
 await f.query("update empresas set ruc='20606624043' where id=$1",[company]);
 const otherBefore=await f.snapshotB();
 await t.test('activation refuses to guess ownership of an existing shared product',async()=>{
  await assert.rejects(()=>f.db.exec(activation),/sin sucursal o compartidos/);await f.db.exec('rollback');
  assert.equal((await f.query('select catalogo_por_sucursal enabled from empresas where id=$1',[company])).rows[0].enabled,false);
 });
 await t.test('activation preserves IDs, stock and existing prices',async()=>{
  await f.query('delete from producto_sucursal where producto_id=$1 and sucursal_id=$2',[ids.productoA,b]);
  await f.query("insert into precios_producto(producto_id,tipo,precio_venta) values($1,'unidad',4.25)",[ids.productoA]);
  await f.db.exec(activation);
  const p=(await f.query('select id,catalogo_sucursal_id from productos where id=$1',[ids.productoA])).rows[0];
  assert.equal(p.id,ids.productoA);assert.equal(p.catalogo_sucursal_id,a);
  assert.equal(Number((await f.query('select sum(cantidad_disponible) n from lotes where producto_id=$1',[p.id])).rows[0].n),10);
  const price=(await f.query('select sucursal_id,precio_venta from precios_producto where producto_id=$1',[p.id])).rows[0];assert.equal(price.sucursal_id,a);assert.equal(Number(price.precio_venta),4.25);
  await f.db.exec(activation);assert.equal((await f.query("select count(*)::int n from auditoria where accion='ACTIVAR_CATALOGO_SUCURSAL' and empresa_id=$1",[company])).rows[0].n,1);
 });
 function body(branch,overrides={}){return {sucursal_id:branch,codigo_interno:'P000015',codigo_barras:'7750000000015',nombre:'LIMONADA MARKO 300 ML',unidad_medida:'UNIDAD',stock_minimo:2,precio:branch===a?1.2:1.8,tipo_afectacion_igv:'10',...overrides};}
 let pa,pb;
 await t.test('same internal code, name and barcode may exist at two branches with different prices',async()=>{
  const ra=await request('/api/admin/products',{method:'POST',body:body(a)}),rb=await request('/api/admin/products',{method:'POST',body:body(b)});
  assert.equal(ra.status,201,JSON.stringify(ra));assert.equal(rb.status,201,JSON.stringify(rb));pa=ra.data;pb=rb.data;assert.notEqual(pa.id,pb.id);assert.equal(pa.catalogo_sucursal_id,a);assert.equal(pb.catalogo_sucursal_id,b);
  const prices=(await f.query('select producto_id,precio_venta,sucursal_id from precios_producto where producto_id=any($1::uuid[])',[[pa.id,pb.id]])).rows;
  assert.equal(Number(prices.find(p=>p.producto_id===pa.id).precio_venta),1.2);assert.equal(Number(prices.find(p=>p.producto_id===pb.id).precio_venta),1.8);
 });
 await t.test('the next internal code is generated only from the selected branch',async()=>{
  assert.equal((await request('/api/admin/products/next-code')).status,400);
  assert.equal((await request('/api/admin/products/next-code?sucursal_id='+ids.sucursalB)).status,403);
  assert.equal((await request('/api/admin/products/next-code?sucursal_id='+a)).data.codigo_interno,'P000016');
  await request('/api/admin/products',{method:'POST',body:body(b,{codigo_interno:'P000145',nombre:'Producto local Cultura',codigo_barras:'7750000000145'})});
  assert.equal((await request('/api/admin/products/next-code?sucursal_id='+b)).data.codigo_interno,'P000146');
  assert.equal((await request('/api/admin/products/next-code?sucursal_id='+a)).data.codigo_interno,'P000016');
 });
 await t.test('duplicates remain forbidden within one branch, including direct SQL',async()=>{
  assert.equal((await request('/api/admin/products',{method:'POST',body:body(a)})).status,409);
  assert.equal((await request('/api/admin/products',{method:'POST',body:body(a,{codigo_interno:'DIFFERENT'})})).status,409);
  await assert.rejects(()=>f.query('insert into productos(empresa_id,catalogo_sucursal_id,codigo_interno,nombre) values($1,$2,$3,$4)',[company,a,pa.codigo_interno,'Another name']),e=>e.code==='23505');
  const concurrent=await Promise.all([request('/api/admin/products',{method:'POST',body:body(a,{codigo_interno:'RACE',nombre:'Concurrent product',codigo_barras:'RACE'})}),request('/api/admin/products',{method:'POST',body:body(a,{codigo_interno:'RACE',nombre:'Concurrent product',codigo_barras:'RACE'})})]);
  assert.deepEqual(concurrent.map(r=>r.status).sort(),[201,409]);
 });
 await t.test('editing a product at Cultura does not change Surihuaylla',async()=>{
  const update=await request('/api/admin/products/'+pb.id,{method:'PUT',body:body(b,{nombre:'LIMONADA MARKO CULTURA',precio:2.4})});assert.equal(update.status,200,JSON.stringify(update));
  const unchanged=(await f.query('select nombre from productos where id=$1',[pa.id])).rows[0];assert.equal(unchanged.nombre,'LIMONADA MARKO 300 ML');
  assert.equal(Number((await f.query('select precio_venta from precios_producto where producto_id=$1 and vigente_hasta is null',[pa.id])).rows[0].precio_venta),1.2);
  assert.equal((await request('/api/admin/products/'+pa.id+'/usage?sucursal_id='+b)).status,403);
  assert.equal((await request('/api/admin/products/'+pa.id+'?sucursal_id='+b,{method:'DELETE'})).status,403);
  assert.equal((await request('/api/products/'+pa.id+'/presentations?sucursal_id='+b)).status,403);
 });
 async function file(row){const wb=new ExcelJS.Workbook(),ws=wb.addWorksheet('Inventario inicial');ws.addRow(INITIAL_COLUMNS.map(x=>x[1]));ws.addRow(INITIAL_COLUMNS.map(([key])=>row[key]??null));return Buffer.from(await wb.xlsx.writeBuffer()).toString('base64');}
 function opening(price,stock){return {codigo_interno:'P000777',codigo_barras:'7750000000777',nombre:'Producto de importación',unidad_medida:'UNIDAD',stock,stock_minimo:2,costo:0.5,precio:price,lote:'LOT-1',vencimiento:'2029-12-31',tipo_afectacion_igv:'10'};}
 async function importOpening(branch,price,stock){const file_base64=await file(opening(price,stock));const preview=await request('/api/import/inventory/preview',{method:'POST',body:{sucursal_id:branch,file_base64}});assert.equal(preview.status,200,JSON.stringify(preview));assert.equal(preview.data.errores,0,JSON.stringify(preview.data.errors));return request('/api/import/inventory/commit',{method:'POST',body:{sucursal_id:branch,file_base64,preview_sha256:preview.data.sha256}});}
 let ia,ib;
 await t.test('initial inventories may repeat identity across branches and keep local stock and price',async()=>{
  const ra=await importOpening(a,1.3,13),rb=await importOpening(b,5.2,7);assert.equal(ra.status,201,JSON.stringify(ra));assert.equal(rb.status,201,JSON.stringify(rb));
  const rows=(await f.query("select p.id,p.catalogo_sucursal_id,l.cantidad_disponible,pp.precio_venta from productos p join lotes l on l.producto_id=p.id join precios_producto pp on pp.producto_id=p.id where p.empresa_id=$1 and p.codigo_interno='P000777'",[company])).rows;
  ia=rows.find(r=>r.catalogo_sucursal_id===a);ib=rows.find(r=>r.catalogo_sucursal_id===b);assert.notEqual(ia.id,ib.id);assert.equal(Number(ia.cantidad_disponible),13);assert.equal(Number(ib.cantidad_disponible),7);assert.equal(Number(ib.precio_venta),5.2);
  for(const branch of [a,b]){const products=await request('/api/products?sucursal_id='+branch+'&q=P000777');assert.equal(products.status,200);assert.equal(products.data.length,1);assert.equal(products.data[0].id,branch===a?ia.id:ib.id);}
 });
 await t.test('purchase and database guards reject a product ID belonging to the other branch',async()=>{
  await assert.rejects(()=>f.query("insert into producto_sucursal(producto_id,sucursal_id,origen) values($1,$2,'test')",[ia.id,b]),e=>e.code==='23514');
  await assert.rejects(()=>f.query("insert into precios_producto(producto_id,sucursal_id,precio_venta) values($1,$2,99)",[ia.id,b]),e=>e.code==='23514');
  const supplier=randomUUID();await f.query("insert into proveedores(id,empresa_id,razon_social) values($1,$2,'Proveedor de prueba')",[supplier,company]);
  const before=(await f.query('select count(*)::int n from compras where empresa_id=$1',[company])).rows[0].n;
  const purchase=await request('/api/purchases',{method:'POST',body:{sucursal_id:b,proveedor_id:supplier,tipo_documento:'FACTURA',serie:'F001',numero:'999',fecha:'2026-11-28',tipo_compra:'Mercadería',moneda:'PEN',items:[{producto_id:ia.id,cantidad:1,costo_unitario:1,numero_lote:'INVALID'}]}});assert.equal(purchase.status,400,JSON.stringify(purchase));
  assert.equal((await f.query('select count(*)::int n from compras where empresa_id=$1',[company])).rows[0].n,before);
 });
 await t.test('transfers require an explicit destination product and keep destination price',async()=>{
  const transfer={sucursal_origen_id:a,sucursal_destino_id:b,items:[{producto_id:ia.id,cantidad:2}]};
  assert.equal((await request('/api/transfers',{method:'POST',body:transfer})).status,400);
  transfer.items[0].producto_destino_id=ib.id;const result=await request('/api/transfers',{method:'POST',body:transfer});assert.equal(result.status,201,JSON.stringify(result));
  const stock=async id=>Number((await f.query('select sum(cantidad_disponible) n from lotes where producto_id=$1',[id])).rows[0].n);
  assert.equal(await stock(ia.id),11);assert.equal(await stock(ib.id),9);
  assert.equal(Number((await f.query('select precio_venta from precios_producto where producto_id=$1 and vigente_hasta is null',[ib.id])).rows[0].precio_venta),5.2);
  const details=(await f.query('select producto_id,producto_destino_id from transferencia_detalles where transferencia_id=$1',[result.data.id])).rows[0];assert.equal(details.producto_id,ia.id);assert.equal(details.producto_destino_id,ib.id);
  const options=await request('/api/transfers/destination-products?sucursal_origen_id='+a+'&sucursal_destino_id='+b);assert.equal(options.status,200);assert(options.data.productos.every(p=>p.id!==ia.id));assert(!Object.hasOwn(options.data.productos[0],'precio'));
 });
 await t.test('wrong branch or company IDs cannot be used as transfer destinations',async()=>{
  for(const id of [pa.id,ids.productoB]){const result=await request('/api/transfers',{method:'POST',body:{sucursal_origen_id:a,sucursal_destino_id:b,items:[{producto_id:ia.id,producto_destino_id:id,cantidad:1}]}});assert.equal(result.status,400,JSON.stringify(result));}
 });
 await t.test('independent purchases preserve separate costs, prices and stock',async()=>{
  const supplier=randomUUID();await f.query("insert into proveedores(id,empresa_id,razon_social) values($1,$2,'Proveedor compras independientes')",[supplier,company]);
  for(const [branch,product,cost,price,number]of [[a,ia.id,0.75,1.6,'101'],[b,ib.id,2.25,5.8,'102']]){
   const result=await request('/api/purchases',{method:'POST',body:{sucursal_id:branch,proveedor_id:supplier,tipo_documento:'FACTURA',serie:'F001',numero:number,fecha:'2026-11-28',tipo_compra:'Mercadería',moneda:'PEN',items:[{producto_id:product,cantidad:3,costo_unitario:cost,precio_venta:price,numero_lote:'LOCAL-'+number}]}});
   assert.equal(result.status,201,JSON.stringify(result));
   const lot=(await f.query('select costo_unitario from lotes where producto_id=$1 and numero_lote=$2',[product,'LOCAL-'+number])).rows[0];assert.equal(Number(lot.costo_unitario),cost);
  }
  const ra=await request('/api/products?sucursal_id='+a+'&q=P000777'),rb=await request('/api/products?sucursal_id='+b+'&q=P000777');assert.equal(Number(ra.data[0].precio),1.6);assert.equal(Number(rb.data[0].precio),5.8);
 });
 await t.test('request fulfillment checks destination identities and the complete pending quantities',async()=>{
  const created=await request('/api/internal-requests',{method:'POST',body:{sucursal_solicitante_id:b,sucursal_origen_id:a,items:[{producto_id:ib.id,cantidad:1}]}});assert.equal(created.status,201,JSON.stringify(created));
  const command={sucursal_origen_id:a,sucursal_destino_id:b,solicitud_id:created.data.id,items:[{producto_id:ia.id,producto_destino_id:pb.id,cantidad:1}]};
  const wrong=await request('/api/transfers',{method:'POST',body:command});assert.equal(wrong.status,400,JSON.stringify(wrong));
  assert.equal((await f.query('select estado from solicitudes_internas where id=$1',[created.data.id])).rows[0].estado,'PENDIENTE');
  command.items[0].producto_destino_id=ib.id;const right=await request('/api/transfers',{method:'POST',body:command});assert.equal(right.status,201,JSON.stringify(right));
  assert.equal((await f.query('select estado from solicitudes_internas where id=$1',[created.data.id])).rows[0].estado,'ATENDIDA');
 });
 await t.test('product ownership cannot be changed after activation',async()=>{
  await assert.rejects(()=>f.query('update productos set catalogo_sucursal_id=$2 where id=$1',[pa.id,b]),e=>e.code==='23514');
  await assert.rejects(()=>f.query("insert into productos(empresa_id,codigo_interno,nombre) values($1,'NO-BRANCH','Missing branch')",[company]),e=>e.code==='23514');
 });
 await t.test('metadata repair and bootstrap respect independent catalogs',async()=>{
  assert.equal((await request('/api/bootstrap')).data.catalogo_por_sucursal,true);
  const before=Number((await request('/api/inventory/repair-preview?sucursal_id='+a)).data.unidades_vacias);
  await f.query("update productos set unidad_medida='' where id=any($1::uuid[])",[[pa.id,pb.id]]);
  const preview=await request('/api/inventory/repair-preview?sucursal_id='+a);assert.equal(preview.status,200);assert.equal(preview.data.unidades_vacias,before+1);
  const repair=await request('/api/inventory/repair-metadata',{method:'POST',body:{sucursal_id:a}});assert.equal(repair.status,200,JSON.stringify(repair));
  assert.equal((await f.query('select unidad_medida from productos where id=$1',[pb.id])).rows[0].unidad_medida,'');
  await f.query("update productos set unidad_medida='UNIDAD' where id=$1",[pb.id]);
 });
 await t.test('another company and its legacy shared catalog are unchanged',async()=>{
  assert.deepEqual(await f.snapshotB(),otherBefore);
  const result=await f.request('/api/admin/products/next-code',{token:f.tokenB});assert.equal(result.status,200);
  assert.equal((await request('/api/admin/products?sucursal_id='+ids.sucursalB)).status,403);
 });
 if(process.env.EDUXFAC_CATALOG_NATIVE==='yes')await t.test('FORCE RLS permits the mapped destination and rejects another tenant',async()=>{
  await f.query('CREATE ROLE catalog_runtime_test NOSUPERUSER NOBYPASSRLS');
  await f.query('GRANT USAGE ON SCHEMA public TO catalog_runtime_test');
  await f.query('GRANT SELECT ON productos,lotes,transferencias TO catalog_runtime_test');
  await f.query('GRANT SELECT,INSERT ON transferencia_detalles TO catalog_runtime_test');
  await f.query('ALTER TABLE transferencia_detalles ENABLE ROW LEVEL SECURITY; ALTER TABLE transferencia_detalles FORCE ROW LEVEL SECURITY');
  await f.query("CREATE POLICY f10_tenant ON transferencia_detalles TO catalog_runtime_test USING(EXISTS(SELECT 1 FROM transferencias t WHERE t.id=transferencia_detalles.transferencia_id AND t.empresa_id=nullif(current_setting('app.empresa_id',true),'')::uuid)) WITH CHECK(EXISTS(SELECT 1 FROM lotes l WHERE l.id=transferencia_detalles.lote_destino_id AND l.producto_id=transferencia_detalles.producto_id))");
  await f.db.exec(await readFile(new URL('../database/migrations/017_catalogo_independiente_sucursal.sql',import.meta.url),'utf8'));
  const row=(await f.query('select * from transferencia_detalles where producto_id=$1 limit 1',[ia.id])).rows[0];
  const client=await f.db.connect();try{
   await client.query('BEGIN');await client.query('SET LOCAL ROLE catalog_runtime_test');await client.query("select set_config('app.empresa_id',$1,true)",[company]);
   const inserted=await client.query('insert into transferencia_detalles(transferencia_id,producto_id,producto_destino_id,lote_origen_id,lote_destino_id,cantidad,costo_unitario) values($1,$2,$3,$4,$5,1,0.5) returning id',[row.transferencia_id,ia.id,ib.id,row.lote_origen_id,row.lote_destino_id]);assert.equal(inserted.rowCount,1);await client.query('ROLLBACK');
   await client.query('BEGIN');await client.query('SET LOCAL ROLE catalog_runtime_test');await client.query("select set_config('app.empresa_id',$1,true)",[ids.empresaB]);
   await assert.rejects(()=>client.query('insert into transferencia_detalles(transferencia_id,producto_id,producto_destino_id,lote_origen_id,lote_destino_id,cantidad,costo_unitario) values($1,$2,$3,$4,$5,1,0.5)',[row.transferencia_id,ia.id,ib.id,row.lote_origen_id,row.lote_destino_id]),e=>e.code==='42501');await client.query('ROLLBACK');
  }finally{await client.query('ROLLBACK');client.release();}
 });
});
