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
 const ratio=Math.min(216/width,38/height);
 return {buffer,extension,width:Math.max(1,width*ratio),height:Math.max(1,height*ratio)};
}

// Compact 80 mm receipt: one page wide and one page tall, with bold text.
// Excel uses the selected thermal printer's paper instead of forcing A4.
export async function addCountPrintSheet(wb,rows,branchName,{showFinancials=true,company={}}={}){
 const sheet=wb.addWorksheet('IMPRESION',{properties:{tabColor:{argb:blue}},
  views:[{showGridLines:false}],pageSetup:{orientation:'portrait',usePrinterDefaults:true,
   fitToPage:true,scale:100,fitToWidth:1,fitToHeight:1,horizontalCentered:true,
   margins:{left:0.02,right:0.02,top:0.04,bottom:0.04,header:0,footer:0}}});
 sheet.getColumn(1).width=1;
 for(let c=2;c<=5;c++)sheet.getColumn(c).width=8;
 for(let r=1;r<=73;r++){
  sheet.getRow(r).height=18;
  for(let c=2;c<=5;c++){
   const cell=sheet.getCell(r,c);cell.font={name:'Calibri',size:12,bold:true,color:{argb:navy}};
   cell.alignment={vertical:'middle'};cell.protection={locked:true};
  }
 }
 const merge=(range,value,{bold=true,fill=null,editable=false,align='left',format,border,size=12}={})=>{
  sheet.mergeCells(range);const cell=sheet.getCell(range.split(':')[0]);
  if(value!==undefined)cell.value=value;
  cell.font={name:'Calibri',size,bold,color:{argb:[navy,blue].includes(fill)?'FFFFFFFF':navy}};
  cell.alignment={vertical:'middle',horizontal:align,wrapText:true};
  if(fill)cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:fill}};
  cell.protection={locked:!editable};if(format)cell.numFmt=format;if(border)cell.border=border;return cell;
 };
 const full=(r,value,options={})=>merge(`B${r}:E${r}`,value,options);
 const companyName=String(company.nombre_comercial||company.razon_social||branchName);
 const logo=logoImage(company.logo_data);
 if(logo){
  const image=wb.addImage({buffer:logo.buffer,extension:logo.extension});
  sheet.addImage(image,{tl:{col:1+(256-logo.width)/128,row:1.15},ext:{width:logo.width,height:logo.height},editAs:'oneCell'});
 }else merge('B2:E5',companyName,{bold:true,align:'center',size:15});
 merge('B6:E7',companyName,{bold:true,align:'center',size:14});
 merge('B8:E9',branchName,{fill:pale,align:'center'});
 merge('B10:E11','REPORTE DE INVENTARIO',{bold:true,fill:navy,align:'center',size:15});
 full(13,'RESPONSABLE',{bold:true});merge('B14:E15',undefined,{editable:true,fill:input});
 merge('B17:C17','FECHA INICIO',{bold:true,fill:blue,align:'center',size:11});
 merge('D17:E17','FECHA FINAL',{bold:true,fill:blue,align:'center',size:11});
 merge('B18:C18',undefined,{editable:true,fill:pale,align:'center',format:'dd/mm/yyyy'});
 merge('D18:E18',undefined,{editable:true,fill:pale,align:'center',format:'dd/mm/yyyy'});
 full(20,'RESUMEN',{bold:true,fill:navy});sheet.getRow(20).height=23;
 const formula=(text,result=0)=>({formula:text,result});
 const line=(r,label,value,options={})=>{
  sheet.getRow(r).height=32;
  merge(`B${r}:C${r}`,label,{bold:options.bold,fill:options.fill||gray});
  return merge(`D${r}:E${r}`,value,{align:'right',format:showFinancials?money:'0',fill:gray,size:15,...options});
 };
 const source="'Conteo físico'",sourceTotal=rows.length+2,last=201+rows.length,total=last+1;
 // Supporting calculations stay outside the receipt's print area.
 sheet.getRow(200).values=[null,'CONTROL DEL RESUMEN'];
 sheet.getRow(201).values=[null,'Código','Producto','Stock sistema','Stock físico','Falta','Sobra',
  ...(showFinancials?['Contados','Sin costo']:['Contados'])];
 for(let i=0;i<rows.length;i++){
  const r=202+i,s=i+2;
  const links=[`${source}!A${s}`,`${source}!C${s}`,`${source}!D${s}`,
   `IF(${source}!E${s}="","",${source}!E${s})`,`${source}!F${s}`,`${source}!G${s}`];
  links.forEach((text,col)=>{sheet.getCell(r,col+2).value=formula(text,col<2?String(col?rows[i].nombre:rows[i].codigo_interno):col===2?Number(rows[i].stock):'');});
  sheet.getCell(`H${r}`).value=formula(`IF(E${r}="",0,1)`);
  if(showFinancials)sheet.getCell(`I${r}`).value=formula(`IF(AND(E${r}<>"",COUNT(${source}!J${s})=0),1,0)`);
 }
 for(const col of showFinancials?['F','G','H','I']:['F','G','H'])
  sheet.getCell(`${col}${total}`).value=formula(rows.length?`SUM(${col}202:${col}${last})`:'0');
 if(showFinancials){
  line(21,'Faltantes',formula(`${source}!H${sourceTotal}`),{fill:'FFFFECE5'});
  line(22,'Sobrantes',formula(`${source}!I${sourceTotal}`),{fill:'FFE6F5ED'});
  line(23,'Sobra cuaderno',0,{editable:true,fill:input});
  sheet.getCell('D23').dataValidation={type:'decimal',operator:'greaterThanOrEqual',formulae:[0],allowBlank:true,showErrorMessage:true,error:'Ingrese un importe no negativo.'};
  line(24,'Resultado',formula('D21-D22-D23'),{bold:true,fill:pale});
  line(25,'Valor de inventario',formula(`${source}!L${sourceTotal}`),{bold:true,fill:pale});
  merge('B26:E28','Falta / sobra: precio de venta.\nInventario: último costo.',{size:11});
  merge('B29:E31',formula(`IF(I${total}>0,"Valor parcial: revise costos.","")`,''),{size:11});
  if(rows.every(r=>r.costo_referencia!=null))for(let r=29;r<=31;r++)sheet.getRow(r).height=3;
 }else{
  line(21,'Unidades faltantes',formula(`F${total}`));line(22,'Unidades sobrantes',formula(`G${total}`));
  line(23,'Productos contados',formula(`H${total}`));
  for(let r=26;r<=31;r++)sheet.getRow(r).height=3;
 }
 full(33,'DESCUENTOS',{bold:true,fill:blue});sheet.getRow(33).height=23;
 merge('B34:C34','NOMBRE',{bold:true,fill:pale});merge('D34:E34',showFinancials?'IMPORTE':'OBSERVACIÓN',{bold:true,fill:pale,align:'right',size:11});
 for(let r=35;r<=38;r++){
  sheet.getRow(r).height=32;
  merge(`B${r}:C${r}`,undefined,{editable:true,fill:r%2?gray:null,size:11});
  merge(`D${r}:E${r}`,undefined,{editable:true,fill:r%2?gray:null,align:showFinancials?'right':'left',format:showFinancials?money:'@',size:showFinancials?15:11});
  if(showFinancials)sheet.getCell(`D${r}`).dataValidation={type:'decimal',operator:'greaterThanOrEqual',formulae:[0],allowBlank:true,showErrorMessage:true,error:'Ingrese un importe no negativo.'};
 }
 if(showFinancials)line(39,'TOTAL',formula('SUM(D35:D38)'),{bold:true,fill:navy});
 full(41,'CONCLUSIONES',{bold:true,fill:blue});sheet.getRow(41).height=23;
 for(let r=42;r<=48;r++){
  sheet.getRow(r).height=38;
  full(r,undefined,{editable:true,fill:r%2?gray:null,border:{bottom:{style:'hair',color:{argb:'FFD4DFEA'}}}});
 }
 for(const [r,role] of [[50,'TRABAJADOR 1'],[57,'TRABAJADOR 2'],[64,'RESPONSABLE']]){
  full(r,role,{bold:true,fill:navy,align:'center'});
  merge(`B${r+1}:E${r+3}`,undefined,{border:{bottom:{style:'thin',color:{argb:navy}}}});
  full(r+4,undefined,{editable:true,align:'center',fill:input});
  full(r+5,'DNI:',{editable:true});
 }
 merge('B71:E72','Papel 80 mm. Ajustar a una sola página.',{fill:pale,size:11});
 // Reduce whitespace before applying one-page scaling, keeping all seven
 // conclusion rows and all three complete signature blocks visible.
 for(const r of [12,16,19,32,40,49,56,63,70])sheet.getRow(r).height=2;
 const heights={2:7.5,3:7.5,4:7.5,5:7.5,6:10,7:10,8:9,9:9,10:10,11:10,
  13:15,14:12,15:12,17:15,18:18,20:18,21:26,22:26,23:26,24:26,25:26,
  26:10,27:10,28:10,33:18,34:15,35:26,36:26,37:26,38:26,39:26,41:18,71:11,72:11};
 for(const [r,height] of Object.entries(heights))sheet.getRow(Number(r)).height=height;
 for(let r=42;r<=48;r++){sheet.getRow(r).height=26;sheet.getCell(`B${r}`).font={name:'Calibri',size:11,bold:true,color:{argb:navy}};}
 for(const r of [50,57,64]){
  sheet.getRow(r).height=15;sheet.getCell(`B${r}`).font={name:'Calibri',size:11,bold:true,color:{argb:'FFFFFFFF'}};
  for(let line=1;line<=3;line++)sheet.getRow(r+line).height=7;
  sheet.getRow(r+4).height=16;sheet.getCell(`B${r+4}`).font={name:'Calibri',size:11,bold:true,color:{argb:navy}};
  sheet.getRow(r+5).height=14;sheet.getCell(`B${r+5}`).font={name:'Calibri',size:11,bold:true,color:{argb:navy}};
 }
 // ExcelJS prefixes column absolutes; include row absolutes so Excel retains
 // the print area instead of including the supporting calculations below it.
 sheet.pageSetup.printArea='B$2:E$72';
 await sheet.protect('eduxfac-conteo',{selectLockedCells:true,selectUnlockedCells:true});
 return sheet;
}
