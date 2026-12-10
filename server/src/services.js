import {randomUUID} from 'node:crypto';
import {productAffectation} from './product-affectation.js';
import {UUID_PATTERN} from './company-access.js';

const error=(message,status=400)=>Object.assign(Error(message),{status});
function values(body,access){
 const nombre=typeof body.nombre==='string'?body.nombre.trim().replace(/\s+/g,' '):'';
 if(!nombre||nombre.length>180)throw error('Ingresa un nombre de servicio de hasta 180 caracteres.');
 const precio=Number(body.precio);
 if(body.precio===null||body.precio===''||!Number.isFinite(precio)||precio<=0||precio>99999999.99||precio!==Number(precio.toFixed(2)))throw error('El precio debe ser mayor que cero y tener hasta dos decimales.');
 const affectation=productAffectation(body.tipo_afectacion_igv);
 if(!affectation)throw error('Selecciona la afectación IGV del servicio.');
 let costo=null;
 if(Object.hasOwn(body,'costo_servicio')){
  if(!access?.cost)throw error('No tienes permiso para modificar costos.',403);
  costo=Number(body.costo_servicio);
  if(body.costo_servicio===null||body.costo_servicio===''||!Number.isFinite(costo)||costo<0||costo>99999999.99||costo!==Number(costo.toFixed(8)))throw error('El costo debe ser cero o mayor y tener hasta ocho decimales.');
 }
 return {nombre,precio,costo,affectation};
}
const listSQL=`select p.id,p.codigo_interno,p.nombre,p.tipo_item,p.unidad_medida,p.tipo_afectacion_igv,p.costo_servicio,
 ps.activo,coalesce(pr.precio_venta,0) precio from productos p
 join producto_sucursal ps on ps.producto_id=p.id and ps.sucursal_id=$2
 left join lateral(select precio_venta from precios_producto where producto_id=p.id and sucursal_id=$2 and vigente_hasta is null order by vigente_desde desc,id desc limit 1) pr on true
 where p.empresa_id=$1 and p.catalogo_sucursal_id=$2 and p.tipo_item='SERVICIO'
 and ($3::boolean or (p.activo and ps.activo)) and ($4='' or p.nombre ilike '%'||$4||'%' or p.codigo_interno ilike '%'||$4||'%')
 order by p.nombre,p.id limit 500`;

