(function(global){
  'use strict';
  const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function selected(container){
    return [...container.querySelectorAll('[data-user-branch-row]')].filter(row=>row.querySelector('input').checked).map(row=>({sucursal_id:row.dataset.userBranchRow,rol_id:Number(row.querySelector('select').value)}));
  }
  function render(container,{branches=[],roles=[],assignments,defaultBranchId}={}){
    if(!container)return;
    const previous=assignments??(container.dataset.ready==='true'?selected(container):null);
    const defaultRole=roles.find(role=>role.nombre==='Cajero / Vendedor')?.id??roles.find(role=>role.nombre!=='Administrador')?.id;
    const chosen=new Map((previous??[{sucursal_id:defaultBranchId,rol_id:defaultRole}]).map(a=>[String(a.sucursal_id),a.rol_id]));
    const visible=branches.filter(branch=>branch.activo!==false||chosen.has(String(branch.id)));
    container.innerHTML='<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px"><button type="button" class="btn secondary" data-branches-all>Seleccionar todas las activas</button><button type="button" class="btn secondary" data-branches-none>Quitar selección</button></div><div class="user-branch-list">'+visible.map(branch=>{
      const checked=chosen.has(String(branch.id)),savedRole=chosen.get(String(branch.id));
      const roleId=roles.some(role=>String(role.id)===String(savedRole))?savedRole:defaultRole;
      return '<div class="user-branch-row" data-user-branch-row="'+escape(branch.id)+'" data-inactive="'+(branch.activo===false)+'"><label><input type="checkbox" '+(checked?'checked ':'')+'><span>'+escape(branch.nombre)+(branch.activo===false?' · Inactiva':'')+'</span></label><select class="input" aria-label="Rol en '+escape(branch.nombre)+'" '+(checked?'':'disabled')+'><option value="" disabled>Selecciona un rol</option>'+roles.map(role=>'<option value="'+escape(role.id)+'" '+(String(role.id)===String(roleId)?'selected':'')+'>'+escape(role.nombre)+'</option>').join('')+'</select></div>';
    }).join('')+'</div><div class="muted" style="margin-top:8px">Usará el mismo usuario y contraseña en las sucursales marcadas. Usa un rol distinto de Administrador y el botón Permisos para elegir Compras y los demás módulos y acciones. Administrador da acceso completo.</div>';
    const sync=()=>container.querySelectorAll('[data-user-branch-row]').forEach(row=>{row.querySelector('select').disabled=!row.querySelector('input').checked;});
    container.querySelectorAll('input[type="checkbox"]').forEach(input=>input.addEventListener('change',sync));
    container.querySelector('[data-branches-all]').addEventListener('click',()=>{container.querySelectorAll('[data-user-branch-row]').forEach(row=>{if(row.dataset.inactive!=='true')row.querySelector('input').checked=true;});sync();});
    container.querySelector('[data-branches-none]').addEventListener('click',()=>{container.querySelectorAll('input[type="checkbox"]').forEach(input=>input.checked=false);sync();});
    container.dataset.ready='true';
  }
  function values(container){
    if(!container)throw Error('No se pudo cargar la selección de sucursales.');
    const assignments=selected(container);
    if(!assignments.length)throw Error('Selecciona al menos una sucursal.');
    if(assignments.some(a=>!Number.isSafeInteger(a.rol_id)||a.rol_id<=0))throw Error('Selecciona un rol válido para cada sucursal.');
    const inactive=[...container.querySelectorAll('[data-user-branch-row]')].find(row=>row.dataset.inactive==='true'&&row.querySelector('input').checked);
    if(inactive)throw Error('Hay una sucursal inactiva seleccionada. Reactívala o desmarca su acceso para guardar.');
    return assignments;
  }
  global.EduxfacUserBranches={render,values};
})(window);
