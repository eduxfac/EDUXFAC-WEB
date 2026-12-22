const money='"S/ " #,##0.00;[Red]-"S/ " #,##0.00';
const navy='FF12365B',blue='FF1D6CB4',pale='FFEAF3FC',gray='FFF2F5F8',input='FFFFF2CC';

function logoImage(logo){
 const match=/^data:image\/(png|jpe?g|gif);base64,([a-z0-9+/=\s]+)$/i.exec(String(logo||''));
 if(!match)return null;
 const buffer=Buffer.from(match[2],'base64');if(buffer.length>4*1024*1024)return null;
 const extension=/jpe?g/i.test(match[1])?'jpeg':match[1].toLowerCase();
 let width=240,height=80;
 if(extension==='png'&&buffer.length>=24&&buffer.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))){width=buffer.readUInt32BE(16);height=buffer.readUInt32BE(20);}
 if(extension==='gif'&&buffer.length>=10){width=buffer.readUInt16LE(6);height=buffer.readUInt16LE(8);}
 if(extension==='jpeg'){
  for(let offset=2;offset+8<buffer.length;){
   if(buffer[offset]!==255)break;
   const marker=buffer[offset+1],size=buffer.readUInt16BE(offset+2);
   if([192,193,194].includes(marker)){height=buffer.readUInt16BE(offset+5);width=buffer.readUInt16BE(offset+7);break;}
   if(size<2)break;offset+=size+2;
  }
 }
 if(!width||!height)return null;
 const ratio=Math.min(175/width,72/height);
 return {buffer,extension,width:Math.max(1,width*ratio),height:Math.max(1,height*ratio)};
}

