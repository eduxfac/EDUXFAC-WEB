import {productAffectation} from './product-affectation.js';
import ExcelJS from 'exceljs';
import {createHash,randomUUID} from 'node:crypto';
import {catalogScope} from './catalog-scope.js';
import {linkProduct} from './branch-catalog.js';

export const INITIAL_COLUMNS=[
 ['codigo_interno','Código interno',true,40],['codigo_barras','Código de barras',false,80],
 ['nombre','Producto',true,180],['principio_activo','Principio activo',false,180],
 ['concentracion','Concentración',false,80],['presentacion','Presentación',false,120],
 ['unidad_medida','Unidad de medida',true,40],['categoria','Categoría',false,100],
 ['laboratorio','Laboratorio',false,120],['stock','Stock del lote',true],
 ['stock_minimo','Stock mínimo',true],['costo','Precio de compra',true],['precio','Precio de venta',true],
 ['lote','Lote',false,80],['vencimiento','Vencimiento',false],['tipo_afectacion_igv','Afectación IGV',false,2]];
export const INITIAL_UNITS=['UNIDAD','BLISTER','CAJA','PAQUETE','DOCENA','FRASCO','BOTELLA','SOBRE','TUBO','AMPOLLA','VIAL','BOLSA','TABLETA','CAPSULA','GRAMO','MILILITRO'];
const clean=v=>String(v??'').trim().replace(/\s+/g,' ');
const key=v=>clean(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[_\s]+/g,' ');
const same=v=>clean(v).toLocaleLowerCase('es');
const fail=message=>{throw new Error(message);};
const primitive=cell=>{
 const v=cell.value;
 if(v&&typeof v==='object'&&!(v instanceof Date))fail('No se admiten fórmulas, enlaces ni valores calculados; pegue valores.');
 return v;
};
function number(v,label,decimals){
 const text=typeof v==='number'&&Number.isFinite(v)?v.toLocaleString('en-US',{useGrouping:false,maximumSignificantDigits:21}):clean(v).replace(',','.');
 if(!/^\d+(?:\.\d+)?$/.test(text))fail(label+' obligatorio y numéricamente válido (no negativo).');
 if(decimals===8&&(text.split('.')[1]||'').replace(/0+$/,'').length>8)fail(label+' admite hasta 8 decimales.');
 const n=Number(text);
 if(!Number.isFinite(n)||n>1e9||Math.abs(n-Number(n.toFixed(decimals)))>1e-8)fail(label+' fuera de rango o con demasiados decimales.');
 return n;
}
export function initialDate(v,date1904=false){
 if(v==null||v==='')return null;
 if(v instanceof Date){if(!Number.isFinite(v.getTime()))fail('Vencimiento inválido');return v.toISOString().slice(0,10);}
 if(typeof v==='number'){
  if(!Number.isInteger(v)||v<=0||(!date1904&&v===60))fail('Vencimiento Excel inválido');
  if(v>2958465)fail('Vencimiento Excel fuera de rango');
  return new Date(Date.UTC(date1904?1904:1899,date1904?0:11,date1904?1:30)+v*86400000+(date1904||v>60?0:86400000)).toISOString().slice(0,10);
 }
 const text=clean(v);let m=text.match(/^(\d{4})-(\d{2})-(\d{2})$/),y,mo,d;
 if(m)[,y,mo,d]=m;else{m=text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);if(!m)fail('Vencimiento debe ser dd/mm/aaaa o aaaa-mm-dd');[,d,mo,y]=m;}
 const date=new Date(Date.UTC(+y,+mo-1,+d));
 if(date.getUTCFullYear()!==+y||date.getUTCMonth()!==+mo-1||date.getUTCDate()!==+d||+y<1900||+y>9999)fail('Vencimiento inválido');
 return date.toISOString().slice(0,10);
}
export async function initialTemplate(){
 const wb=new ExcelJS.Workbook();wb.creator='EDUXFAC';
 const ws=wb.addWorksheet('Inventario inicial',{views:[{state:'frozen',ySplit:1}]});
 ws.addRow(INITIAL_COLUMNS.map(c=>c[1]));
 ws.columns.forEach((c,i)=>{c.width=[0,1,13].includes(i)?20:i===2?36:22;if([0,1,13].includes(i))c.numFmt='@';});
 ws.getRow(1).height=36;
 ws.getRow(1).eachCell((c,i)=>{c.font={bold:true,color:{argb:'FFFFFFFF'}};c.fill={type:'pattern',pattern:'solid',fgColor:{argb:INITIAL_COLUMNS[i-1][2]?'FF123F6D':'FF55718D'}};c.alignment={wrapText:true,vertical:'middle'};});
 ws.autoFilter='A1:P1';
 ws.dataValidations.add('P2:P5001',{type:'list',allowBlank:true,formulae:['"10,20,30"']});
 ws.dataValidations.add('G2:G5001',{type:'list',allowBlank:false,formulae:['"'+INITIAL_UNITS.join(',')+'"']});
 const info=wb.addWorksheet('Información');info.getColumn(1).width=105;
 info.addRows([
 ['IMPORTACIÓN INICIAL DE INVENTARIO — EDUXFAC'],
 ['Complete la hoja Inventario inicial; no copie el ejemplo si no corresponde a su inventario.'],
 ['Obligatorios: Código interno, Producto, Unidad de medida, Stock del lote, Stock mínimo, Precio de compra y Precio de venta.'],
 ['Stock mínimo acepta 0. Precios no negativos: compra hasta 8 decimales, venta hasta 2; stock hasta 3.'],
 ['Una fila por lote. Repita código y datos maestros idénticos; cada lote puede tener costo y vencimiento distintos.'],
 ['Código interno y código de barras son Texto: conserve ceros iniciales. No use fórmulas ni notación científica.'],
 ['Lote y vencimiento vacíos se conservan vacíos. Fechas: dd/mm/aaaa o aaaa-mm-dd.'],
 ['Sin Stock máximo ni Valor del stock. El sistema calcula stock × costo por lote.'],
 ['Solo saldo inicial: no reemplaza inventario ni crea compras. Productos con stock o movimientos previos en la sucursal se bloquean.'],
 ['Vista previa y resumen antes de confirmar. Cualquier error cancela toda la importación. Máximo 5.000 filas / 20 MB.'],
 ['Ejemplo: mismo producto, dos lotes; total 10 unidades y S/80.00.'],
 ['Afectación IGV opcional: 10 Gravado, 20 Exonerado, 30 Inafecto. Vacío: nuevo pendiente (bloquea CPE); existente conserva su valor. No cambia afectación de existentes: use Productos para corregirla.']
 ]);
 info.addRow(INITIAL_COLUMNS.map(c=>c[1]));
 info.addRow(['P000003','','LIMONADA AMRKOS 200ML','','','','BOTELLA','','',4,0,8,12.9,'EDED','29/10/2026']);
 info.addRow(['P000003','','LIMONADA AMRKOS 200ML','','','','BOTELLA','','',6,0,8,12.9,'DEDEEE','29/11/2026']);
 info.getRow(1).font={size:16,bold:true};info.getRow(12).font={bold:true};
 for(let c=2;c<=16;c++)info.getColumn(c).width=c===3?36:22;
 return Buffer.from(await wb.xlsx.writeBuffer());
}
export async function parseInitialWorkbook(base64){
 if(typeof base64!=='string'||!base64||base64.length>28*1024*1024)fail('Seleccione un Excel de hasta 20 MB.');
 const buffer=Buffer.from(base64.replace(/^data:.*?;base64,/,''),'base64');
 if(!buffer.length||buffer.length>20*1024*1024)fail('Archivo vacío o mayor a 20 MB.');
 const wb=new ExcelJS.Workbook();await wb.xlsx.load(buffer);
 const ws=wb.getWorksheet('Inventario inicial')||wb.worksheets.find(s=>key(s.name)!=='INFORMACION');
 if(!ws||ws.rowCount>20001)fail('Hoja inválida o demasiadas filas.');
 const map={};ws.getRow(1).eachCell((c,i)=>{const k=key(primitive(c)),column=INITIAL_COLUMNS.find(x=>key(x[1])===k);if(column){if(map[column[0]])fail('Encabezado duplicado: '+column[1]);map[column[0]]=i;}});
 for(const [field,label,required]of INITIAL_COLUMNS)if(required&&!map[field])fail('Falta columna obligatoria: '+label);
 const rows=[],groups=new Map(),names=new Map(),bars=new Map();
 for(let r=2;r<=ws.rowCount;r++){
  const excel=ws.getRow(r);if(!Object.values(map).some(i=>clean(excel.getCell(i).value)))continue;
  if(rows.length===5000)fail('Máximo 5.000 filas.');
  const item={row:r,errors:[],warnings:[]};
  for(const [field,label,required,max]of INITIAL_COLUMNS){
   try{
    const v=map[field]?primitive(excel.getCell(map[field])):null;
    if(['stock','stock_minimo','costo','precio'].includes(field))item[field]=number(v,label,field==='costo'?8:field==='precio'?2:3);
    else if(field==='vencimiento')item[field]=initialDate(v,wb.properties.date1904);
    else if(field==='tipo_afectacion_igv'){item[field]=productAffectation(v==null||clean(v)===''?null:clean(v));if(item[field]===null)item.warnings.push('Afectación IGV no informada: existente conserva su valor; producto nuevo queda pendiente y no podrá emitir CPE.');}
    else{
     item[field]=clean(v);
     if(required&&!item[field])fail(label+' obligatorio');
     if(max&&item[field].length>max)fail(label+' supera '+max+' caracteres');
     if(field==='unidad_medida'){item[field]=key(item[field]);if(!INITIAL_UNITS.includes(item[field]))fail('Unidad de medida inválida');}
     if(['codigo_interno','codigo_barras','lote'].includes(field)&&typeof v==='number'&&(!Number.isSafeInteger(v)||v<0))fail(label+': use formato Texto');
    }
   }catch(e){item.errors.push(e.message);}
  }
  if(item.vencimiento&&!item.lote)item.errors.push('Vencimiento informado sin número de lote. Complete Lote con el número real del producto; si la fecha no corresponde, corríjala en el Excel.');
  if(item.stock>0&&item.costo===0)item.warnings.push('Costo explícito 0: este lote no aporta valor al inventario.');
  rows.push(item);
  if(item.codigo_interno){
   let group=groups.get(item.codigo_interno);
   if(!group){group={first:item,rows:[],lots:new Map()};groups.set(item.codigo_interno,group);}
   group.rows.push(item);
  }
 }
 if(!rows.length)fail('No hay filas de inventario.');
 for(const [code,g]of groups){
  const f=g.first;
  const fields=['nombre','unidad_medida','codigo_barras','principio_activo','concentracion','presentacion','categoria','laboratorio','stock_minimo','precio','tipo_afectacion_igv'];
  const differences=fields.filter(k=>g.rows.some(r=>(['stock_minimo','precio','codigo_barras'].includes(k)?r[k]:same(r[k]))!==( ['stock_minimo','precio','codigo_barras'].includes(k)?f[k]:same(f[k]))));
  if(differences.length){const msg='Código '+code+', filas '+g.rows.map(r=>r.row).join(', ')+': campos diferentes: '+differences.join(', ');g.rows.forEach(r=>r.errors.push(msg));}
  for(const r of g.rows){
   const identity=r.lote?key(r.lote):JSON.stringify([null,r.vencimiento,r.costo]);
   const prev=g.lots.get(identity);
   if(prev&&(prev.costo!==r.costo||prev.vencimiento!==r.vencimiento)){const msg='Código '+code+', filas '+prev.row+' y '+r.row+': mismo lote con costo/vencimiento incompatible';prev.errors.push(msg);r.errors.push(msg);}
   else if(prev)prev.stock=Number((prev.stock+r.stock).toFixed(3));
   else g.lots.set(identity,{...r,errors:r.errors});
  }
  for(const lot of g.lots.values())if(lot.stock>99999999999.999)g.rows.forEach(r=>r.errors.push('Código '+code+': stock acumulado del lote fuera de rango.'));
  for(const [mapName,k]of [[names,same(f.nombre)],[bars,f.codigo_barras]]){
   if(!k)continue;const prior=mapName.get(k);
   if(prior&&prior!==code){const msg='Duplicado '+(mapName===names?'nombre':'código de barras')+' entre códigos '+prior+' y '+code;g.rows.forEach(r=>r.errors.push(msg));groups.get(prior).rows.forEach(r=>r.errors.push(msg));}
   else mapName.set(k,code);
  }
 }
 const canonical=[...groups.values()].map(g=>JSON.stringify({master:INITIAL_COLUMNS.filter(([k])=>!['stock','costo','lote','vencimiento'].includes(k)).map(([k])=>typeof g.first[k]==='string'?same(g.first[k]):g.first[k]??null),lots:[...g.lots.values()].map(l=>JSON.stringify([same(l.lote||''),l.vencimiento,l.costo,l.stock])).sort()})).sort();
 return{rows,groups,semantic_sha256:createHash('sha256').update(JSON.stringify(canonical)).digest('hex'),sha256:createHash('sha256').update(buffer).digest('hex')};
}
const masterFields=['nombre','unidad_medida','codigo_barras','principio_activo','concentracion','presentacion','categoria','laboratorio'];
export async function validateInitialDatabase(db,user,branch,parsed){
 const scope=await catalogScope(db,user.empresa_id,branch);parsed.catalogo_sucursal_id=scope;
 const records=(await db.query("select p.*,c.nombre categoria,l.nombre laboratorio from productos p left join categorias c on c.id=p.categoria_id left join laboratorios l on l.id=p.laboratorio_id where p.tipo_item='PRODUCTO' and p.empresa_id=$1 and p.catalogo_sucursal_id is not distinct from $2::uuid",[user.empresa_id,scope])).rows;
 const codes=new Map(records.map(p=>[p.codigo_interno,p])),names=new Map(records.map(p=>[same(p.nombre),p])),bars=new Map(records.filter(p=>p.codigo_barras).map(p=>[p.codigo_barras,p]));
 const used=new Set((await db.query('select distinct p.id from productos p where p.empresa_id=$1 and (exists(select 1 from lotes l where l.producto_id=p.id and l.sucursal_id=$2) or exists(select 1 from movimientos_inventario m where m.producto_id=p.id and m.sucursal_id=$2))',[user.empresa_id,branch])).rows.map(p=>p.id));
 const prices=new Map((await db.query('select distinct on (pp.producto_id) pp.producto_id,pp.precio_venta from precios_producto pp join productos p on p.id=pp.producto_id where p.empresa_id=$1 and (pp.sucursal_id=$2 or pp.sucursal_id is null) and pp.vigente_hasta is null and pp.factor_unidades=1 order by pp.producto_id,(pp.sucursal_id is not null) desc,pp.vigente_desde desc,pp.id desc',[user.empresa_id,branch])).rows.map(p=>[p.producto_id,Number(p.precio_venta)]));
 const links=new Map((await db.query('select ps.* from producto_sucursal ps join productos p on p.id=ps.producto_id where p.empresa_id=$1 and ps.sucursal_id=$2',[user.empresa_id,branch])).rows.map(x=>[x.producto_id,x]));
 for(const [code,g]of parsed.groups){
  const f=g.first,p=codes.get(code);g.existing=p||null;g.hasPrice=p&&prices.has(p.id);const errors=[];
  if(p){
   g.link=links.get(p.id);if(p.activo===false||g.link?.activo===false)errors.push('Producto o vínculo inactivo: no se reactiva mediante importación.');if(g.link&&Number(g.link.stock_minimo)!==f.stock_minimo)errors.push('Stock mínimo existente diferente: no se sobrescribe.');
   if(used.has(p.id))errors.push('Ya tiene lotes o movimientos en esta sucursal: no es un saldo inicial.');
   const dif=masterFields.filter(k=>k==='codigo_barras'?clean(p[k])!==clean(f[k]):same(p[k])!==same(f[k]));
   if(dif.length)errors.push('Datos maestros existentes diferentes: '+dif.join(', '));
   if(f.tipo_afectacion_igv!==null&&f.tipo_afectacion_igv!==p.tipo_afectacion_igv)errors.push('Afectación IGV existente diferente; no se sobrescribe. Corríjala en Productos.');
   if(g.hasPrice&&prices.get(p.id)!==f.precio)errors.push('Precio existente diferente; no se sobrescribe.');
  }
  for(const [index,k,label]of [[names,same(f.nombre),'nombre'],[bars,f.codigo_barras,'código de barras']]){
   const other=k&&index.get(k);if(other&&other.id!==p?.id)errors.push('Duplicado de '+label+' con código existente '+other.codigo_interno);
  }
  for(const r of g.rows){if(p&&!errors.length)r.warnings.push('Producto existente compatible: confirme el vínculo; maestros, precio e impuestos no se sobrescribirán.');r.action=errors.length?'CONFLICTO':p?'CONFIRMAR EXISTENTE':'NUEVO';r.errors.push(...errors.map(e=>'Código '+code+', fila '+r.row+': '+e));}
 }
 return parsed;
}
export function initialSummary(parsed){
 const scaled=(n,places)=>BigInt(n.toFixed(places).replace('.',''));
 let units=0n,value=0n;for(const r of parsed.rows){if(Number.isFinite(r.stock))units+=scaled(r.stock,3);if(Number.isFinite(r.stock)&&Number.isFinite(r.costo))value+=scaled(r.stock,3)*scaled(r.costo,8);}
 const cents=(value+500000000n)/1000000000n;if(cents>BigInt(Number.MAX_SAFE_INTEGER))fail('Valor total del archivo fuera de rango seguro. Divida la importación.');
 return{filas:parsed.rows.length,productos:parsed.groups.size,nuevos:[...parsed.groups.values()].filter(g=>!g.existing).length,actualizar:[...parsed.groups.values()].filter(g=>g.existing).length,
 errores:parsed.rows.filter(r=>r.errors.length).length,lotes:[...parsed.groups.values()].reduce((n,g)=>n+g.lots.size,0),
 stock_total:Number(units)/1000,valor_total:Number(cents)/100,
 errors:parsed.rows.filter(r=>r.errors.length).map(r=>({row:r.row,codigo:r.codigo_interno,errors:r.errors})),sha256:parsed.sha256};
}
export async function applyInitialInventory(db,user,branch,parsed,{catalog,audit,confirmExisting=false,fileName='Inventario_inicial.xlsx'}){
 // All validation and writes run inside caller's tenant-aware transaction.
 if(parsed.rows.some(r=>r.errors.length))fail('Corrija los errores del archivo antes de confirmar. No se realizaron cambios.');
 await db.query('select pg_advisory_xact_lock(hashtext($1::text),91001)',[user.empresa_id]);
 const previous=(await db.query('select resumen from inventario_inicial_importaciones where empresa_id=$1 and sucursal_id=$2 and (archivo_sha256=$3 or contenido_sha256=$4) limit 1',[user.empresa_id,branch,parsed.sha256,parsed.semantic_sha256])).rows[0];if(previous)return {...previous.resumen,replayed:true};
 await db.query('select ps.producto_id from producto_sucursal ps join productos p on p.id=ps.producto_id where p.empresa_id=$1 and ps.sucursal_id=$2 order by ps.producto_id for update of ps',[user.empresa_id,branch]);
 await validateInitialDatabase(db,user,branch,parsed);
 const summary=initialSummary(parsed);if(summary.errores)fail('Importación cancelada: '+summary.errors.slice(0,5).map(e=>e.errors.join('; ')).join(' | '));
 if(summary.actualizar&&!confirmExisting)fail('Confirme expresamente los productos existentes compatibles. No se modifican precios, impuestos ni estados.');
 const batch=randomUUID();let created=0,existing=0,lots=0;
 for(const [code,g]of parsed.groups){
  const f=g.first;let p=g.existing;
  if(!p){
   const category=await catalog(db,'categorias',user.empresa_id,f.categoria),lab=await catalog(db,'laboratorios',user.empresa_id,f.laboratorio);
   p=(await db.query('insert into productos(empresa_id,codigo_interno,codigo_barras,nombre,principio_activo,concentracion,presentacion,unidad_medida,categoria_id,laboratorio_id,stock_minimo,stock_maximo,requiere_lote,tipo_afectacion_igv,catalogo_sucursal_id) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,0,$12,$13,$14) returning id',[user.empresa_id,code,f.codigo_barras||null,f.nombre,f.principio_activo||null,f.concentracion||null,f.presentacion||null,f.unidad_medida,category,lab,f.stock_minimo,[...g.lots.values()].some(r=>r.lote||r.vencimiento),f.tipo_afectacion_igv,parsed.catalogo_sucursal_id])).rows[0];created++;
  }else existing++;
  if(!g.link)await linkProduct(db,p.id,branch,{stock_minimo:f.stock_minimo});
  if(!g.hasPrice)await db.query("insert into precios_producto(producto_id,sucursal_id,tipo,factor_unidades,precio_venta) values($1,$2,'unidad',1,$3)",[p.id,branch,f.precio]);
  // Initial value is fully represented by INVENTARIO_INICIAL movements.
  // Opening value is only for legacy stock NOT represented in the movement ledger.
  for(const r of g.lots.values()){
   const lot=(await db.query('insert into lotes(producto_id,sucursal_id,numero_lote,fecha_vencimiento,costo_unitario,cantidad_inicial,cantidad_disponible,valor_base_costos) values($1,$2,$3,$4,$5,$6,$6,0) returning id',[p.id,branch,r.lote||null,r.vencimiento,r.costo,r.stock])).rows[0];
   await db.query("insert into movimientos_inventario(empresa_id,sucursal_id,producto_id,lote_id,tipo,cantidad,costo_unitario,referencia_tipo,referencia_id,usuario_id) values($1,$2,$3,$4,'INVENTARIO_INICIAL',$5,$6,'INVENTARIO_INICIAL',$7,$8)",[user.empresa_id,branch,p.id,lot.id,r.stock,r.costo,batch,user.sub]);lots++;
  }
 }
 await audit(db,user,'IMPORTAR_INVENTARIO_INICIAL','productos',null,{batch_id:batch,sucursal_id:branch,archivo_sha256:parsed.sha256,filas:summary.filas,creados:created,existentes:existing,lotes:lots,stock:summary.stock_total,valor:summary.valor_total});
 const result={...summary,creados:created,actualizados:existing,lotes_creados:lots,filas_procesadas:summary.filas,filas_rechazadas:0,batch_id:batch,modo:'INVENTARIO_INICIAL'};
 await db.query('insert into inventario_inicial_importaciones(id,empresa_id,sucursal_id,usuario_id,archivo_nombre,archivo_sha256,contenido_sha256,filas,productos,lotes,unidades,valor,resumen,detalle) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14::jsonb)',[batch,user.empresa_id,branch,user.sub,String(fileName).slice(0,240),parsed.sha256,parsed.semantic_sha256,summary.filas,summary.productos,lots,summary.stock_total,summary.valor_total,JSON.stringify(result),JSON.stringify(parsed.rows)]);
 return result;
}
export function registerInitialInventory(app,{pool,tx,auth,branchAccess,catalog,audit,hasInventoryPermission=()=>false}){
 app.get('/api/import/inventory/history',auth,async(req,res)=>{try{await permission(pool,req.user,req.query.sucursal_id);res.json((await pool.query('select id,created_at,usuario_id,archivo_nombre,archivo_sha256,contenido_sha256,resumen from inventario_inicial_importaciones where empresa_id=$1 and sucursal_id=$2 order by created_at desc,id desc limit 100',[req.user.empresa_id,req.query.sucursal_id])).rows);}catch(e){res.status(e.status||400).json({error:e.message});}});
 const permission=async(db,user,branch)=>{const access=await branchAccess(db,user,branch);if(hasInventoryPermission(user))return;if(!['Administrador','Almacén'].includes(access.rol)){const e=new Error('Solo Administrador o Almacén de esta sucursal puede importar.');e.status=403;throw e;}};
 app.get('/api/import/inventory/template',auth,async(req,res)=>{try{
  await permission(pool,req.user,req.query.sucursal_id);
  res.setHeader('Content-Type','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');res.setHeader('Content-Disposition','attachment; filename="Plantilla_Inventario_Inicial_EDUXFAC.xlsx"');res.send(await initialTemplate());
 }catch(e){res.status(e.status||400).json({error:e.message});}});
 app.post('/api/import/inventory/preview',auth,async(req,res)=>{try{
  const {sucursal_id,file_base64}=req.body||{};await permission(pool,req.user,sucursal_id);
  const parsed=await parseInitialWorkbook(file_base64);await validateInitialDatabase(pool,req.user,sucursal_id,parsed);
  res.json({...initialSummary(parsed),total:parsed.rows.length,rows:parsed.rows,warnings:parsed.rows.filter(r=>r.warnings.length).map(r=>({row:r.row,warnings:r.warnings}))});
 }catch(e){res.status(e.status||400).json({error:e.message});}});
 app.post('/api/import/inventory/commit',auth,async(req,res)=>{try{
  const {sucursal_id,file_base64,preview_sha256,confirm_existing=false,archivo_nombre}=req.body||{};
  await permission(pool,req.user,sucursal_id);
  const parsed=await parseInitialWorkbook(file_base64);
  if(preview_sha256!==parsed.sha256)fail('Genere una vista previa del archivo actual antes de confirmar.');
  const result=await tx(async db=>{await permission(db,req.user,sucursal_id);return applyInitialInventory(db,req.user,sucursal_id,parsed,{catalog,audit,confirmExisting:confirm_existing===true,fileName:archivo_nombre});});
  res.status(201).json(result);
 }catch(e){res.status(e.status||400).json({error:e.message});}});
}
