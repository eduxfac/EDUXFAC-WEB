import {prepareStockCosts,reconcileStockCosts} from './stock-cost.js';
import {UUID_PATTERN} from './company-access.js';
const fail=(message,status=409,code='PURCHASE_CANCEL_BLOCKED')=>Object.assign(Error(message),{status,code});

// Caller supplies one transaction. Product/branch locks serialize this with
// sales, transfers, inventory corrections and purchases. Never delete history.
export async function cancelPurchase(db,user,id,motivo,{branchAccess,audit}){
 if(!UUID_PATTERN.test(id||''))throw fail('Compra inválida.',400);
 if(typeof motivo!=='string'||motivo.trim().length<5||motivo.trim().length>1000)throw fail('Escribe un motivo de entre 5 y 1000 caracteres.',400);
 const purchase=(await db.query('select * from compras where id=$1 and empresa_id=$2 for update',[id,user.empresa_id])).rows[0];
 if(!purchase)throw fail('Compra no encontrada.',404);
 const access=await branchAccess(db,user,purchase.sucursal_id);
 if(access.rol!=='Administrador')throw fail('Solo un administrador de esta sucursal puede anular compras.',403,'PURCHASE_CANCEL_ADMIN_ONLY');
 if(purchase.anulada_at)throw fail('Esta compra ya fue anulada.',409,'PURCHASE_ALREADY_CANCELLED');
 const details=(await db.query('select * from compra_detalles where compra_id=$1 order by producto_id,id',[id])).rows;
 if(!details.length)throw fail('La compra no tiene detalles verificables.');
 const products=[...new Set(details.map(d=>d.producto_id))].sort();
 for(const productoId of products)await prepareStockCosts(db,{empresaId:user.empresa_id,sucursalId:purchase.sucursal_id,productoId});
 const movements=(await db.query(`select * from movimientos_inventario where empresa_id=$1 and sucursal_id=$2
  and referencia_tipo='COMPRA' and referencia_id=$3 order by lote_id,id`,[user.empresa_id,purchase.sucursal_id,id])).rows;
 if(movements.length!==details.length||movements.some(m=>m.tipo!=='COMPRA'||!m.lote_id))throw fail('La compra tiene compensaciones u otros movimientos. Revisa el inventario antes de anularla.');
 // Compare grouped quantities and values in PostgreSQL to retain decimal precision.
 const consistent=(await db.query(`with d as(select producto_id,numero_lote,sum(cantidad) qty,sum(cantidad*costo_unitario) value
   from compra_detalles where compra_id=$3 group by producto_id,numero_lote),m as(
   select mi.producto_id,l.numero_lote,sum(mi.cantidad) qty,sum(mi.cantidad*mi.costo_unitario) value
   from movimientos_inventario mi join lotes l on l.id=mi.lote_id where mi.empresa_id=$1 and mi.sucursal_id=$2
   and mi.referencia_tipo='COMPRA' and mi.referencia_id=$3 group by mi.producto_id,l.numero_lote)
   select not exists(select 1 from d full join m using(producto_id,numero_lote) where d.qty is distinct from m.qty or d.value is distinct from m.value) ok`,[user.empresa_id,purchase.sucursal_id,id])).rows[0].ok;
 if(!consistent)throw fail('Los movimientos de esta compra no coinciden con su detalle.');
 const groups=(await db.query(`select lote_id,producto_id,sum(cantidad) qty,min(created_at) first_at from movimientos_inventario
  where empresa_id=$1 and sucursal_id=$2 and referencia_tipo='COMPRA' and referencia_id=$3 group by lote_id,producto_id order by producto_id,lote_id`,[user.empresa_id,purchase.sucursal_id,id])).rows;
 for(const g of groups){
  const lot=(await db.query('select * from lotes where id=$1 and producto_id=$2 and sucursal_id=$3 for update',[g.lote_id,g.producto_id,purchase.sucursal_id])).rows[0];
  const name=(await db.query('select nombre from productos where id=$1',[g.producto_id])).rows[0]?.nombre||'Producto';
  if(!lot||Number(lot.cantidad_disponible)<Number(g.qty)||Number(lot.cantidad_inicial)<Number(g.qty))throw fail(name+': el lote no tiene todas las unidades de la compra disponibles.');
  const used=await db.query(`select tipo from movimientos_inventario where empresa_id=$1 and sucursal_id=$2 and lote_id=$3
   and created_at >= $4 and (referencia_tipo is distinct from 'COMPRA' or referencia_id is distinct from $5::uuid)
   and tipo not in ('COMPRA','ANULACION_COMPRA') limit 1`,[user.empresa_id,purchase.sucursal_id,g.lote_id,g.first_at,id]);
  if(used.rowCount)throw fail(name+': el lote tiene ventas, transferencias o ajustes posteriores ('+used.rows[0].tipo+'). Revisa esas operaciones primero.');
 }
 for(const m of movements){
  await db.query(`insert into movimientos_inventario(empresa_id,sucursal_id,producto_id,lote_id,tipo,cantidad,costo_unitario,referencia_tipo,referencia_id,usuario_id)
   values($1,$2,$3,$4,'ANULACION_COMPRA',-$5::numeric,$6,'ANULACION_COMPRA',$7,$8)`,[user.empresa_id,purchase.sucursal_id,m.producto_id,m.lote_id,m.cantidad,m.costo_unitario,id,user.sub]);
  await db.query('update lotes set cantidad_disponible=cantidad_disponible-$2::numeric,cantidad_inicial=cantidad_inicial-$2::numeric where id=$1',[m.lote_id,m.cantidad]);
 }
 for(const productoId of products)await reconcileStockCosts(db,{empresaId:user.empresa_id,sucursalId:purchase.sucursal_id,productoId,usuarioId:user.sub,referenciaTipo:'ANULACION_COMPRA',referenciaId:id});
 const result=(await db.query(`update compras set anulada_at=clock_timestamp(),anulada_por=$3,motivo_anulacion=$4 where id=$1 and empresa_id=$2 returning *`,[id,user.empresa_id,user.sub,motivo.trim()])).rows[0];
 await audit(db,user,'ANULAR_COMPRA','compras',id,{sucursal_id:purchase.sucursal_id,motivo:motivo.trim(),documento:[purchase.tipo_documento,purchase.serie,purchase.numero].filter(Boolean).join(' '),total:purchase.total,detalles:details,movimientos_originales:movements.map(m=>m.id),precio_venta_conservado:true});
 return result;
}

export function registerPurchaseCancellation(app,{auth,tx,branchAccess,audit}){
 app.post('/api/purchases/:id/cancel',auth,async(req,res)=>{
  try{res.json(await tx(db=>cancelPurchase(db,req.user,req.params.id,req.body?.motivo,{branchAccess,audit})));}
  catch(e){res.status(e.status||400).json({error:e.message,code:e.code||'PURCHASE_CANCEL_FAILED'});}
 });
}
