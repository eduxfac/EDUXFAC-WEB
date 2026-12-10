import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import ExcelJS from 'exceljs';
const {createFixture,ids,PASSWORD}=await import(process.env.EDUXFAC_CATALOG_NATIVE==='yes'?'./helpers/catalog-native-fixture.js':'./helpers/initial-inventory-template-fixture.js');

test('company consolidation: four branches, subset, exports and server authorization',async t=>{
 const f=await createFixture();t.after(()=>f.close());
 const adminRole=(await f.query("select id from roles where nombre='Administrador'")).rows[0].id;
 const branches=[ids.sucursalA,ids.sucursalA2,randomUUID(),randomUUID()];
 for(let i=2;i<4;i++){
  await f.query('insert into sucursales(id,empresa_id,codigo,nombre) values($1,$2,$3,$4)',[branches[i],ids.empresaA,'S'+i,'Sucursal '+i]);
  await f.query('insert into usuario_sucursal(usuario_id,sucursal_id,rol_id) values($1,$2,$3)',[ids.usuarioA,branches[i],adminRole]);
 }
 const amounts=[10,20,30,40],date='2026-11-29';
 for(let i=0;i<branches.length;i++){
  const branch=branches[i],product=i===0?ids.productoA:randomUUID();
  if(i!==0){await f.query('insert into productos(id,empresa_id,codigo_interno,nombre) values($1,$2,$3,$4)',[product,ids.empresaA,'LOCAL-'+i,'Producto local '+i]);await f.query("insert into producto_sucursal(producto_id,sucursal_id,origen) values($1,$2,'operacion')",[product,branch]);}
  const sale=(await f.query("insert into ventas(empresa_id,sucursal_id,usuario_id,subtotal,total,created_at,estado) values($1,$2,$3,$4,$4,$5::timestamptz,'EMITIDA') returning id",[ids.empresaA,branch,ids.usuarioA,amounts[i],date+'T18:00:00Z'])).rows[0].id;
  await f.query('insert into venta_detalles(venta_id,producto_id,cantidad,cantidad_base,precio_unitario,total,importe_neto,costo_snapshot) values($1,$2,1,1,$3,$3,$3,2)',[sale,product,amounts[i]]);
  await f.query("insert into venta_pagos(venta_id,metodo,monto) values($1,'Efectivo',$2)",[sale,amounts[i]]);
 }
 const period='desde='+date+'&hasta='+date;
 const request=(path,token=f.tokenA,options={})=>f.request(path,{token,...options});
 await t.test('all branches reconcile, including zero-sale branches on other dates',async()=>{
  const r=await request('/api/reports/center/management?'+period);assert.equal(r.status,200,JSON.stringify(r));assert.equal(r.data.rows.length,4);assert.equal(Number(r.data.summary.ventas),100);assert.equal(Number(r.data.summary.costo),8);assert.equal(Number(r.data.summary.utilidad),92);assert.equal(r.data.summary.tickets,4);assert.equal(r.data.rows.reduce((n,r)=>n+Number(r.ventas),0),100);
  const zero=await request('/api/reports/center/management?desde=2020-01-01&hasta=2020-01-01');assert.equal(zero.status,200);assert.equal(zero.data.rows.length,4);assert.equal(Number(zero.data.summary.ventas),0);
 });
 await t.test('subset is applied consistently to every report family and product exports',async()=>{
  const scope='sucursales='+branches.slice(0,2).join(',')+'&'+period;
  for(const type of ['sales','management','users','purchases','suppliers','payments','top-products','low-products','inventory','cancellations','expiry']){const r=await request('/api/reports/center/'+type+'?'+scope);assert.equal(r.status,200,type+': '+JSON.stringify(r));if(['sales','management','users'].includes(type))assert.equal(Number(r.data.summary.ventas),30,type);if(type==='sales')assert(r.data.rows.every(row=>row.sucursal));if(type==='inventory')assert(r.data.rows.every(row=>row.sucursal));}
  const product=await request('/api/reports/center/sales?'+scope+'&view=products');assert.equal(product.status,200,JSON.stringify(product));assert.equal(Number(product.data.summary.ventas),30);
  const salesOptions=await request('/api/reports/sales-options?'+scope);assert.equal(salesOptions.status,200);
  if(f.base){const response=await fetch(f.base+'/api/reports/center/inventory/export.xlsx?'+scope,{headers:{Authorization:'Bearer '+f.tokenA}});assert.equal(response.status,200);const wb=new ExcelJS.Workbook();await wb.xlsx.load(Buffer.from(await response.arrayBuffer()));assert(wb.worksheets[0].getRow(3).values.includes('Sucursal'));}
 });
 const cashier=randomUUID(),role=(await f.query("select id from roles where nombre='Cajero / Vendedor'")).rows[0].id,hash=(await f.query('select password_hash from usuarios where id=$1',[ids.usuarioA])).rows[0].password_hash;
 await f.query("insert into usuarios(id,empresa_id,nombre,usuario,password_hash) values($1,$2,'Cajero ficticio','cashier-consolidation',$3)",[cashier,ids.empresaA,hash]);
 await f.query('insert into usuario_sucursal(usuario_id,sucursal_id,rol_id) values($1,$2,$3)',[cashier,branches[0],role]);
 const login=await f.request('/api/auth/login',{method:'POST',body:{empresa_codigo:'EMPRESA-A',usuario:'cashier-consolidation',password:PASSWORD}});assert.equal(login.status,200);const token=login.data.token;
 await t.test('cashier cannot remove the branch, forge a subset or use another company',async()=>{
  const b=await request('/api/bootstrap',token);assert.equal(b.data.report_global,false);
  assert.equal((await request('/api/reports/center/sales?'+period,token)).status,403);
  assert.equal((await request('/api/reports/center/sales?'+period+'&sucursales='+branches[0],token)).status,403);
  assert.equal((await request('/api/reports/center/sales?'+period+'&sucursal_id='+branches[1],token)).status,403);
  const allowed=await request('/api/reports/center/sales?'+period+'&sucursal_id='+branches[0],token);assert.equal(allowed.status,200);assert.equal(Number(allowed.data.summary.ventas),10);assert(!Object.hasOwn(allowed.data.summary,'utilidad'));
  for(const scope of ['sucursales='+ids.sucursalB,'sucursales='+branches[0]+','+ids.sucursalB])assert.equal((await request('/api/reports/center/sales?'+period+'&'+scope)).status,403);
  const denied=await request('/api/export/xlsx',token,{method:'POST',body:{report_scope:true,sucursales:branches.join(','),sheets:[{name:'Report',blocks:[]}]}});assert.equal(denied.status,403);
 });
 await t.test('malformed and contradictory selections fail, and changing an admin role revokes consolidation',async()=>{
  for(const scope of ['sucursales=','sucursales=bad','sucursales='+branches[0]+'&sucursal_id='+branches[1]])assert.equal((await request('/api/reports/center/sales?'+period+'&'+scope)).status,400,scope);
  await f.query('update usuario_sucursal set rol_id=$3 where usuario_id=$1 and sucursal_id=$2',[ids.usuarioA,branches[3],role]);
  assert.equal((await request('/api/bootstrap')).data.report_global,false);
  assert.equal((await request('/api/reports/center/management?'+period)).status,403);
 });
});
