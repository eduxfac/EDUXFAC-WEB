// Shared latest recorded cost for inventory, physical count and product search.
// The inventory CTE contains only products in the authorized company and branch.
export const latestPurchaseCostCtes=`cost_events as (
   select cd.producto_id,cd.costo_unitario,c.created_at registered_at,cd.id,3 priority,'COMPRA' origen
   from compra_detalles cd join compras c on c.id=cd.compra_id and c.anulada_at is null
   join inventory i on i.id=cd.producto_id where c.empresa_id=$1 and c.sucursal_id=$2
   union all
   select mi.producto_id,mi.costo_unitario,mi.created_at,mi.id,2,mi.tipo
   from movimientos_inventario mi join inventory i on i.id=mi.producto_id
   where mi.empresa_id=$1 and mi.sucursal_id=$2 and mi.cantidad>0
    and mi.tipo in ('COMPRA','INVENTARIO_INICIAL','IMPORTACION_EXCEL','TRANSFERENCIA_ENTRADA','REVALORIZACION_COSTO')
    and (mi.costo_unitario>0 or mi.tipo='INVENTARIO_INICIAL')
    and (mi.tipo<>'COMPRA' or not exists(select 1 from compras c where c.id=mi.referencia_id and c.empresa_id=$1 and c.anulada_at is not null))
   union all
   select l.producto_id,l.costo_unitario,null::timestamptz,l.id,1,'LOTE_SIN_FECHA'
   from lotes l join inventory i on i.id=l.producto_id where l.sucursal_id=$2 and l.costo_unitario>0
    and not exists(select 1 from compra_detalles cd join compras c on c.id=cd.compra_id where cd.id=l.compra_detalle_id and c.anulada_at is not null)
  ), latest_cost as (
   select distinct on (producto_id) producto_id,costo_unitario,origen,registered_at
   from cost_events order by producto_id,registered_at desc nulls last,priority desc,id desc
  )`;
