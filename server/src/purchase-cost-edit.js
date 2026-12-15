import {randomUUID} from 'node:crypto';
import {prepareStockCosts,reconcileStockCosts} from './stock-cost.js';

const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
const decimal=(value,label)=>{
 if(!['string','number'].includes(typeof value)||!/^\d+(?:\.\d{1,8})?$/.test(String(value))||!Number.isFinite(Number(value))||Number(value)>999999999)fail(400,label+' inválido: usa hasta 8 decimales.');
 return String(value);
};
export async function requireCostAdministrator(db,user,branch){
 const role=(await db.query(`select r.nombre from usuario_sucursal us
 join usuarios u on u.id=us.usuario_id and u.activo=true
 join sucursales s on s.id=us.sucursal_id and s.activo=true and s.empresa_id=u.empresa_id
 join roles r on r.id=us.rol_id
 where us.usuario_id=$1 and s.id=$2 and s.empresa_id=$3`,[user.sub,branch,user.empresa_id])).rows;
 if(!role.some(r=>r.nombre==='Administrador'))fail(403,'Solo el Administrador de esta sucursal puede modificar el precio de compra.');
}
async function ownProduct(db,user,product,branch){
 const found=await db.query(`select p.id from productos p join producto_sucursal ps on ps.producto_id=p.id
 where p.id=$1 and p.empresa_id=$2 and ps.sucursal_id=$3 and p.tipo_item='PRODUCTO' for update of ps`,[product,user.empresa_id,branch]);
 if(!found.rows.length)fail(404,'Producto no encontrado en esta sucursal.');
}
export async function changePurchaseCost(db,user,product,b){
 const branch=b.sucursal_id;
 await requireCostAdministrator(db,user,branch);
 await ownProduct(db,user,product,branch);
 const cost=decimal(b.costo_unitario,'Precio de compra');
 if(Number(cost)<=0)fail(400,'El precio de compra debe ser mayor que cero.');
 const expected=decimal(b.costo_anterior,'Precio anterior');
 const quantity=decimal(b.stock_anterior,'Stock anterior');
 const reason=String(b.motivo??'').trim();
 if(reason.length<3||reason.length>500)fail(400,'Describe el motivo de la corrección (3 a 500 caracteres).');
 const scope={empresaId:user.empresa_id,sucursalId:branch,productoId:product};
 await prepareStockCosts(db,scope);
 const lot=(await db.query(`select l.*,l.costo_unitario=$4::numeric and l.cantidad_disponible=$5::numeric vigente,
 l.valor_base_costos+coalesce((select sum(m.cantidad*m.costo_unitario) from movimientos_inventario m
 where m.empresa_id=$6 and m.producto_id=$2 and m.sucursal_id=$3 and m.lote_id=l.id),0)=l.cantidad_disponible*l.costo_unitario conciliado
 from lotes l where l.id=$1 and l.producto_id=$2 and l.sucursal_id=$3 for update`,[b.lote_id,product,branch,expected,quantity,user.empresa_id])).rows[0];
 if(!lot)fail(404,'Lote no encontrado en esta sucursal.');
 if(!lot.vigente)fail(409,'El costo o stock cambió. Vuelve a cargar los lotes antes de guardar.');
 if(Number(lot.cantidad_disponible)<=0)fail(400,'Solo se puede corregir un lote con stock disponible.');
 if(!lot.conciliado)fail(409,'El lote requiere conciliación de inventario antes de corregir su costo.');
 if(Number(cost)===Number(lot.costo_unitario))return {changed:false,lote_id:lot.id,costo_unitario:lot.costo_unitario};
 const reference=randomUUID();
 for(const [qty,unitCost] of [['-'+lot.cantidad_disponible,lot.costo_unitario],[lot.cantidad_disponible,cost]]){
  await db.query(`insert into movimientos_inventario(empresa_id,sucursal_id,producto_id,lote_id,tipo,cantidad,costo_unitario,referencia_tipo,referencia_id,usuario_id,created_at)
  values($1,$2,$3,$4,'REVALORIZACION_COSTO',$5,$6,'CORRECCION_COSTO',$7,$8,clock_timestamp())`,[user.empresa_id,branch,product,lot.id,qty,unitCost,reference,user.sub]);
 }
 await reconcileStockCosts(db,{...scope,usuarioId:user.sub,referenciaTipo:'CORRECCION_COSTO',referenciaId:reference});
 const result=(await db.query(`select id,costo_unitario,cantidad_disponible,costo_unitario=$2::numeric correcto from lotes where id=$1`,[lot.id,cost])).rows[0];
 if(!result?.correcto)fail(409,'No se pudo conciliar el nuevo precio de compra.');
 await db.query(`insert into auditoria(empresa_id,usuario_id,accion,entidad,entidad_id,detalle)
 values($1,$2,'MODIFICAR_PRECIO_COMPRA','lotes',$3,$4::jsonb)`,[user.empresa_id,user.sub,lot.id,JSON.stringify({sucursal_id:branch,producto_id:product,reference,motivo:reason,costo_anterior:lot.costo_unitario,costo_nuevo:cost,stock:lot.cantidad_disponible})]);
 return {changed:true,lote_id:lot.id,costo_unitario:result.costo_unitario,stock:result.cantidad_disponible,reference};
}
export function registerPurchaseCostEdit(app,{requireAuth,tx}){
 app.get('/api/admin/products/:id/purchase-cost',requireAuth,async(req,res)=>{
  try{res.json(await tx(async db=>{
   await requireCostAdministrator(db,req.user,req.query.sucursal_id);
   await ownProduct(db,req.user,req.params.id,req.query.sucursal_id);
   return {lots:(await db.query(`select id,numero_lote,fecha_vencimiento,cantidad_disponible,costo_unitario from lotes
   where producto_id=$1 and sucursal_id=$2 and cantidad_disponible>0 order by fecha_vencimiento nulls last,id`,[req.params.id,req.query.sucursal_id])).rows};
  }));}catch(e){res.status(e.status||400).json({error:e.message});}
 });
 app.put('/api/admin/products/:id/purchase-cost',requireAuth,async(req,res)=>{
  try{res.json(await tx(db=>changePurchaseCost(db,req.user,req.params.id,req.body||{})));}
  catch(e){res.status(e.status||400).json({error:e.message});}
 });
}
