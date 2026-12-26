// Preload identity, stock, sale price and nearest in-stock expiry by branch.
// Costs stay on the existing endpoints; selection verifies current sale data.
export function registerProductSearchIndex(app,{auth,pool,branchAccess}) {
 app.get(['/api/products/search-index','/api/admin/products/search-index'],auth,async(req,res)=>{
  const branch=req.query.sucursal_id,cursor=String(req.query.after||'');
  if(!branch)return res.status(400).json({error:'Sucursal obligatoria.'});
  if(cursor&&!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(cursor))return res.status(400).json({error:'Cursor inválido.'});
  try{await branchAccess(pool,req.user,branch);}catch(error){return res.status(error.status||403).json({error:error.message});}
  const size=Number.parseInt(req.query.limit||'1000',10),limit=Math.max(1,Math.min(Number.isFinite(size)?size:1000,2000));
  const admin=req.path==='/api/admin/products/search-index';
  const {rows}=await pool.query(`
   with page as materialized (
    select p.id,p.nombre,p.codigo_interno,p.codigo_barras,p.codigo_anterior,p.principio_activo,ps.activo,lab.nombre laboratorio
    from productos p join producto_sucursal ps on ps.producto_id=p.id and ps.sucursal_id=$2
    left join laboratorios lab on lab.id=p.laboratorio_id and lab.empresa_id=p.empresa_id
    where p.empresa_id=$1 and p.tipo_item='PRODUCTO' and ($3::uuid is null or p.id>$3::uuid)
      and ($4::boolean or ps.activo=true)
    order by p.id limit $5
   ), sale_prices as (
    select distinct on (pp.producto_id) pp.producto_id,pp.precio_venta
    from precios_producto pp join page p on p.id=pp.producto_id
    where (pp.sucursal_id=$2 or pp.sucursal_id is null)
      and pp.vigente_hasta is null and pp.factor_unidades=1
    order by pp.producto_id,pp.sucursal_id nulls last,pp.vigente_desde desc,pp.id desc
   )
   select p.*,coalesce(l.stock,0)::numeric(14,3) stock,l.fecha_vencimiento,
    coalesce(pr.precio_venta,0)::numeric(14,2) precio
   from page p left join sale_prices pr on pr.producto_id=p.id
   left join lateral (
    select sum(lot.cantidad_disponible) stock,
      (min(lot.fecha_vencimiento) filter (where lot.cantidad_disponible>0))::text fecha_vencimiento
    from lotes lot where lot.producto_id=p.id and lot.sucursal_id=$2
   ) l on true
   order by p.id`,[req.user.empresa_id,branch,cursor||null,admin,limit+1]);
  const page=rows.slice(0,limit);
  res.setHeader('Cache-Control','no-store');
  res.json({rows:page,next_cursor:rows.length>limit?page.at(-1).id:null,can_preload_profit:!admin&&req.financialAccess?.profit===true,can_preload_cost:!admin&&req.financialAccess?.cost===true});
 });
}
