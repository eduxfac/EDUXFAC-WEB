import {countPlan} from './inventory-count.js';

// Preview only: fetch branch products/balances together, never one DB round trip per Excel row.
export async function previewStockCount(db,companyId,branchId,parsed){
 const codes=[...new Set(parsed.rows.filter(r=>!r.errors.length).map(r=>r.codigo_interno))];
 const products=new Map();
 if(codes.length){
  const {rows}=await db.query(`select p.id producto_id,p.codigo_interno,p.nombre,
   l.id lote_id,l.numero_lote,l.fecha_vencimiento::text fecha_vencimiento,
   l.costo_unitario,l.cantidad_inicial,l.cantidad_disponible
   from productos p join producto_sucursal ps on ps.producto_id=p.id
   left join lotes l on l.producto_id=p.id and l.sucursal_id=ps.sucursal_id
   where p.tipo_item='PRODUCTO' and p.empresa_id=$1 and p.codigo_interno=any($2::text[]) and ps.sucursal_id=$3 and ps.activo
   order by p.id,l.id`,[companyId,codes,branchId]);
  for(const row of rows){
   if(!products.has(row.codigo_interno))products.set(row.codigo_interno,new Map());
   const group=products.get(row.codigo_interno);
   if(!group.has(row.producto_id))group.set(row.producto_id,{id:row.producto_id,codigo_interno:row.codigo_interno,nombre:row.nombre,lots:[],total:0});
   const p=group.get(row.producto_id);
   if(row.lote_id){p.lots.push({id:row.lote_id,numero_lote:row.numero_lote,fecha_vencimiento:row.fecha_vencimiento,costo_unitario:row.costo_unitario,cantidad_inicial:row.cantidad_inicial,cantidad_disponible:row.cantidad_disponible});p.total+=Number(row.cantidad_disponible||0);}
  }
 }
 const chronologyProducts=new Map();
 for(const item of parsed.rows){
  const group=products.get(item.codigo_interno),p=group?.size===1?[...group.values()][0]:null;
  if(!item.errors.length&&p?.lots.length>1&&Math.abs(Number(item.stock)-p.total)>=0.0001)chronologyProducts.set(p.id,p);
 }
 const history=new Map();
 if(chronologyProducts.size){
  const lotIds=[...chronologyProducts.values()].flatMap(p=>p.lots.map(l=>l.id));
  // Same chronology as countPlan: real registration events, never expiry as a substitute.
  const {rows}=await db.query(`select l.id,
   (extract(epoch from min(events.entered_at))*1000000)::bigint::text first_at,
   (extract(epoch from max(events.entered_at))*1000000)::bigint::text last_at,
   (select (extract(epoch from min(mi.created_at))*1000000)::bigint::text from movimientos_inventario mi
    where mi.lote_id=l.id and mi.producto_id=l.producto_id and mi.sucursal_id=l.sucursal_id) observed_at
   from lotes l left join lateral (
    select mi.created_at entered_at from movimientos_inventario mi
    where mi.lote_id=l.id and mi.producto_id=l.producto_id and mi.sucursal_id=l.sucursal_id
     and mi.cantidad>0 and mi.tipo in ('COMPRA','TRANSFERENCIA_ENTRADA','IMPORTACION_EXCEL')
    union all
    select c.created_at from compra_detalles cd join compras c on c.anulada_at is null and c.id=cd.compra_id
    where cd.producto_id=l.producto_id and c.sucursal_id=l.sucursal_id and cd.cantidad>0
     and (cd.id=l.compra_detalle_id or cd.numero_lote=l.numero_lote)
   ) events on true
   where l.producto_id=any($1::uuid[]) and l.sucursal_id=$2 and l.id=any($3::uuid[]) group by l.id`,[[...chronologyProducts.keys()],branchId,lotIds]);
  for(const row of rows)history.set(row.id,row);
 }
 const seen=new Set();let changes=0,same=0,errors=0;
 for(const item of parsed.rows){
  if(item.errors.length){errors++;continue;}
  try{
   const group=products.get(item.codigo_interno);
   if(group?.size!==1)throw Error('Producto no encontrado de forma única en esta sucursal.');
   const p=[...group.values()][0];if(seen.has(p.id))throw Error('Producto repetido en el Excel');seen.add(p.id);
   item.producto_id=p.id;item.codigo_interno=p.codigo_interno;item.nombre_base=p.nombre;item.stock_sistema=Number(p.total.toFixed(3));item.diferencia=Number((Number(item.stock)-item.stock_sistema).toFixed(3));
   const lotIds=new Set(p.lots.map(l=>l.id));
   const planningDb={query:async(sql,args)=>{
    if(!sql.includes('first_at')||!sql.includes('last_at')||!sql.includes('observed_at')||args[0]!==p.id||args[1]!==branchId||!Array.isArray(args[2])||args[2].some(id=>!lotIds.has(id)))throw Error('Consulta de cronología fuera del producto y sucursal del conteo.');
    return {rows:args[2].map(id=>history.get(id)).filter(Boolean)};
   }};
   const plan=await countPlan(planningDb,p.id,branchId,{lots:p.lots,total:p.total},Number(item.stock),item.stock_exportado);
   item.observacion=plan.observation;item.lote_destino=plan.lot?.id||null;item.action=Math.abs(item.diferencia)<0.0001?'SIN CAMBIO':'AJUSTAR';
   Math.abs(item.diferencia)<0.0001?same++:changes++;
  }catch(e){item.errors.push(e.message);errors++;}
 }
 return {sheet:parsed.sheet,total:parsed.rows.length,procesadas:parsed.rows.length,filas_leidas:parsed.filas_leidas,omitidos:parsed.omitidos,cambios:changes,sin_cambio:same,errores:errors,rows:[...parsed.rows].sort((a,b)=>Number(!!b.errors.length)-Number(!!a.errors.length)).slice(0,500)};
}
