/* Ventas por vendedor: presentación sobre el reporte autorizado existente. */
(()=>{
 const el=id=>document.getElementById(id);
 const palette=['#2864ce','#16a3a5','#e88720','#9560ce','#de536f','#43975c','#64748b','#b1692e'];
 const safe=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const amount=value=>new Intl.NumberFormat('es-PE',{style:'currency',currency:'PEN'}).format(value);
 function model(rows){
  const data=rows.map((row,i)=>{const value=Number(row.ventas??0);if(!Number.isFinite(value))throw Error('El reporte contiene un importe inválido.');return {...row,value,color:palette[i%palette.length]};});
  const positive=data.reduce((sum,row)=>sum+Math.max(0,row.value),0);
  return {rows:data.map(row=>({...row,percent:positive?Math.max(0,row.value)*100/positive:0})),total:data.reduce((sum,row)=>sum+row.value,0),positive,negative:data.some(row=>row.value<0)};
 }
 function monthRange(year,month){
  year=Number(year);month=Number(month);
  if(!Number.isInteger(year)||year<2000||year>9999||!Number.isInteger(month)||month<1||month>12)throw Error('Selecciona un mes y año válidos.');
  const start=String(year)+'-'+String(month).padStart(2,'0')+'-01';
  return [start,start.slice(0,8)+String(new Date(Date.UTC(year,month,0)).getUTCDate()).padStart(2,'0')];
 }
 window.EDUXFACUsersChart={model,monthRange};
 const filters=document.querySelector('#reports .report-center-filter');
 if(!filters||!el('rcTable'))return;
 let sequence=0,loadedKey='';
 const period=document.createElement('div');period.id='usersSalesPeriod';period.className='users-sales-period';period.hidden=true;
 period.innerHTML='<label>Mes<select id="usersSalesMonth" class="input"><option value="">Rango de fechas</option>'+['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'].map((name,i)=>'<option value="'+(i+1)+'">'+name+'</option>').join('')+'</select></label><label>Año<input id="usersSalesYear" class="input" type="number" min="2000" max="9999" step="1" aria-label="Año del reporte por vendedor"></label>';
 filters.prepend(period);
 const box=document.createElement('section');box.id='usersSalesChart';box.className='users-sales-chart';box.hidden=true;box.setAttribute('aria-label','Distribución de ventas por vendedor');
 el('rcTable').parentElement.before(box);
 const key=()=>JSON.stringify(['repFrom','repTo','repBranch','repSearch'].map(id=>el(id).value).concat(window.reportScopeKey?.()||''));
 function syncPeriod(){const from=el('repFrom').value,to=el('repTo').value;el('usersSalesMonth').value='';el('usersSalesYear').value=from.slice(0,4)||new Intl.DateTimeFormat('en',{year:'numeric',timeZone:'America/Lima'}).format(new Date());if(/^\d{4}-\d{2}-01$/.test(from)){const range=monthRange(from.slice(0,4),from.slice(5,7));if(range[1]===to)el('usersSalesMonth').value=String(Number(from.slice(5,7)));}}
 function invalidate(){++sequence;loadedKey='';box.hidden=true;box.replaceChildren();if(reportCenterType==='users'){reportCenterData=null;rcSetKpis([]);rcSetHead(['Vendedor','Cantidad de ventas','Total vendido','Participación']);rcSetRows([],[()=>'',()=>'',()=>'',()=>'']);el('repStatus').textContent='Los filtros cambiaron. Pulsa Buscar para actualizar.';}}
 function draw(data){
  const result=model(data.rows||[]);let offset=0;
  const sectors=result.rows.map(row=>{const percent=row.percent;const svg=percent?'<circle cx="60" cy="60" r="45" pathLength="100" fill="none" stroke="'+row.color+'" stroke-width="25" stroke-dasharray="'+percent+' '+(100-percent)+'" stroke-dashoffset="'+(-offset)+'" transform="rotate(-90 60 60)"><title>'+safe(row.usuario)+': '+safe(amount(row.value))+' · '+percent.toFixed(1)+'%</title></circle>':'';offset+=percent;return svg;}).join('');
  box.innerHTML='<div class="users-sales-heading"><h4>Participación por vendedor</h4><p>'+safe(el('repFrom').value)+' al '+safe(el('repTo').value)+' · '+safe(el('repBranch').selectedOptions[0]?.textContent||'Sucursales autorizadas')+'</p></div>'+(result.positive?'<div class="users-sales-visual"><div class="users-sales-donut"><svg viewBox="0 0 120 120" role="img" aria-label="Participación en el monto vendido. El detalle de cada vendedor está en la tabla."><circle cx="60" cy="60" r="45" fill="none" stroke="#eaf0f7" stroke-width="25"/>'+sectors+'</svg><div><small>Total vendido</small><strong>'+safe(amount(result.total))+'</strong></div></div><ul class="users-sales-legend">'+result.rows.map(row=>'<li><i style="background:'+row.color+'" aria-hidden="true"></i><span>'+safe(row.usuario)+'</span><b>'+row.percent.toLocaleString('es-PE',{maximumFractionDigits:1})+'%</b></li>').join('')+'</ul></div>':'<p class="users-sales-empty">No hay ventas positivas para graficar en este periodo.</p>')+(result.negative?'<p class="users-sales-note">El gráfico y la participación representan los importes positivos. El total y la tabla incluyen los importes negativos.</p>':'');
  box.hidden=false;
  const cost=Object.hasOwn(data.summary||{},'costo')||result.rows.some(r=>Object.hasOwn(r,'costo'));
  const profit=Object.hasOwn(data.summary||{},'utilidad');
  rcSetHead(['Vendedor','Cantidad de ventas','Unidades','Total vendido','Participación',...(cost?['Costo']:[]),...(profit?['Utilidad']:[]),'Ticket promedio']);
  rcSetRows(result.rows,[r=>'<span class="users-sales-seller"><i style="background:'+r.color+'" aria-hidden="true"></i><b>'+safe(r.usuario)+'</b></span>',r=>rcNum(r.tickets),r=>rcNum(r.unidades,3),r=>'<b>'+rcMoney(r.value)+'</b>',r=>r.value<0?'—':rcNum(r.percent,1)+'%',...(cost?[r=>rcMoney(r.costo)]:[]),...(profit?[r=>rcMoney(r.utilidad)]:[]),r=>rcMoney(r.ticket_promedio)]);
 }
 const originalUi=updateReportCenterUi;
 updateReportCenterUi=function(){++sequence;loadedKey='';originalUi();period.hidden=reportCenterType!=='users';box.hidden=true;box.replaceChildren();if(reportCenterType==='users'){syncPeriod();el('repExtraLabel').firstChild.textContent='Buscar vendedor';el('repSearch').placeholder='Nombre o usuario del vendedor';}else{el('repExtraLabel').firstChild.textContent='Buscar';el('repSearch').placeholder='Producto, cliente, comprobante...';}};
 const originalRender=renderReportCenter;
 renderReportCenter=function(data){originalRender(data);if(reportCenterType==='users')draw(data);else box.hidden=true;};
 const originalLoad=loadReportCenter;
 loadReportCenter=async function(...args){if(reportCenterType!=='users'){++sequence;return originalLoad(...args);}invalidate();const request=sequence;try{reportBranchOptions();const signature=key(),from=el('repFrom').value,to=el('repTo').value;if(!from||!to||from>to)throw Error('Selecciona un rango de fechas válido.');if(!el('repBranch').value&&!state.reportGlobal)throw Error('No tienes sucursales autorizadas para este reporte.');const q=new URLSearchParams({desde:from,hasta:to,q:el('repSearch').value.trim()});if(el('repBranch').value)q.set('sucursal_id',el('repBranch').value);window.reportScopeQuery?.(q);el('repStatus').textContent='Consultando ventas por vendedor…';const data=await api('/api/reports/center/users?'+q);if(request!==sequence||reportCenterType!=='users'||signature!==key())return;model(data.rows||[]);renderReportCenter(data);reportCenterData=data;loadedKey=signature;}catch(error){if(request===sequence&&reportCenterType==='users'){el('repStatus').textContent=error.message;reportCenterData=null;box.hidden=true;}}};
 for(const id of ['repFrom','repTo','repSearch'])el(id).addEventListener('input',()=>{if(reportCenterType==='users'){invalidate();syncPeriod();}});
 for(const id of ['usersSalesMonth','usersSalesYear'])el(id).addEventListener('change',()=>{if(!el('usersSalesMonth').value){invalidate();return;}try{const range=monthRange(el('usersSalesYear').value,el('usersSalesMonth').value);[el('repFrom').value,el('repTo').value]=range;invalidate();}catch(error){invalidate();el('repStatus').textContent=error.message;}});
 for(const name of ['exportReportCenter','exportReportCenterPdf']){const original=window[name];window[name]=async function(...args){if(reportCenterType==='users'&&(!reportCenterData||loadedKey!==key())){el('repExportStatus').textContent='Pulsa Buscar para actualizar el reporte antes de exportar.';return;}return original(...args);};}
})();