export function registerServices(app,{auth,pool,tx,branchAccess,audit}){
 const manageAccess=async(db,req,branch)=>{
  const assigned=await branchAccess(db,req.user,branch);if(assigned.rol==='Administrador')return;
  const action=req.method==='GET'?'puede_ver':req.method==='POST'?'puede_crear':'puede_editar';
  const allowed=await db.query('select 1 from usuario_permisos where usuario_id=$1 and modulo=\'services\' and puede_ver and '+action,[req.user.sub]);
  if(!allowed.rowCount)throw error('No tienes permiso para administrar servicios en esta sucursal.',403);
 };
 for(const [route,manage] of [['/api/services',false],['/api/admin/services',true]])app.get(route,auth,async(req,res)=>{
  try{const branch=req.query.sucursal_id;if(manage)await manageAccess(pool,req,branch);else await branchAccess(pool,req.user,branch);
   res.json((await pool.query(listSQL,[req.user.empresa_id,branch,manage,String(req.query.q||'').trim().slice(0,180)])).rows);
  }catch(e){res.status(e.status||400).json({error:e.message});}
 });
 const write=async(req,res)=>{
  try{
   const branch=req.body?.sucursal_id,data=values(req.body||{},req.financialAccess),updating=!!req.params.id;
   if(updating&&!UUID_PATTERN.test(req.params.id))throw error('Servicio inválido.');
   const saved=await tx(async db=>{
    await manageAccess(db,req,branch);
    let id=req.params.id;
    if(updating){
     const current=(await db.query("select id from productos where id=$1 and empresa_id=$2 and catalogo_sucursal_id=$3 and tipo_item='SERVICIO' for update",[id,req.user.empresa_id,branch])).rows[0];
     if(!current)throw error('Servicio no encontrado en esta sucursal.',404);
     await db.query('update productos set nombre=$2,tipo_afectacion_igv=$3,costo_servicio=coalesce($4,costo_servicio) where id=$1',[id,data.nombre,data.affectation,data.costo]);
     await db.query('update precios_producto set vigente_hasta=now() where producto_id=$1 and sucursal_id=$2 and vigente_hasta is null',[id,branch]);
    }else{
     id=randomUUID();
     await db.query("select pg_advisory_xact_lock(hashtextextended($1,0))",[req.user.empresa_id+':services:'+branch]);
     const next=(await db.query("select coalesce(max(substring(codigo_interno from '^SERV-([0-9]+)$')::bigint),0)+1 next from productos where empresa_id=$1 and catalogo_sucursal_id=$2",[req.user.empresa_id,branch])).rows[0].next;
     await db.query("insert into productos(id,empresa_id,catalogo_sucursal_id,codigo_interno,nombre,tipo_item,unidad_medida,requiere_lote,costo_servicio,tipo_afectacion_igv) values($1,$2,$3,$4,$5,'SERVICIO','SERVICIO',false,$6,$7)",[id,req.user.empresa_id,branch,'SERV-'+String(next).padStart(4,'0'),data.nombre,data.costo??0,data.affectation]);
     await db.query("insert into producto_sucursal(producto_id,sucursal_id,origen) values($1,$2,'servicio')",[id,branch]);
    }
    await db.query("insert into precios_producto(producto_id,sucursal_id,tipo,factor_unidades,precio_venta) values($1,$2,'SERVICIO',1,$3)",[id,branch,data.precio]);
    await audit(db,req.user,updating?'EDITAR_SERVICIO':'CREAR_SERVICIO','productos',id,{sucursal_id:branch,nombre:data.nombre,precio:data.precio});
    return (await db.query(listSQL,[req.user.empresa_id,branch,true,''])).rows.find(p=>p.id===id)||{id};
   });res.status(updating?200:201).json(saved);
  }catch(e){res.status(e.code==='23505'?409:e.status||400).json({error:e.code==='23505'?'Ya existe un producto o servicio con ese nombre en la sucursal.':e.message});}
 };
 app.post('/api/admin/services',auth,write);app.put('/api/admin/services/:id',auth,write);
 app.put('/api/admin/services/:id/status',auth,async(req,res)=>{
  try{
   if(!UUID_PATTERN.test(req.params.id)||typeof req.body?.activo!=='boolean')throw error('Servicio o estado inválido.');
   const result=await tx(async db=>{
    const branch=req.body.sucursal_id;await manageAccess(db,req,branch);
    const row=(await db.query("update productos set activo=$4 where id=$1 and empresa_id=$2 and catalogo_sucursal_id=$3 and tipo_item='SERVICIO' returning id,activo",[req.params.id,req.user.empresa_id,branch,req.body.activo])).rows[0];
    if(!row)throw error('Servicio no encontrado en esta sucursal.',404);
    await db.query('update producto_sucursal set activo=$3 where producto_id=$1 and sucursal_id=$2',[row.id,branch,row.activo]);
    await audit(db,req.user,row.activo?'ACTIVAR_SERVICIO':'DESACTIVAR_SERVICIO','productos',row.id,{sucursal_id:branch});return row;
   });res.json(result);
  }catch(e){res.status(e.status||400).json({error:e.message});}
 });
}

// Classify on the server; a client cannot bypass inventory by claiming an item is a service.
export async function saleServices(db,user,branch,items){
 const ids=[...new Set(items.map(i=>i.producto_id))];
 const {rows}=await db.query(`select p.id,p.tipo_item,p.costo_servicio from productos p join producto_sucursal ps on ps.producto_id=p.id
 where p.id=any($1::uuid[]) and p.empresa_id=$2 and ps.sucursal_id=$3 and (p.tipo_item='PRODUCTO' or p.activo) and ps.activo
 and (p.catalogo_sucursal_id is null or p.catalogo_sucursal_id=$3) order by p.id for share of p for update of ps`,[ids,user.empresa_id,branch]);
 if(rows.length!==ids.length)throw error('Uno de los productos o servicios no está activo en esta sucursal.');
 const services=new Map(rows.filter(p=>p.tipo_item==='SERVICIO').map(p=>[p.id,p]));
 for(const item of items)if(services.has(item.producto_id)&&(item.factor!==1||item.tipo_venta!=='SERVICIO'||!Number.isSafeInteger(item.cantidad)))throw error('La cantidad de un servicio debe ser entera y su presentación SERVICIO.');
 return services;
}
export async function insertServiceDetail(db,saleId,item,service){
 await db.query(`insert into venta_detalles(venta_id,producto_id,cantidad,precio_unitario,costo_snapshot,total,factor_unidades,presentacion_venta,cantidad_base)
 values($1,$2,$3,$4,$5,$6,1,'SERVICIO',$3)`,[saleId,item.producto_id,item.cantidad,item.precio,service.costo_servicio,item.line]);
}
