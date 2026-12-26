import {latestPurchaseCostCtes} from './latest-purchase-cost.js';

// Optional background enrichment. Reuse the same calculation for cost and gain,
// returning each field only when authorized for the selected branch.
export function registerProductSearchProfit(app,{auth,pool,branchAccess}){
 app.get('/api/products/search-profit',auth,async(req,res)=>{
  const canCost=req.financialAccess?.cost===true,canProfit=req.financialAccess?.profit===true;
  if(!canCost&&!canProfit)return res.status(403).json({error:'No tienes permiso para consultar costos o ganancias.'});
  const branch=req.query.sucursal_id,cursor=String(req.query.after||'');
  if(!branch)return res.status(400).json({error:'Sucursal obligatoria.'});
  if(cursor&&!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(cursor))return res.status(400).json({error:'Cursor inválido.'});
  try{await branchAccess(pool,req.user,branch);}catch(error){return res.status(error.status||403).json({error:error.message});}
  const size=Number.parseInt(req.query.limit||'200',10),limit=Math.max(1,Math.min(Number.isFinite(size)?size:200,500));
  const {rows}=await pool.query(`with page as materialized (
   select p.id from productos p join producto_sucursal ps on ps.producto_id=p.id and ps.sucursal_id=$2
   where p.empresa_id=$1 and p.tipo_item='PRODUCTO' and ps.activo=true
     and ($3::uuid is null or p.id>$3::uuid)
   order by p.id limit $4
  ), inventory as (select id from page), ${latestPurchaseCostCtes}, sale_prices as (
   select distinct on(pp.producto_id) pp.producto_id,pp.precio_venta
   from precios_producto pp join page p on p.id=pp.producto_id
   where $5::boolean and (pp.sucursal_id=$2 or pp.sucursal_id is null) and pp.vigente_hasta is null and pp.factor_unidades=1
   order by pp.producto_id,pp.sucursal_id nulls last,pp.vigente_desde desc,pp.id desc
  ) select p.id,coalesce(lc.costo_unitario,0) cost_basis,coalesce(pr.precio_venta,0)::numeric(14,2) sale_price
   from page p left join latest_cost lc on lc.producto_id=p.id
   left join sale_prices pr on pr.producto_id=p.id order by p.id`,[req.user.empresa_id,branch,cursor||null,limit+1,canProfit]);
  const page=rows.slice(0,limit).map(row=>({id:row.id,
   ...(canCost?{costo_compra:Number(row.cost_basis)}:{}),
   ...(canProfit?{ganancia_porcentaje:Number(row.cost_basis)>0?(Number(row.sale_price)-Number(row.cost_basis))/Number(row.cost_basis)*100:null}:{})
  }));
  res.setHeader('Cache-Control','no-store');
  res.json({rows:page,next_cursor:rows.length>limit?page.at(-1).id:null,financial_view:canCost?(canProfit?'both':'cost'):'profit'});
 });
}
