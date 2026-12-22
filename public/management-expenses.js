/* Monthly operating expenses are independent of cash movements. */
(()=>{
 const $=id=>document.getElementById(id),panel=document.createElement('section');panel.id='managementExpenses';panel.hidden=true;
 panel.innerHTML='<div class="top"><div><h3>Gastos y resultado del local</h3><span id="expensePeriod" class="muted"></span></div><button type="button" class="btn primary" id="expenseAdd">+ Agregar gasto</button></div><div class="expense-kpis"><div class="expense-kpi"><small>UTILIDAD BRUTA</small><strong id="expenseGross"></strong></div><div class="expense-kpi expense-total"><small>GASTOS DEL MES / PERIODO</small><strong id="expenseTotal"></strong></div><div id="expenseResultCard" class="expense-kpi expense-result"><small>RESULTADO DESPUÉS DE GASTOS</small><strong id="expenseResult"></strong></div></div><p class="expense-note">Resultado al cubrir todos los gastos registrados, incluidos los pendientes. Se incluyen los gastos mensuales completos de los meses del filtro, sin prorratear por días.</p><div class="expense-payment-summary"><span class="expense-paid" id="expensePaid"></span><span class="expense-pending" id="expensePending"></span><progress id="expenseProgress" max="100" value="0" aria-label="Porcentaje de gastos pagados"></progress><b id="expensePercent"></b></div><div class="card"><h3>Detalle de gastos del mes</h3><div style="overflow:auto"><table><thead><tr><th>Mes / sucursal</th><th>Concepto</th><th>Monto</th><th>Pagado</th><th>Fecha de pago</th><th>Acciones</th></tr></thead><tbody id="expenseRows"></tbody></table></div><p class="expense-note">Marca Pagado y registra la fecha para llevar el control. Este registro no genera movimientos en Caja.</p></div><p id="expenseStatus" class="status" role="status"></p>';
 $('repSalesRows').closest('.card').before(panel);
 const modal=document.createElement('div');modal.id='expenseModal';modal.hidden=true;
 modal.innerHTML='<form id="expenseForm" role="dialog" aria-modal="true" aria-labelledby="expenseFormTitle"><div class="top"><h3 id="expenseFormTitle">Agregar gasto</h3><button id="expenseClose" class="btn secondary" type="button">Cerrar</button></div><label>Sucursal<select id="expenseBranch" class="input" required></select></label><div class="expense-fields"><label>Mes del gasto<input id="expenseMonth" class="input" type="month" min="2000-01" max="2100-12" required></label><label>Monto (S/)<input id="expenseAmount" class="input" type="number" min="0.01" max="999999999.99" step="0.01" required></label></div><label>Concepto<input id="expenseConcept" class="input" list="expenseConcepts" maxlength="120" required placeholder="Alquiler, Personal 1, agua…"></label><datalist id="expenseConcepts"><option value="Alquiler del local"><option value="Personal 1"><option value="Personal 2"><option value="Personal 3"><option value="Agua"><option value="Luz"><option value="Químico farmacéutico"><option value="Internet"><option value="Otros"></datalist><label class="expense-check"><input type="checkbox" id="expenseIsPaid"> Pagado</label><label id="expenseDateLabel" hidden>Fecha de pago<input id="expenseDate" class="input" type="date" min="2000-01-01" max="2100-12-31"></label><label>Observaciones (opcional)<textarea id="expenseNotes" class="input" maxlength="500" rows="2"></textarea></label><p id="expenseFormStatus" class="status" role="status"></p><button type="submit" id="expenseSave" class="btn primary">Guardar gasto</button></form>';
 document.body.append(modal);
 let rows=[],context=null,editing=null,createId=null,saving=false,previousFocus=null;
 const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Lima',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const key=()=>JSON.stringify([state.token,state.branchId,reportCenterType,salesReportFilterKey()]);
 const isCurrent=()=>context&&context===key()&&reportCenterType==='management';
 function clear(){panel.hidden=true;modal.hidden=true;context=null;rows=[];}
 function current(){if(!isCurrent()){clear();throw Error('Los filtros cambiaron. Pulsa Buscar antes de modificar gastos.');}}
 function close(){if(saving)return;modal.hidden=true;previousFocus?.focus?.();}
 function dateFields(){const checked=$('expenseIsPaid').checked;$('expenseDateLabel').hidden=!checked;$('expenseDate').required=checked;if(checked&&!$('expenseDate').value)$('expenseDate').value=today();}
 function open(row=null){
  try{current();}catch(e){showAppNotice(e.message);return;}
  previousFocus=document.activeElement;editing=row;createId=row?.id||crypto.randomUUID();
  const branches=state.branches.filter(b=>b.rol==='Administrador');
  $('expenseBranch').innerHTML=branches.map(b=>'<option value="'+esc(b.id)+'">'+esc(b.nombre)+'</option>').join('');
  $('expenseBranch').value=row?.sucursal_id||$('repBranch').value||state.branchId;$('expenseBranch').disabled=!!row;
  $('expenseMonth').value=row?.mes?.slice(0,7)||$('repFrom').value.slice(0,7)||today().slice(0,7);
  $('expenseAmount').value=row?.monto??'';$('expenseConcept').value=row?.concepto||'';$('expenseNotes').value=row?.observaciones||'';
  $('expenseIsPaid').checked=!!row?.pagado;$('expenseDate').value=row?.fecha_pago||'';dateFields();
  $('expenseFormTitle').textContent=row?'Editar gasto':'Agregar gasto';$('expenseFormStatus').textContent='';modal.hidden=false;$('expenseConcept').focus();
 }
 function render(data){
  if(reportCenterType!=='management'||!Array.isArray(data?.expenses)){clear();return;}
  rows=data.expenses;context=key();panel.hidden=false;
  const s=data.summary||{},total=Number(s.gastos||0),paid=Number(s.gastos_pagados||0),pct=total?Math.round(paid/total*100):0;
  $('expenseGross').textContent=money(s.utilidad||0);$('expenseTotal').textContent=money(total);$('expenseResult').textContent=money(s.utilidad_despues_gastos||0);
  $('expenseResultCard').classList.toggle('expense-loss',Number(s.utilidad_despues_gastos)<0);
  $('expensePaid').textContent='Pagado: '+money(paid);$('expensePending').textContent='Pendiente: '+money(s.gastos_pendientes||0);$('expenseProgress').value=pct;$('expensePercent').textContent=pct+'%';
  $('expensePeriod').textContent=$('repFrom').value.slice(0,7)+' a '+$('repTo').value.slice(0,7)+' · '+($('repBranch').selectedOptions[0]?.textContent||'Sucursales seleccionadas');
  $('expenseRows').innerHTML=rows.map(r=>'<tr class="'+(r.pagado?'':'expense-unpaid')+'"><td>'+esc(r.mes.slice(0,7))+'<br><small>'+esc(r.sucursal)+'</small></td><td><b>'+esc(r.concepto)+'</b>'+(r.observaciones?'<br><small>'+esc(r.observaciones)+'</small>':'')+'</td><td><b>'+money(r.monto)+'</b></td><td><label class="'+(r.pagado?'expense-paid':'expense-pending')+'"><input type="checkbox" data-expense-pay="'+esc(r.id)+'" '+(r.pagado?'checked':'')+' aria-label="Marcar pagado: '+esc(r.concepto)+'">'+(r.pagado?'Pagado':'Pendiente')+'</label></td><td><input class="input" type="date" data-expense-date="'+esc(r.id)+'" value="'+esc(r.fecha_pago||'')+'" min="2000-01-01" max="2100-12-31" '+(!r.pagado?'disabled':'')+' aria-label="Fecha de pago: '+esc(r.concepto)+'"></td><td><div class="expense-actions"><button class="btn secondary" type="button" data-expense-edit="'+esc(r.id)+'">Editar</button><button class="btn danger" type="button" data-expense-remove="'+esc(r.id)+'">Anular</button></div></td></tr>').join('')||'<tr><td colspan="6" class="muted">Todavía no hay gastos registrados para estos meses. Agrega alquiler, personal, servicios y otros gastos de la sucursal.</td></tr>';
 }
 async function payment(row,checked,date){
  const snapshot=context;current();if(!checked&&!await showAppConfirm('¿Volver a marcar como pendiente el gasto '+row.concepto+'?'))return render(reportCenterData);
  current();const tr=$('expenseRows').querySelector('[data-expense-pay="'+row.id+'"]').closest('tr');tr.querySelectorAll('input,button').forEach(e=>e.disabled=true);
  try{await api('/api/management-expenses/'+row.id+'/payment',{method:'PATCH',body:JSON.stringify({sucursal_id:row.sucursal_id,version:row.version,pagado:checked,fecha_pago:checked?date:null})});if(context===snapshot&&isCurrent())await loadReportCenter();}
  catch(e){if(context===snapshot&&isCurrent()){render(reportCenterData);$('expenseStatus').textContent=e.message;}}
 }
 $('expenseRows').addEventListener('change',e=>{const id=e.target.dataset.expensePay||e.target.dataset.expenseDate;if(!id)return;const row=rows.find(r=>r.id===id);if(!row)return;payment(row,e.target.dataset.expensePay?e.target.checked:true,e.target.dataset.expenseDate?e.target.value:row.fecha_pago||today()).catch(err=>$('expenseStatus').textContent=err.message);});
 $('expenseRows').addEventListener('click',async e=>{
  const edit=e.target.closest('[data-expense-edit]'),remove=e.target.closest('[data-expense-remove]');if(edit)return open(rows.find(r=>r.id===edit.dataset.expenseEdit));if(!remove)return;
  const row=rows.find(r=>r.id===remove.dataset.expenseRemove),snapshot=context;if(!row)return;
  try{current();if(!await showAppConfirm('¿Anular el gasto '+row.concepto+' de '+money(row.monto)+'? Dejará de descontarse del resultado.'))return;current();remove.disabled=true;await api('/api/management-expenses/'+row.id,{method:'DELETE',body:JSON.stringify({sucursal_id:row.sucursal_id,version:row.version})});if(context===snapshot&&isCurrent())await loadReportCenter();}catch(err){if(context===snapshot)$('expenseStatus').textContent=err.message;}finally{if(remove.isConnected)remove.disabled=false;}
 });
 $('expenseAdd').onclick=()=>open();$('expenseClose').onclick=close;$('expenseIsPaid').onchange=dateFields;
 modal.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();close();}if(e.key==='Tab'){const elements=[...$('expenseForm').querySelectorAll('button,input,select,textarea')].filter(x=>!x.disabled&&x.getClientRects().length);if(e.shiftKey&&document.activeElement===elements[0]){e.preventDefault();elements.at(-1).focus();}else if(!e.shiftKey&&document.activeElement===elements.at(-1)){e.preventDefault();elements[0].focus();}}});
 $('expenseForm').onsubmit=async e=>{
  e.preventDefault();if(saving)return;const snapshot=context;
  try{current();saving=true;$('expenseSave').disabled=true;
   const body={id:createId,sucursal_id:$('expenseBranch').value,mes:$('expenseMonth').value,concepto:$('expenseConcept').value.trim(),monto:$('expenseAmount').value,pagado:$('expenseIsPaid').checked,fecha_pago:$('expenseIsPaid').checked?$('expenseDate').value:null,observaciones:$('expenseNotes').value,...(editing?{version:editing.version}:{})};
   await api('/api/management-expenses'+(editing?'/'+editing.id:''),{method:editing?'PUT':'POST',body:JSON.stringify(body)});
   if(context===snapshot&&isCurrent()){modal.hidden=true;await loadReportCenter();$('expenseStatus').textContent='Gasto guardado. El resultado incluye todos los gastos registrados del mes.';}
  }catch(err){if(context===snapshot)$('expenseFormStatus').textContent=err.message;}finally{saving=false;$('expenseSave').disabled=false;}
 };
 for(const id of ['repFrom','repTo','repBranch'])$(id).addEventListener('change',clear);
 window.addEventListener('eduxfac-permissions-changed',()=>{
  const permission=state.permissions?.reports;
  if(!isCurrent()||!permission?.ver||!permission.crear||!permission.editar)clear();
 });
 window.managementExpenses={render,clear};
})();
