import {requireLotCorrection} from './lot-correction-access.js';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail = (message, status=400) => Object.assign(new Error(message), {status});
export function validExpiry(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value < '0001-01-01') return false;
  const date = new Date(value+'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === value;
}

export function registerLotExpiry(app, {auth, tx, branchAccess, audit}) {
  app.get('/api/inventory/expiry-history',auth,async(req,res)=>{
    try {
      const rows=await tx(async db=>{
        const branch=req.query.sucursal_id;
        if (!uuid.test(branch||'')) throw fail('Sucursal inválida.');
        await branchAccess(db,req.user,branch);
        return (await db.query(`select a.id::text id,a.created_at,
          p.nombre producto,p.codigo_interno codigo,u.nombre usuario,
          a.detalle->>'numero_lote' lote,a.detalle->>'fecha_anterior' fecha_anterior,
          a.detalle->>'fecha_nueva' fecha_nueva,a.detalle->>'motivo' motivo
          from auditoria a
          left join productos p on p.id::text=a.detalle->>'producto_id' and p.empresa_id=a.empresa_id
          left join usuarios u on u.id=a.usuario_id and u.empresa_id=a.empresa_id
          where a.empresa_id=$1 and a.accion='CORREGIR_VENCIMIENTO_LOTE'
            and a.entidad='lotes' and a.detalle->>'sucursal_id'=$2
          order by a.created_at desc,a.id desc`,[req.user.empresa_id,branch])).rows;
      });
      res.json(rows);
    } catch(error) {res.status(error.status||400).json({error:error.message});}
  });
  async function authorizeCorrection(db,user,branch) {
    if (!uuid.test(branch || '')) throw fail('Sucursal inválida.');
    await branchAccess(db,user,branch);
    await requireLotCorrection(db,user,branch,'lotExpiryEdit');
  }
  app.get('/api/inventory/products/:id/lots',auth,async(req,res)=>{
    try {
      const result = await tx(async db=>{
        await authorizeCorrection(db,req.user,req.query.sucursal_id);
        if (!uuid.test(req.params.id)) throw fail('Producto inválido.');
        return (await db.query(`select l.id,l.numero_lote,l.fecha_vencimiento::text fecha_vencimiento,l.cantidad_disponible
          from lotes l join productos p on p.id=l.producto_id
          where l.producto_id=$1 and l.sucursal_id=$2 and p.empresa_id=$3
          order by l.fecha_vencimiento nulls last,l.numero_lote,l.id`,[req.params.id,req.query.sucursal_id,req.user.empresa_id])).rows;
      });
      res.json(result);
    } catch(error) {res.status(error.status||400).json({error:error.message});}
  });
  app.patch('/api/inventory/lots/:id/expiry',auth,async(req,res)=>{
    try {
      const b=req.body||{};
      const result=await tx(async db=>{
        await authorizeCorrection(db,req.user,b.sucursal_id);
        if (!uuid.test(req.params.id)) throw fail('Lote inválido.');
        if (!validExpiry(b.fecha_vencimiento)) throw fail('Ingresa una fecha de vencimiento válida.');
        if (!Object.hasOwn(b,'fecha_anterior') || (b.fecha_anterior!==null && !validExpiry(b.fecha_anterior))) throw fail('Debes enviar la fecha anterior del lote.');
        const reason=typeof b.motivo==='string'?b.motivo.trim():'';
        if (!reason || reason.length>500) throw fail('Indica el motivo de la corrección (máximo 500 caracteres).');
        const lot=(await db.query(`select l.id,l.producto_id,l.numero_lote,l.fecha_vencimiento::text fecha_vencimiento
          from lotes l join productos p on p.id=l.producto_id
          where l.id=$1 and l.sucursal_id=$2 and p.empresa_id=$3 for update of l`,[req.params.id,b.sucursal_id,req.user.empresa_id])).rows[0];
        if (!lot) throw fail('Lote no encontrado en esta sucursal.',404);
        if (lot.fecha_vencimiento!==b.fecha_anterior) throw fail('La fecha del lote cambió. Cierra y vuelve a abrir la corrección para revisar la fecha actual.',409);
        if (lot.fecha_vencimiento===b.fecha_vencimiento) throw fail('La nueva fecha es igual a la fecha actual.');
        await db.query('update lotes set fecha_vencimiento=$2 where id=$1',[lot.id,b.fecha_vencimiento]);
        await audit(db,req.user,'CORREGIR_VENCIMIENTO_LOTE','lotes',lot.id,{
          sucursal_id:b.sucursal_id,producto_id:lot.producto_id,numero_lote:lot.numero_lote,
          fecha_anterior:lot.fecha_vencimiento,fecha_nueva:b.fecha_vencimiento,motivo:reason
        });
        return {id:lot.id,fecha_vencimiento:b.fecha_vencimiento};
      });
      res.json(result);
    } catch(error) {res.status(error.status||400).json({error:error.message});}
  });
}
