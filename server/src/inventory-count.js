import ExcelJS from 'exceljs';
import {addCountPrintSheet} from './inventory-count-print.js';

const stockQuery = `select p.id,p.codigo_interno,p.codigo_barras,p.nombre,ps.stock_minimo,
  coalesce(sum(l.cantidad_disponible),0) stock,
  coalesce(sum(l.cantidad_disponible*l.costo_unitario),0) valor
  from producto_sucursal ps join productos p on p.id=ps.producto_id
  left join lotes l on l.producto_id=p.id and l.sucursal_id=ps.sucursal_id
  where p.tipo_item='PRODUCTO' and p.empresa_id=$1 and ps.sucursal_id=$2 and ps.activo
  group by p.id,ps.stock_minimo`;

// One cost rule shared by the screen summary and the physical-count workbook.
const inventoryCostCtes=`with inventory as (${stockQuery}), cost_events as (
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

export async function inventorySummary(db, company, branch) {
  return (await db.query(`${inventoryCostCtes}, valued as (
    select inventory.*,round(inventory.stock*lc.costo_unitario,2) valor_actual,
      (lc.costo_unitario is null and inventory.stock<>0) sin_costo
    from inventory left join latest_cost lc on lc.producto_id=inventory.id
   ) select count(*)::int total,
    count(*) filter(where stock>0)::int con_stock,
    count(*) filter(where stock>0 and stock<=stock_minimo)::int stock_bajo,
    count(*) filter(where stock<=0)::int sin_stock,coalesce(sum(valor_actual),0)::numeric(18,2) valor,
    count(*) filter(where sin_costo)::int productos_sin_costo,
    coalesce(sum(greatest(stock,0)*coalesce((select pp.precio_venta from precios_producto pp
      where pp.producto_id=inventory.id and (pp.sucursal_id=$2 or pp.sucursal_id is null)
        and pp.vigente_hasta is null and pp.factor_unidades=1
      order by pp.sucursal_id nulls last,pp.vigente_desde desc,pp.id desc limit 1),0)),0) valor_venta_proyectado
    from valued inventory`,[company,branch])).rows[0];
}

// The export is informational: no cost reconciliation or product/price updates.
async function countExportRows(db,company,branch){
 const rows=(await db.query(`${inventoryCostCtes} select inventory.*,lc.costo_unitario ultimo_costo,lc.origen origen_costo,
   (select pp.precio_venta from precios_producto pp
     where pp.producto_id=inventory.id and (pp.sucursal_id=$2 or pp.sucursal_id is null)
       and pp.vigente_hasta is null and pp.factor_unidades=1
     order by pp.sucursal_id nulls last,pp.vigente_desde desc,pp.id desc limit 1) precio
   from inventory left join latest_cost lc on lc.producto_id=inventory.id
   order by inventory.nombre,inventory.id`,[company,branch])).rows;
 for(const row of rows){
  row.costo_referencia=row.ultimo_costo==null?null:Number(row.ultimo_costo);
  row.criterio_costo=row.costo_referencia===null?'Sin costo registrado en esta sucursal.'
   :row.origen_costo==='LOTE_SIN_FECHA'?'Costo disponible del lote; sin fecha de ingreso registrada. Se aplica a todo el stock físico.'
   :'Último costo registrado en esta sucursal. Se aplica el mismo costo a todo el stock físico, sin promediar lotes.';
 }
 return rows;
}
export async function countWorkbook(db, company, branch, {showFinancials=true,branding={}}={}) {
 const rows=await countExportRows(db,company,branch);
 const wb=new ExcelJS.Workbook(),ws=wb.addWorksheet('Conteo físico');
 const cellBorder=Object.fromEntries(['top','left','bottom','right'].map(edge=>[edge,{style:'thin',color:{argb:'FF808080'}}]));
 wb.creator='EDUXFAC';wb.calcProperties.fullCalcOnLoad=true;
 ws.columns=[['Código interno',22],['Código de barras',24],['Producto',48],['Stock del sistema',20],
  ['Stock físico',20],['Falta',14],['Sobra',14],['Precio falta',20],['Precio sobra',20],
  ['Costo',20],['Precio venta',20],['Valorizado',22],['Observaciones',48]].map(([header,width])=>({header,width}));
 ws.getRow(1).height=32;
 ws.getRow(1).eachCell((cell,column)=>{
  cell.font={bold:true,color:{argb:'FFFFFFFF'},size:11};
  cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:column===5?'FF926000':'FF0B376D'}};
  cell.alignment={vertical:'middle',wrapText:true};
  cell.border=cellBorder;
 });
 for(const p of rows){
  const r=ws.addRow([p.codigo_interno,p.codigo_barras,p.nombre,Number(p.stock),null,null,null,null,null,
   p.costo_referencia,p.precio==null?null:Number(p.precio),null]),i=r.number;
  for(let column=1;column<=13;column++){
   const cell=r.getCell(column);cell.border=cellBorder;
   cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:i%2===0?'FFFFFFFF':'FFD9D9D9'}};
  }
  const inputFill=i%2===0?'FFFFF2CC':'FFFFE3A1';
  const e=r.getCell(5);e.protection={locked:false};
  e.fill={type:'pattern',pattern:'solid',fgColor:{argb:inputFill}};
  e.dataValidation={type:'decimal',operator:'greaterThanOrEqual',formulae:[0],allowBlank:true,
   showErrorMessage:true,errorTitle:'Stock físico',error:'Ingrese una cantidad mayor o igual a cero (hasta 3 decimales).'};
  e.note='Cantidad editable. Vacío = omitir; 0 = sin existencias. Unidades base; hasta 3 decimales.';
  const observations=r.getCell(13);observations.protection={locked:false};
  observations.numFmt='@';observations.alignment={wrapText:true,vertical:'top'};
  observations.fill={type:'pattern',pattern:'solid',fgColor:{argb:inputFill}};
  const formulas={
   6:'IF(E'+i+'="","",ROUND(MAX(D'+i+'-E'+i+',0),3))',
   7:'IF(E'+i+'="","",ROUND(MAX(E'+i+'-D'+i+',0),3))',
   8:'IF(OR(E'+i+'="",NOT(ISNUMBER(K'+i+'))),"",ROUND(F'+i+'*K'+i+',2))',
   9:'IF(OR(E'+i+'="",NOT(ISNUMBER(K'+i+'))),"",ROUND(G'+i+'*K'+i+',2))',
   12:'IF(OR(E'+i+'="",NOT(ISNUMBER(J'+i+'))),"",ROUND(E'+i+'*J'+i+',2))'
  };
  for(const [column,formula]of Object.entries(formulas)){
   const c=r.getCell(Number(column));c.value={formula,result:''};c.protection={locked:true};
  }
  r.getCell(10).note=p.criterio_costo;
  if(p.costo_referencia===null)r.getCell(10).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFFFE4CC'}};
  if(p.precio==null)r.getCell(11).note='Sin precio de venta vigente para esta sucursal. No se importa ni modifica.';
 }
 ws.getColumn(1).numFmt='@';ws.getColumn(2).numFmt='@';
 for(const c of [4,5,6,7])ws.getColumn(c).numFmt='0.000';
 for(const c of [8,9,11,12])ws.getColumn(c).numFmt='"S/ " #,##0.00';
 ws.getColumn(10).numFmt='"S/ " #,##0.0000';
 const lastDataRow=ws.rowCount;
 ws.views=[{state:'frozen',xSplit:3,ySplit:1}];ws.autoFilter='A1:M'+lastDataRow;
 if(rows.length){
  ws.addConditionalFormatting({ref:'F2:F'+ws.rowCount,rules:[{type:'cellIs',operator:'greaterThan',formulae:[0],
   style:{fill:{type:'pattern',pattern:'solid',bgColor:{argb:'FFFFE4CC'}},font:{color:{argb:'FF9C5700'}}}}]});
  ws.addConditionalFormatting({ref:'G2:G'+ws.rowCount,rules:[{type:'cellIs',operator:'greaterThan',formulae:[0],
   style:{fill:{type:'pattern',pattern:'solid',bgColor:{argb:'FFDCFCE7'}},font:{color:{argb:'FF166534'}}}}]});
 }
 if(showFinancials){
  // Keep A-E empty: the importer reads only those columns and ignores this footer.
  const total=ws.addRow([]);total.getCell(7).value='TOTAL';total.height=26;
  for(let column=1;column<=13;column++){
   const cell=total.getCell(column);cell.protection={locked:true};
   cell.border=cellBorder;
   cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF0B376D'}};
   cell.font={bold:true,color:{argb:'FFFFFFFF'},size:11};
   cell.alignment={vertical:'middle'};
  }
  for(const column of ['H','I','L'])total.getCell(column).value=rows.length?{formula:'SUM('+column+'2:'+column+lastDataRow+')',result:0}:0;
 }
 await ws.protect('eduxfac-conteo',{selectLockedCells:true,selectUnlockedCells:true,autoFilter:true});
 const info=wb.addWorksheet('Información');
 const name=(await db.query('select nombre from sucursales where id=$1',[branch])).rows[0].nombre;
 info.addRows([['Formato','EDUXFAC_CONTEO_V1'],['Sucursal ID',branch],['Sucursal',name],['Generado',new Date()],
  ['Instrucciones','Edite E: Stock físico y la última columna: Observaciones. Solo Stock físico se importa. Vacío = omitir; cero = sin existencias. Cantidades en unidades base, hasta 3 decimales.'],
  ['Validación','Si el stock del sistema cambió, descargue un nuevo conteo. No mezcle sucursales.'],
  ['Faltantes','Se descuentan de los lotes reales más antiguos; después, del stock sin lote o automático heredado, sin saldos negativos.'],
  ['Sobrantes','Se agregan al último lote real de esta sucursal. Si no existe, se registran como stock sin lote, sin número ni vencimiento.'],
  ['Columnas informativas','A–D, J (Costo) y K (Precio venta): datos del sistema, no se importan como costos ni precios.'],
  ['Columnas automáticas','F: Falta; G: Sobra; H: Precio falta; I: Precio sobra; L: Valorizado. Excel recalcula; no digite estas columnas.'],
  ['Falta / Sobra','MAX(Stock sistema - Stock físico, 0) / MAX(Stock físico - Stock sistema, 0). Sin Stock físico, permanecen vacías.'],
  ['Importes','Precio falta = Falta × Precio venta (K); Precio sobra = Sobra × Precio venta (K); Valorizado = Stock físico × Costo (J). Redondeo monetario: 2 decimales.'],
  ['Último costo','J muestra el último costo registrado del producto en esta sucursal: compras vigentes, inventario inicial, entradas valorizadas y correcciones de costo. Se aplica el mismo costo a todas las unidades, sin promediar lotes.'],
  ['Sin stock positivo','Se mantiene el último costo registrado aunque el stock sea cero o negativo. Si solo hay un costo de lote sin fecha de ingreso, se usa como referencia y se indica en J.'],
  ['Costo no registrado','J vacío resaltado: no existe costo disponible en esta sucursal. Los ajustes sin costo, ventas y devoluciones no reemplazan el último costo registrado. Un costo cero explícito de compra o inventario inicial se conserva.'],
  ['Valorización','L = Stock físico × último costo de J. H e I mantienen las diferencias a precio de venta. El costo de referencia del Excel no modifica los costos ni la asignación de lotes de los ajustes.'],
  ['Precio venta','Precio vigente por unidad en la sucursal; en su defecto, precio general vigente del producto. Si K está vacío, H e I quedan vacíos. No se importan precios del Excel.'],
  ['Protección','Solo Stock físico y Observaciones están desbloqueados en las filas de productos. Los totales están protegidos. Observaciones queda en este archivo y no se importa al sistema. Aunque se altere J o K, la importación ignora esos valores.']]);
 info.columns=[{width:25},{width:115}];info.getColumn(2).alignment={wrapText:true,vertical:'top'};
 info.getRows(5,14).forEach(r=>r.height=32);
 if(!showFinancials){ws.spliceColumns(8,5);ws.autoFilter='A1:H'+lastDataRow;info.spliceRows(9,info.rowCount-8);info.addRow(['Privacidad','Conteo sin costos ni valores: cantidades y Observaciones. Solo Stock físico se importa; Observaciones queda en el archivo. Vacío = omitir; cero = cero.']);}
 info.addRow(['Impresión','La hoja IMPRESION resume las filas con Stock físico. Complete responsable, fechas, sobrantes de cuaderno, descuentos y conclusiones antes de imprimir. Estos campos no se importan ni cambian existencias.']);
 await addCountPrintSheet(wb,rows,name,{showFinancials,company:branding});
 return Buffer.from(await wb.xlsx.writeBuffer());
}

export function validateCount(lots, current, target, baseline) {
  if(!Number.isFinite(target)||target<0||Math.abs(target*1000-Math.round(target*1000))>0.00001)throw new Error('Stock físico inválido: use hasta 3 decimales y valores no negativos.');
  if(!Number.isFinite(baseline)||Math.abs(current-baseline)>0.0001)throw new Error('El stock cambió desde la exportación. Descargue un nuevo conteo y revise las cantidades.');
  const diff=Number((target-current).toFixed(3));
  return diff;
}

// Reserved placeholders generated by the existing import, adjustment and migration paths.
export function isRealCountLot(lot) {
  const name=String(lot.numero_lote||'').trim().toUpperCase();
  return !!name&&!/^(AJUSTE(?:[-_\s]|$)|INVENTARIO[-_\s]*EXCEL(?:[-_\s]|$)|STOCK[-_\s]*INICIAL[-_\s]*MIGRADO(?:[-_\s]|$)|LEGACY(?:[-_\s]|$)|SIN[-_\s]*LOTE(?:[-_\s]|$)|S\/?N$)/.test(name);
}

// Preserve exact 0.001-unit arithmetic through planning and splitting.
const units=value=>Math.round(Number(value)*1000);
async function chronologicalLots(db,productId,branchId,lots,newest=false){
  if(lots.length<2)return {lots:[...lots],warning:''};
  const history=(await db.query(`select l.id,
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
    where l.producto_id=$1 and l.sucursal_id=$2 and l.id=any($3::uuid[]) group by l.id`,[productId,branchId,lots.map(l=>l.id)])).rows;
  const dates=new Map(history.map(h=>[h.id,h[newest?'last_at':'first_at']||h.observed_at]));
  // Missing dates cannot be reconstructed. Make the deterministic fallback explicit,
  // without fabricating a historical date or using expiry as registration chronology.
  const missing=lots.some(l=>!dates.get(l.id));
  const ordered=[...lots].sort((a,b)=>{
    const da=dates.get(a.id),db=dates.get(b.id);
    if(!da||!db)return da?-1:db?1:String(a.id).localeCompare(String(b.id));
    const cmp=BigInt(da)<BigInt(db)?-1:BigInt(da)>BigInt(db)?1:0;
    return (newest?-cmp:cmp)||String(a.id).localeCompare(String(b.id));
  });
  const duplicate=new Set([...dates.values()].filter(Boolean)).size<[...dates.values()].filter(Boolean).length;
  return {lots:ordered,warning:missing?' Algunos lotes carecen de cronología: se priorizan los fechados y luego se usa un orden interno estable.':duplicate?' Ingresos con la misma fecha y hora: desempate por identificador interno.':''};
}

export async function countPlan(db,productId,branchId,inv,target,baseline) {
  const diff=validateCount(inv.lots,inv.total,target,baseline);
  if(!diff)return {diff,lot:null,allocations:[],observation:'Sin cambio'};
  const real=inv.lots.filter(isRealCountLot);
  if(diff>0){
    const ordered=await chronologicalLots(db,productId,branchId,real,true);
    const lot=ordered.lots[0]||inv.lots.find(l=>l.numero_lote===null)||null;
    const observation=real.length
      ?'Agregar '+diff+' al último lote existente: '+lot.numero_lote+(lot.fecha_vencimiento?' (vencimiento '+lot.fecha_vencimiento.split('-').reverse().join('/')+')':'')+ordered.warning
      :'Agregar '+diff+' al stock sin lote (sin número ni vencimiento).';
    return {diff,lot,allocations:[{lot,quantity:diff}],observation};
  }
  const ordered=await chronologicalLots(db,productId,branchId,real.filter(l=>units(l.cantidad_disponible)>0));
  const other=await chronologicalLots(db,productId,branchId,inv.lots.filter(l=>!isRealCountLot(l)&&units(l.cantidad_disponible)>0));
  let remaining=-units(diff);const allocations=[];
  for(const lot of [...ordered.lots,...other.lots]){
    if(!remaining)break;
    const take=Math.min(remaining,units(lot.cantidad_disponible));
    if(take){allocations.push({lot,quantity:-take/1000});remaining-=take;}
  }
  if(remaining)throw new Error('Stock insuficiente para completar el conteo sin saldos negativos.');
  return {diff,lot:allocations[0]?.lot||null,allocations,
    observation:'Descontar '+(-diff)+' de lotes más antiguos.'+(allocations.some(a=>!isRealCountLot(a.lot))?' Incluye saldo sin lote o automático heredado.':'')+ordered.warning+other.warning};
}
