import test from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';
import {createFixture,ids} from './helpers/initial-inventory-template-fixture.js';

test('una cuenta configurable registra compras en cuatro sucursales y conserva límites y contraseña',async t=>{
 const f=await createFixture();t.after(()=>f.close());
 const companyBefore=await f.snapshotB();
 const role=(await f.query("select id from roles where nombre='Cajero / Vendedor'")).rows[0].id;
 const adminRole=(await f.query("select id from roles where nombre='Administrador'")).rows[0].id;
 const branches=[ids.sucursalA,ids.sucursalA2,randomUUID(),randomUUID()],deniedBranch=randomUUID();
 for(const [index,id] of [...branches.slice(2),deniedBranch].entries()){
  await f.query('insert into sucursales(id,empresa_id,codigo,nombre) values($1,$2,$3,$4)',[id,ids.empresaA,'EXTRA-'+index,'Sucursal sintética '+index]);
  await f.query('insert into usuario_sucursal(usuario_id,sucursal_id,rol_id) values($1,$2,$3)',[ids.usuarioA,id,adminRole]);
 }
 const assignments=branches.map(sucursal_id=>({sucursal_id,rol_id:role}));
 const data={nombre:'Comprador multisucursal ficticio',usuario:'compras_multi',password:'FAKE_MULTIBRANCH_PASSWORD_123',asignaciones:assignments};
 const created=await f.request('/api/admin/users',{method:'POST',token:f.tokenA,body:data});assert.equal(created.status,201,JSON.stringify(created.data));const userId=created.data.id;
 const userBefore=(await f.query('select password_hash from usuarios where id=$1',[userId])).rows[0];
 const permissions={purchases:{ver:true,crear:true,editar:false,eliminar:false},suppliers:{ver:true},inventory:{ver:true},productsAdmin:{ver:true}};
 assert.equal((await f.request('/api/admin/users/'+userId+'/permissions',{method:'PUT',token:f.tokenA,body:{permissions}})).status,200);
 const login=await f.request('/api/auth/login',{method:'POST',body:{empresa_codigo:'EMPRESA-A',usuario:data.usuario,password:data.password}});assert.equal(login.status,200);const token=login.data.token;
 const bootstrap=await f.request('/api/bootstrap',{token});assert.equal(bootstrap.status,200,JSON.stringify(bootstrap.data));
 assert.deepEqual(bootstrap.data.branches.map(x=>x.id).sort(),[...branches].sort());assert.equal(bootstrap.data.permissions.purchases.crear,true);assert.equal(bootstrap.data.permissions.usersAdmin.ver,false);assert.equal(bootstrap.data.permissions.sales.crear,false);
 const products=await f.request('/api/purchases/products?sucursal_id='+branches[0]+'&q=P-A',{token});assert.equal(products.status,200,JSON.stringify(products.data));assert(products.data.some(p=>p.id===ids.productoA));
 assert.equal((await f.request('/api/products?sucursal_id='+branches[0],{token})).status,403);
 for(const branch of [deniedBranch,ids.sucursalB])assert.equal((await f.request('/api/purchases/products?sucursal_id='+branch,{token})).status,403);
 const supplier=(await f.query("insert into proveedores(empresa_id,razon_social) values($1,'PROVEEDOR FICTICIO MULTI') returning id",[ids.empresaA])).rows[0].id;
 function purchase(branch,number,product=ids.productoA){return {sucursal_id:branch,proveedor_id:supplier,tipo_documento:'FACTURA',serie:'TEST',numero:number,fecha:'2026-12-07',tipo_compra:'Mercadería',moneda:'PEN',items:[{producto_id:product,cantidad:2,costo_unitario:3,numero_lote:'MULTI-'+number,fecha_vencimiento:'2028-12-31'}]};}
 for(const [index,branch] of branches.entries()){
  const result=await f.request('/api/purchases',{token,method:'POST',body:purchase(branch,'MULTI-'+index)});assert.equal(result.status,201,JSON.stringify(result.data));
  assert.equal((await f.query('select cantidad_disponible from lotes where producto_id=$1 and sucursal_id=$2 and numero_lote=$3',[ids.productoA,branch,'MULTI-MULTI-'+index])).rows[0].cantidad_disponible,'2.000');
 }
 for(const [branch,product] of [[deniedBranch,ids.productoA],[ids.sucursalB,ids.productoB]])assert.notEqual((await f.request('/api/purchases',{token,method:'POST',body:purchase(branch,'DENIED',product)})).status,201);
 assert.equal((await f.request('/api/admin/users',{token})).status,403);
 assert.equal((await f.request('/api/admin/suppliers',{token,method:'POST',body:{razon_social:'NO AUTORIZADO'}})).status,403);
 const modified=await f.request('/api/admin/users/'+userId,{token:f.tokenA,method:'PUT',body:{...data,password:null,asignaciones:[...assignments].reverse()}});assert.equal(modified.status,200,JSON.stringify(modified.data));
 assert.equal((await f.query('select password_hash from usuarios where id=$1',[userId])).rows[0].password_hash,userBefore.password_hash);
 assert.deepEqual((await f.query('select sucursal_id from usuario_sucursal where usuario_id=$1 order by sucursal_id',[userId])).rows.map(x=>x.sucursal_id),[...branches].sort());
 assert.deepEqual((await f.request('/api/admin/users/'+userId+'/permissions',{token:f.tokenA})).data.permissions.purchases,permissions.purchases);
 const before=(await f.query('select count(*)::int n from compras where usuario_id=$1',[userId])).rows[0].n;assert.equal(before,4);
 const invalid=await f.request('/api/admin/users/'+userId,{token:f.tokenA,method:'PUT',body:{...data,password:null,asignaciones:[...assignments,{sucursal_id:ids.sucursalB,rol_id:role}]}});assert.equal(invalid.status,400);
 assert.equal((await f.query('select count(*)::int n from usuario_sucursal where usuario_id=$1',[userId])).rows[0].n,4);
 assert.equal((await f.request('/api/admin/users/'+userId+'/permissions',{token:f.tokenA,method:'PUT',body:{permissions:{...permissions,purchases:{ver:true,crear:false}}}})).status,200);
 assert.equal((await f.request('/api/purchases',{token,method:'POST',body:purchase(branches[0],'REVOKED')})).status,403);
 assert.equal((await f.query('select count(*)::int n from compras where usuario_id=$1',[userId])).rows[0].n,4);
 assert.deepEqual(await f.snapshotB(),companyBefore);
});
