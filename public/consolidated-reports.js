/* Company reporting is a read-only selection independent from the operating branch. */
(()=>{
 const el=id=>document.getElementById(id);
 let selected=[],loaded='',request=0;
 const scopeIds=()=>selected.filter(id=>(state.reportBranches||state.branches||[]).some(b=>b.id===id));
 window.reportScopeKey=()=>scopeIds().slice().sort().join(',');
 window.reportScopeQuery=q=>{q.delete('sucursales');q.delete('sucursal_id');const ids=scopeIds();if(ids.length)q.set('sucursales',ids.join(','));else if(el('repBranch')?.value)q.set('sucursal_id',el('repBranch').value);return q;};
 window.reportScopeBody=()=>({report_scope:true,...Object.fromEntries(window.reportScopeQuery(new URLSearchParams()))});
 const safe=v=>esc(String(v??''));
 const range=(preset,date=new Date())=>{
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Lima',year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
  if(preset==='month')return [today.slice(0,7)+'-01',today];
  if(preset==='yesterday'){const d=new Date(today+'T12:00:00Z');d.setUTCDate(d.getUTCDate()-1);const day=d.toISOString().slice(0,10);return [day,day];}
  return [today,today];
 };
 window.EDUXFACReportPeriod={range};
 const filters=document.querySelector('#reports .report-center-filter');if(!filters)return;
 const tools=document.createElement('div');tools.className='company-report-tools';
 tools.innerHTML='<div class="company-period" role="group" aria-label="Periodo del reporte"><button type="button" class="btn secondary" data-period="today">Hoy</button><button type="button" class="btn secondary" data-period="yesterday">Ayer</button><button type="button" class="btn secondary" data-period="month">Este mes</button><span>O elige un rango de fechas</span></div><div id="companyScopeTools" hidden><button type="button" class="btn primary" id="companyAll">Ver toda la empresa</button><button type="button" class="btn secondary" id="companyChoose">Seleccionar varias sucursales</button></div><fieldset id="companyBranches" hidden><legend>Sucursales del reporte</legend><div id="companyBranchChoices"></div><p class="muted">Marca los locales que quieres comparar y pulsa Buscar.</p></fieldset><p id="companyScopeLabel" role="status"></p>';
 filters.before(tools);
 const chart=document.createElement('section');chart.id='companyComparison';chart.hidden=true;chart.setAttribute('aria-label','Comparación de ventas por sucursal');el('rcTable').parentElement.before(chart);
 const key=()=>JSON.stringify([reportCenterType,el('repFrom').value,el('repTo').value,el('repBranch').value,window.reportScopeKey(),el('repSearch').value]);
 function scopeLabel(){const branches=state.reportBranches||state.branches||[],ids=scopeIds();return ids.length?branches.filter(b=>ids.includes(b.id)).map(b=>b.nombre).join(', '):el('repBranch').selectedOptions[0]?.textContent||'Sucursal autorizada';}
 function sync(){
  const admin=state.reportGlobal===true;el('companyScopeTools').hidden=!admin;
  if(!admin){selected=[];el('companyBranches').hidden=true;}
  const branches=state.reportBranches||state.branches||[];
  const signature=JSON.stringify(branches.map(b=>[b.id,b.nombre]));
  if(el('companyBranchChoices').dataset.signature!==signature){
   el('companyBranchChoices').innerHTML=branches.map(b=>'<label><input type="checkbox" value="'+safe(b.id)+'" '+(selected.includes(b.id)?'checked':'')+'> '+safe(b.nombre)+(b.activo===false?' (Inactiva · historial)':'')+'</label>').join('');el('companyBranchChoices').dataset.signature=signature;
  }
  el('companyScopeLabel').textContent='Consultando: '+scopeLabel();
  const management=document.querySelector('[data-report-type="management"]');if(management)management.hidden=!admin;
 }
 function invalidate(){++request;loaded='';reportCenterData=null;chart.hidden=true;rcSetKpis([]);el('salesProductDetail')?.classList.add('hidden');el('repSalesRows').innerHTML='<tr><td colspan="20" class="muted">Los filtros cambiaron. Pulsa Buscar.</td></tr>';el('repStatus').textContent='Los filtros cambiaron. Pulsa Buscar para actualizar.';sync();}
 tools.addEventListener('click',event=>{
  const preset=event.target.closest('[data-period]');if(preset){[el('repFrom').value,el('repTo').value]=range(preset.dataset.period);for(const id of ['repFrom','repTo'])el(id).dispatchEvent(new Event('input',{bubbles:true}));invalidate();return;}
  if(event.target.closest('#companyAll')){selected=[];el('companyBranches').hidden=true;reportBranchOptions();el('repBranch').value='';reportCenterType='management';updateReportCenterUi();invalidate();loadReportCenter();}
  if(event.target.closest('#companyChoose')){reportBranchOptions();el('companyBranches').hidden=!el('companyBranches').hidden;if(!el('companyBranches').hidden&&!selected.length){selected=(state.reportBranches||state.branches||[]).map(b=>b.id);el('repBranch').value='';for(const c of el('companyBranchChoices').querySelectorAll('input'))c.checked=true;}invalidate();}
 });
 el('companyBranchChoices').addEventListener('change',()=>{selected=[...el('companyBranchChoices').querySelectorAll('input:checked')].map(c=>c.value);el('repBranch').value='';invalidate();});
 el('repBranch').addEventListener('change',()=>{selected=[];el('companyBranches').hidden=true;invalidate();});
 for(const id of ['repFrom','repTo','repSearch','repSeller'])el(id)?.addEventListener('input',invalidate);
 el('repClear').addEventListener('click',()=>{selected=[];el('companyBranches').hidden=true;invalidate();});
 const options=reportBranchOptions;reportBranchOptions=function(...args){options(...args);sync();};
 const ui=updateReportCenterUi;updateReportCenterUi=function(...args){ui(...args);el('repSearch').disabled=reportCenterType==='management';sync();};
 const payload=reportCenterPayload;reportCenterPayload=function(){const data=payload();data.kpis.push(['Periodo',el('repFrom').value+' al '+el('repTo').value],['Sucursales',scopeLabel()]);return data;};
 function renderManagement(data){
  const rows=data.rows||[],summary=data.summary||{},cols=[r=>'<b>'+safe(r.sucursal)+'</b>',r=>rcMoney(r.ventas),r=>rcNum(r.tickets),r=>rcNum(r.unidades,3),r=>rcMoney(r.costo),r=>rcMoney(r.utilidad),r=>rcMoney(r.compras),r=>'<button type="button" class="btn secondary" data-company-drill="'+safe(r.sucursal_id)+'">Ver ventas</button>'];
  rcSetKpis([['Venta total',rcMoney(summary.ventas)],['N.º de ventas',rcNum(summary.tickets)],['Costo',rcMoney(summary.costo)],['Utilidad bruta',rcMoney(summary.utilidad)],['Compras',rcMoney(summary.compras)]]);
  rcSetHead(['Sucursal','Ventas','N.º de ventas','Unidades','Costo','Utilidad bruta','Compras','Detalle']);rcSetRows(rows,cols);
  if(Array.isArray(data.expenses)){
   const headers=['Gastos','Pagados','Pendientes','Resultado después de gastos'];
   headers.forEach(label=>{const th=document.createElement('th');th.textContent=label;const tr=el('rcHead').querySelector('tr');tr.insertBefore(th,tr.lastElementChild);});
   if(rows.length)[...el('repSalesRows').rows].forEach((tr,i)=>{for(const key of ['gastos','gastos_pagados','gastos_pendientes','utilidad_despues_gastos']){const td=tr.insertCell(tr.cells.length-1);td.textContent=rcMoney(rows[i][key]);if(key==='utilidad_despues_gastos'){td.style.color=Number(rows[i][key])<0?'#b42335':'#087647';td.style.fontWeight='800';}}});
  }
  const total=document.createElement('tr');total.className='company-total';total.innerHTML=['Total empresa / selección',rcMoney(summary.ventas),rcNum(summary.tickets),rcNum(summary.unidades,3),rcMoney(summary.costo),rcMoney(summary.utilidad),rcMoney(summary.compras),''].map(x=>'<td><b>'+safe(x)+'</b></td>').join('');el('repSalesRows').append(total);
  if(Array.isArray(data.expenses))for(const key of ['gastos','gastos_pagados','gastos_pendientes','utilidad_despues_gastos']){const td=total.insertCell(total.cells.length-1);td.textContent=rcMoney(summary[key]);td.style.fontWeight='800';}
  const max=Math.max(0,...rows.map(r=>Number(r.ventas)||0));
  chart.innerHTML='<h4>Ventas por sucursal</h4><p>'+safe(scopeLabel())+' · '+safe(el('repFrom').value)+' al '+safe(el('repTo').value)+'</p><div class="company-bars">'+rows.map(r=>'<div><span>'+safe(r.sucursal)+'</span><meter min="0" max="'+(max||1)+'" value="'+Math.max(0,Number(r.ventas)||0)+'" aria-label="Ventas de '+safe(r.sucursal)+'"></meter><b>'+safe(rcMoney(r.ventas))+'</b></div>').join('')+'</div>';chart.hidden=false;
 }
 const render=renderReportCenter;renderReportCenter=function(data){render(data);if(reportCenterType==='management')renderManagement(data);else{
  chart.hidden=true;
  // Every independent catalog retains its branch label, even when product codes repeat.
  if(['sales','purchases','expiry','top-products','low-products'].includes(reportCenterType)){
   const head=document.createElement('th');head.textContent='Sucursal';el('rcHead').querySelector('tr').prepend(head);
   if(data.rows?.length)[...el('repSalesRows').rows].forEach((row,i)=>{const cell=row.insertCell(0);cell.textContent=data.rows[i]?.sucursal||'';});
  }
 }};
 el('repSalesRows').addEventListener('click',event=>{const b=event.target.closest('[data-company-drill]');if(!b)return;selected=[];el('companyBranches').hidden=true;reportBranchOptions();el('repBranch').value=b.dataset.companyDrill;reportCenterType='sales';el('repSearch').value='';el('repSeller').value='';updateReportCenterUi();invalidate();loadReportCenter();});
 const load=loadReportCenter;loadReportCenter=async function(...args){
  sync();const signature=key(),current=++request;loaded='';
  if(!el('companyBranches').hidden&&!scopeIds().length){invalidate();el('repStatus').textContent='Selecciona al menos una sucursal.';return;}
  try{await load(...args);if(current!==request||signature!==key()){if(current===request)invalidate();return;}if(reportCenterData){loaded=signature;el('companyScopeLabel').textContent='Resultado: '+scopeLabel();}}
  catch(error){if(current===request)el('repStatus').textContent=error.message;reportCenterData=null;}
 };
 for(const name of ['exportReportCenter','exportReportCenterPdf']){const original=window[name];window[name]=async function(...args){if(!reportCenterData||loaded!==key()){el('repExportStatus').textContent='Pulsa Buscar para actualizar el reporte antes de exportar.';return;}return original(...args);};}
 sync();
})();
