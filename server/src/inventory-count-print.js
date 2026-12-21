const money='"S/ " #,##0.00;[Red]-"S/ " #,##0.00';
const navy='FF0B376D',gray='FFE7E7E7',input='FFFFF2CC';

// A print-only summary. The importer continues to read only Conteo físico A:E.
export async function addCountPrintSheet(wb,rows,branchName,{showFinancials=true}={}){
 const sheet=wb.addWorksheet('IMPRESION',{properties:{tabColor:{argb:navy}},
  views:[{showGridLines:false}],pageSetup:{paperSize:9,orientation:'portrait',
   fitToPage:true,fitToWidth:1,fitToHeight:1,horizontalCentered:true,
   margins:{left:0.35,right:0.35,top:0.4,bottom:0.4,header:0.15,footer:0.15}}});
 sheet.getColumn(1).width=2;
 for(let c=2;c<=8;c++)sheet.getColumn(c).width=10;
 for(let r=1;r<=44;r++){
  sheet.getRow(r).height=18;
  for(let c=2;c<=8;c++){
   const cell=sheet.getCell(r,c);cell.font={name:'Calibri',size:10,color:{argb:'FF202020'}};
   cell.alignment={vertical:'middle'};cell.protection={locked:true};
  }
 }
 const merge=(range,value,{bold=false,fill=null,editable=false,align='left',format}={})=>{
  sheet.mergeCells(range);const cell=sheet.getCell(range.split(':')[0]);
  if(value!==undefined)cell.value=value;
  cell.font={name:'Calibri',size:10,bold,color:{argb:fill===navy?'FFFFFFFF':'FF202020'}};
  cell.alignment={vertical:'middle',horizontal:align,wrapText:true};
  if(fill)cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:fill}};
  cell.protection={locked:!editable};if(format)cell.numFmt=format;return cell;
 };
 const title=merge('B2:H3','REPORTE DE INVENTARIO',{bold:true});title.font={...title.font,size:14};
 title.border={bottom:{style:'thin',color:{argb:navy}}};
 merge('B4:H4',branchName,{bold:true});
 merge('B6:D6','RESPONSABLE:',{bold:true});merge('E6:H6',undefined,{editable:true,fill:input});
 merge('B8:D8','FECHA INICIO',{bold:true,fill:gray,align:'center'});
 merge('E8:H8','FECHA FINAL',{bold:true,fill:gray,align:'center'});
 merge('B9:D9',undefined,{editable:true,fill:input,align:'center',format:'dd/mm/yyyy'});
 merge('E9:H9',undefined,{editable:true,fill:input,align:'center',format:'dd/mm/yyyy'});
 merge('B11:D11','CONCEPTO',{bold:true,fill:gray});merge('E11:H11',showFinancials?'IMPORTE':'CANTIDAD',{bold:true,fill:gray,align:'right'});
 const line=(r,label,value,options={})=>{
  merge(`B${r}:D${r}`,label,{bold:options.bold,fill:r%2? 'FFF3F3F3':null});
  return merge(`E${r}:H${r}`,value,{align:'right',format:showFinancials?money:'0',...options});
 };
 line(12,'Botica / Sucursal',branchName,{format:'@'});
 const last=60+rows.length,total=last+1;
 const source="'Conteo físico'";
 const sum=column=>rows.length?`SUM(${column}61:${column}${last})`:'0';
 const formula=(text,result=0)=>({formula:text,result});
 // Supporting calculations remain visible below the print area, with a single
 // cost per product from the existing export, not fabricated lot-level values.
 sheet.getRow(59).values=[null,'CÁLCULO DEL RESUMEN (COSTO DE REFERENCIA)'];
 sheet.getRow(60).values=[null,'Código','Producto','Stock sistema','Stock físico','Falta','Sobra',
  ...(showFinancials?['Costo','Falta a costo','Sobra a costo','Valor físico','Contados','Sin costo']:['Contados'])];
 for(let index=0;index<rows.length;index++){
  const r=61+index,s=index+2;
  const links=[`${source}!A${s}`,`${source}!C${s}`,`${source}!D${s}`,
   `IF(${source}!E${s}="","",${source}!E${s})`,`${source}!F${s}`,`${source}!G${s}`];
  for(let i=0;i<links.length;i++)sheet.getCell(r,i+2).value=formula(links[i],i<2?String(i?rows[index].nombre:rows[index].codigo_interno):i===2?Number(rows[index].stock):'');
  if(showFinancials){
   sheet.getCell(`H${r}`).value=formula(`IF(COUNT(${source}!J${s})=0,"",${source}!J${s})`,rows[index].costo_referencia??'');
   for(const [column,quantity] of [['I','F'],['J','G'],['K','E']])
    sheet.getCell(`${column}${r}`).value=formula(`IF(E${r}="","",IF(COUNT(H${r})=0,"Sin costo",ROUND(${quantity}${r}*H${r},2)))`,'');
   sheet.getCell(`L${r}`).value=formula(`IF(E${r}="",0,1)`);
   sheet.getCell(`M${r}`).value=formula(`IF(AND(E${r}<>"",COUNT(H${r})=0),1,0)`);
  }else sheet.getCell(`H${r}`).value=formula(`IF(E${r}="",0,1)`);
 }
 sheet.getCell(`B${total}`).value='TOTAL';
 for(const col of showFinancials?['F','G','I','J','K','L','M']:['F','G','H'])sheet.getCell(`${col}${total}`).value=formula(sum(col));
 if(showFinancials){
  const aggregate=col=>formula(`IF(L${total}=0,"Pendiente",IF(M${total}>0,"Revisar costos",${col}${total}))`,'Pendiente');
  line(13,'Faltantes de inventario',aggregate('I'));
  line(14,'Sobrantes de inventario',aggregate('J'));
  line(15,'Sobrantes de cuaderno',0,{editable:true,fill:input});
  sheet.getCell('E15').dataValidation={type:'decimal',operator:'greaterThanOrEqual',formulae:[0],allowBlank:true,
   showErrorMessage:true,errorTitle:'Sobrantes de cuaderno',error:'Ingrese un importe mayor o igual a cero.'};
  line(16,'Resultado',formula('IF(COUNT(E13:E14)<2,"Pendiente",E13-E14-E15)','Pendiente'),{bold:true});
  line(17,'Valoración de mercadería',aggregate('K'),{bold:true});
  merge('B18:H19','Importes a costo de referencia del Excel, solo de productos contados. El ajuste real usa los costos de sus lotes.');
  sheet.getCell('B18').font={name:'Calibri',size:9,italic:true};
 }else{
  line(13,'Unidades faltantes',formula(`F${total}`));
  line(14,'Unidades sobrantes',formula(`G${total}`));
  line(15,'Productos contados',formula(`H${total}`));
 }
 merge('B21:H21','RESULTADO FINAL',{bold:true});
 merge('B22:D22','NOMBRE',{bold:true,fill:gray});merge('E22:H22',showFinancials?'DESCUENTO':'OBSERVACIÓN',{bold:true,fill:gray,align:'right'});
 for(let r=23;r<=27;r++){
  merge(`B${r}:D${r}`,undefined,{editable:true,fill:r%2?'FFF3F3F3':null});
  merge(`E${r}:H${r}`,undefined,{editable:true,align:showFinancials?'right':'left',format:showFinancials?money:'@'});
  if(showFinancials)sheet.getCell(`E${r}`).dataValidation={type:'decimal',operator:'greaterThanOrEqual',formulae:[0],allowBlank:true,showErrorMessage:true,error:'Ingrese un importe no negativo.'};
 }
 if(showFinancials)line(28,'TOTAL',formula('SUM(E23:E27)'),{bold:true,fill:gray});
 merge('B30:H30','CONCLUSIONES, OBSERVACIONES Y RECOMENDACIONES',{bold:true,fill:gray});
 merge('B31:H38',undefined,{editable:true});sheet.getCell('B31').alignment={vertical:'top',wrapText:true};
 merge('B40:D40','Firma del responsable',{align:'center'});merge('E40:H40','Firma de revisión',{align:'center'});
 merge('B43:H43','Reporte vinculado a la hoja Conteo físico. Los descuentos se completan manualmente.');
 sheet.getCell('B43').font={name:'Calibri',size:9,italic:true};
 sheet.pageSetup.printArea='B2:H43';sheet.headerFooter.oddFooter='&LInventario&C&P de &N';
 await sheet.protect('eduxfac-conteo',{selectLockedCells:true,selectUnlockedCells:true});
 return sheet;
}