// Summary amounts link to the original totals, keeping their stated bases.
// The stock importer continues to read only Conteo físico A:E.
export async function addCountPrintSheet(wb,rows,branchName,{showFinancials=true,company={}}={}){
 const sheet=wb.addWorksheet('IMPRESION',{properties:{tabColor:{argb:blue}},
  views:[{showGridLines:false}],pageSetup:{paperSize:9,orientation:'portrait',
   fitToPage:true,fitToWidth:1,fitToHeight:1,horizontalCentered:true,
   margins:{left:0.3,right:0.3,top:0.35,bottom:0.35,header:0.1,footer:0.1}}});
 sheet.getColumn(1).width=2;
 for(let c=2;c<=10;c++)sheet.getColumn(c).width=8;
 for(let r=1;r<=48;r++){
  sheet.getRow(r).height=15;
  for(let c=2;c<=10;c++){
   const cell=sheet.getCell(r,c);cell.font={name:'Calibri',size:10,color:{argb:navy}};
   cell.alignment={vertical:'middle'};cell.protection={locked:true};
  }
 }
 const merge=(range,value,{bold=false,fill=null,editable=false,align='left',format,border}={})=>{
  sheet.mergeCells(range);const cell=sheet.getCell(range.split(':')[0]);
  if(value!==undefined)cell.value=value;
  cell.font={name:'Calibri',size:10,bold,color:{argb:[navy,blue].includes(fill)?'FFFFFFFF':navy}};
  cell.alignment={vertical:'middle',horizontal:align,wrapText:true};
  if(fill)cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:fill}};
  cell.protection={locked:!editable};if(format)cell.numFmt=format;if(border)cell.border=border;return cell;
 };
 const companyName=String(company.nombre_comercial||company.razon_social||branchName);
 const logo=logoImage(company.logo_data);
 if(logo){
  const image=wb.addImage({buffer:logo.buffer,extension:logo.extension});
  sheet.addImage(image,{tl:{col:1.12,row:1.1},ext:{width:logo.width,height:logo.height},editAs:'oneCell'});
 }else merge('B2:D5',companyName,{bold:true,align:'center'});
 const title=merge('E2:J3','REPORTE DE INVENTARIO',{bold:true,fill:navy,align:'center'});title.font={...title.font,size:14};
 merge('E4:J4',companyName,{bold:true,align:'center'});
 merge('E5:J5',branchName,{fill:pale,align:'center'});
 merge('B7:D7','RESPONSABLE',{bold:true});merge('E7:J7',undefined,{editable:true,fill:input});
 merge('B9:E9','FECHA INICIO',{bold:true,fill:blue,align:'center'});
 merge('F9:J9','FECHA FINAL',{bold:true,fill:blue,align:'center'});
 merge('B10:E10',undefined,{editable:true,fill:pale,align:'center',format:'dd/mm/yyyy'});
 merge('F10:J10',undefined,{editable:true,fill:pale,align:'center',format:'dd/mm/yyyy'});
 merge('B12:D12','RESUMEN',{bold:true,fill:navy});merge('E12:J12',showFinancials?'IMPORTE (S/)':'CANTIDAD',{bold:true,fill:navy,align:'right'});
 const formula=(text,result=0)=>({formula:text,result});
 const line=(r,label,value,options={})=>{
  merge(`B${r}:D${r}`,label,{bold:options.bold,fill:options.fill||gray});
  return merge(`E${r}:J${r}`,value,{align:'right',format:showFinancials?money:'0',fill:gray,...options});
 };
 line(13,'Sucursal',branchName,{format:'@'});
 const source="'Conteo físico'",sourceTotal=rows.length+2,last=60+rows.length,total=last+1;
 sheet.getRow(59).values=[null,'CONTROL DEL RESUMEN'];
 sheet.getRow(60).values=[null,'Código','Producto','Stock sistema','Stock físico','Falta','Sobra',
  ...(showFinancials?['Contados','Sin costo']:['Contados'])];
 for(let i=0;i<rows.length;i++){
  const r=61+i,s=i+2;
  const links=[`${source}!A${s}`,`${source}!C${s}`,`${source}!D${s}`,
   `IF(${source}!E${s}="","",${source}!E${s})`,`${source}!F${s}`,`${source}!G${s}`];
  links.forEach((text,col)=>{sheet.getCell(r,col+2).value=formula(text,col<2?String(col?rows[i].nombre:rows[i].codigo_interno):col===2?Number(rows[i].stock):'');});
  sheet.getCell(`H${r}`).value=formula(`IF(E${r}="",0,1)`);
  if(showFinancials)sheet.getCell(`I${r}`).value=formula(`IF(AND(E${r}<>"",COUNT(${source}!J${s})=0),1,0)`);
 }
 for(const col of showFinancials?['F','G','H','I']:['F','G','H'])
  sheet.getCell(`${col}${total}`).value=formula(rows.length?`SUM(${col}61:${col}${last})`:'0');
 if(showFinancials){
  line(14,'Faltantes de inventario',formula(`${source}!H${sourceTotal}`),{fill:'FFFFECE5'});
  line(15,'Sobrantes de inventario',formula(`${source}!I${sourceTotal}`),{fill:'FFE6F5ED'});
  line(16,'Sobrantes de cuaderno',0,{editable:true,fill:input});
  sheet.getCell('E16').dataValidation={type:'decimal',operator:'greaterThanOrEqual',formulae:[0],allowBlank:true,showErrorMessage:true,error:'Ingrese un importe no negativo.'};
  line(17,'Resultado',formula('E14-E15-E16'),{bold:true,fill:pale});
  line(18,'Valoración de mercadería',formula(`${source}!L${sourceTotal}`),{bold:true,fill:pale});
  merge('B19:J20','Faltantes y sobrantes: precio de venta (H e I). Valoración: último costo registrado (L).',{fill:'FFF4F8FC'});
  sheet.getCell('B19').font={name:'Calibri',size:9,italic:true,color:{argb:navy}};
  merge('B21:J21',formula(`IF(I${total}>0,"Valoración parcial: hay productos contados sin costo registrado.","")`,''));
  sheet.getCell('B21').font={name:'Calibri',size:9,color:{argb:'FFAD5600'}};
 }else{
  line(14,'Unidades faltantes',formula(`F${total}`));line(15,'Unidades sobrantes',formula(`G${total}`));
  line(16,'Productos contados',formula(`H${total}`));
 }
 merge('B23:J23','RESULTADO FINAL',{bold:true,fill:blue});
 merge('B24:D24','NOMBRE',{bold:true,fill:pale});merge('E24:J24',showFinancials?'DESCUENTO':'OBSERVACIÓN',{bold:true,fill:pale,align:'right'});
 for(let r=25;r<=28;r++){
  merge(`B${r}:D${r}`,undefined,{editable:true,fill:r%2?gray:null});
  merge(`E${r}:J${r}`,undefined,{editable:true,fill:r%2?gray:null,align:showFinancials?'right':'left',format:showFinancials?money:'@'});
  if(showFinancials)sheet.getCell(`E${r}`).dataValidation={type:'decimal',operator:'greaterThanOrEqual',formulae:[0],allowBlank:true,showErrorMessage:true,error:'Ingrese un importe no negativo.'};
 }
 if(showFinancials)line(29,'TOTAL',formula('SUM(E25:E28)'),{bold:true,fill:navy});
 merge('B31:J31','CONCLUSIONES Y RECOMENDACIONES',{bold:true,fill:blue});
 for(let r=32;r<=38;r++){
  sheet.getRow(r).height=24;
  merge(`B${r}:J${r}`,undefined,{editable:true,fill:r%2?gray:null,border:{bottom:{style:'hair',color:{argb:'FFD4DFEA'}}}});
 }
 for(const [left,right,role] of [['B','D','TRABAJADOR 1'],['E','G','TRABAJADOR 2'],['H','J','RESPONSABLE']]){
  merge(`${left}40:${right}40`,role,{bold:true,fill:navy,align:'center'});
  merge(`${left}41:${right}42`,undefined,{border:{bottom:{style:'thin',color:{argb:navy}}}});
  merge(`${left}43:${right}43`,undefined,{editable:true,align:'center',fill:input});
  merge(`${left}44:${right}44`,'DNI:',{editable:true});
 }
 merge('B47:J47','Complete los nombres, firmas y conclusiones antes de imprimir.',{fill:pale});
 sheet.getCell('B47').font={name:'Calibri',size:9,italic:true,color:{argb:navy}};
 sheet.pageSetup.printArea='B2:J47';sheet.headerFooter.oddFooter='&LInventario&C&P de &N';
 await sheet.protect('eduxfac-conteo',{selectLockedCells:true,selectUnlockedCells:true});
 return sheet;
}
