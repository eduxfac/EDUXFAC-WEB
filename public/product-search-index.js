(function(root){
 'use strict';
 const lower=value=>String(value||'').toLowerCase();
 root.createProductSearchIndex=function({api,getContext,onReady=()=>{},now=()=>Date.now(),ttl=60000}){
  let contextKey=null,generation=0;
  const entries=new Map(),pending=new Map(),enriching=new Map();
  function invalidate(){
   generation++;entries.clear();
   for(const task of pending.values())task.controller.abort();
   for(const task of enriching.values())task.controller.abort();
   pending.clear();enriching.clear();
  }
  function context(){
   const value=getContext(),key=JSON.stringify([value.token,value.branch]);
   if(key!==contextKey){invalidate();contextKey=key;}
   return value;
  }
  function allowed(scope,c){return !!c.token&&!!c.branch&&c[scope]===true;}
  function enrichFinancials(scope,entry,c,current,access){
   if(scope!=='sales'||enriching.has(scope))return;
   const controller=new AbortController(),task={controller};
   const valid=()=>current()&&entries.get(scope)===entry&&!controller.signal.aborted&&now()-entry.fetchedAt<ttl;
   task.promise=Promise.resolve().then(async()=>{
    const byId=new Map(entry.rows.map(p=>[p.id,p])),cursors=new Set();let after=null;
    try{
     do{
      const page=await api('/api/products/search-profit?sucursal_id='+encodeURIComponent(c.branch)+'&limit=200'+(after?'&after='+encodeURIComponent(after):''),{signal:controller.signal});
      if(!valid())return;
      if(!Array.isArray(page?.rows))throw Error('Invalid profit page');
      const view=page.financial_view||'profit';
      if(!['cost','profit','both'].includes(view))throw Error('Invalid financial view');
      const dropCost=access.cost&&!['cost','both'].includes(view),dropProfit=access.profit&&!['profit','both'].includes(view);
      if(dropCost)access.cost=false;if(dropProfit)access.profit=false;
      if(dropCost||dropProfit)for(const row of entry.rows){if(dropCost)delete row.costo_compra;if(dropProfit)delete row.ganancia_porcentaje;}
      for(const p of page.rows){
       const row=byId.get(p?.id);if(!row)continue;
       if(access.cost){
        const value=p.costo_compra;
        if(value!=null&&value!==''&&Number.isFinite(Number(value)))row.costo_compra=Number(value);
        else delete row.costo_compra;
       }
       if(access.profit){
        const value=p.ganancia_porcentaje;
        if(value===null)row.ganancia_porcentaje=null;
        else if(value!=null&&value!==''&&Number.isFinite(Number(value)))row.ganancia_porcentaje=Number(value);
       }
      }
      after=page.next_cursor||null;
      if(after){if(cursors.has(after))throw Error('Repeated profit cursor');cursors.add(after);}
      onReady(scope);
     }while(after&&valid());
    }catch(error){
     if(valid()&&[401,403].includes(error.status)){
      for(const row of entry.rows){delete row.ganancia_porcentaje;delete row.costo_compra;}
      access.cost=false;access.profit=false;
      if(error.status===401)entries.delete(scope);
      onReady(scope);
     }
     // Financial enrichment is optional; failures keep the base catalog usable.
    }finally{if(enriching.get(scope)===task)enriching.delete(scope);}
   });
   enriching.set(scope,task);
  }
  async function ensure(scope,{force=false}={}){
   const c=context();
   if(!allowed(scope,c)){entries.delete(scope);return false;}
   if(pending.has(scope))return pending.get(scope).promise;
   const old=entries.get(scope);
   if(!force&&old&&now()-old.fetchedAt<ttl)return true;
   enriching.get(scope)?.controller.abort();enriching.delete(scope);
   const version=generation,key=contextKey,controller=new AbortController();
   const current=()=>{context();return version===generation&&key===contextKey&&allowed(scope,getContext());};
   const task={controller};
   // Start on the next microtask so the pending entry always exists first.
   task.promise=Promise.resolve().then(async()=>{
    const rows=[],seen=new Set(),cursors=new Set();let after=null,profitAllowed=true,costAllowed=true;
    try{
     do{
      const url=(scope==='admin'?'/api/admin/products/search-index':'/api/products/search-index')+'?sucursal_id='+encodeURIComponent(c.branch)+'&limit=1000'+(after?'&after='+encodeURIComponent(after):'');
      const page=await api(url,{signal:controller.signal});
      if(!current()||controller.signal.aborted)return false;
      if(!Array.isArray(page?.rows))throw Error('Invalid search index');
      profitAllowed=profitAllowed&&page.can_preload_profit===true;
      costAllowed=costAllowed&&page.can_preload_cost===true;
      for(const p of page.rows){
       if(!p?.id||seen.has(p.id))throw Error('Invalid search index page');
       seen.add(p.id);
       // Explicit allowlist: identity, stock, sale price and expiry; no cost/profit.
       const row={id:p.id,nombre:String(p.nombre||''),codigo_interno:String(p.codigo_interno||''),codigo_barras:String(p.codigo_barras||''),codigo_anterior:String(p.codigo_anterior||''),principio_activo:String(p.principio_activo||''),activo:p.activo===true};
       row.laboratorio=String(p.laboratorio||'');
       if(p.stock!=null&&p.stock!==''&&Number.isFinite(Number(p.stock)))row.stock=Number(p.stock);
       if(p.precio!=null&&p.precio!==''&&Number.isFinite(Number(p.precio))&&Number(p.precio)>=0)row.precio=Number(p.precio);
       if(p.fecha_vencimiento===null)row.fecha_vencimiento=null;
       else if(typeof p.fecha_vencimiento==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(p.fecha_vencimiento)){
        const date=new Date(p.fecha_vencimiento+'T00:00:00Z');
        if(Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===p.fecha_vencimiento)row.fecha_vencimiento=p.fecha_vencimiento;
       }
       row.fields=[row.nombre,row.codigo_interno,row.codigo_barras,...(scope==='sales'?[row.codigo_anterior,row.principio_activo]:[])].map(lower);
       rows.push(row);
      }
      after=page.next_cursor||null;
      if(after){if(cursors.has(after))throw Error('Repeated search cursor');cursors.add(after);}
     }while(after);
     if(!current())return false;
     rows.sort((a,b)=>a.nombre.localeCompare(b.nombre,'es')||a.id.localeCompare(b.id));
     const entry={rows,fetchedAt:now(),access:{profit:profitAllowed,cost:costAllowed}};entries.set(scope,entry);onReady(scope);
     if(profitAllowed||costAllowed)enrichFinancials(scope,entry,c,current,entry.access);
     return true;
    }catch(error){
     if(current()&&(error.status===401||error.status===403))entries.delete(scope);
     return false; // Existing remote search remains available on load failure.
    }finally{if(pending.get(scope)===task)pending.delete(scope);}
   });
   pending.set(scope,task);return task.promise;
  }
  function search(scope,term,limit=30){
   const c=context();if(!allowed(scope,c)){entries.delete(scope);return null;}
   const entry=entries.get(scope),q=lower(String(term||'').trim());
   // These characters have SQL pattern semantics; defer them to the server.
   if(!entry||now()-entry.fetchedAt>=ttl||(!q&&scope!=='sales')||/[%_\\]/.test(q))return null;
   const buckets=[[],[],[],[]];let total=0;
   for(const row of entry.rows){
    if(q&&!row.fields.some(value=>value.includes(q)))continue;
    const priority=scope==='sales'&&q?[row.codigo_interno,row.codigo_barras,row.codigo_anterior].some(v=>lower(v)===q)?0:lower(row.nombre)===q?1:lower(row.nombre).startsWith(q)?2:3:0;
    total++;if(buckets[priority].length<limit)buckets[priority].push(row);
   }
   return {rows:buckets.flat().slice(0,limit).map(row=>{
    const {fields,...product}=row;
    if(scope==='sales'){
     const known=key=>Object.prototype.hasOwnProperty.call(product,key);
     const baseReady=Number.isFinite(product.stock)&&Number.isFinite(product.precio)&&known('fecha_vencimiento')&&known('laboratorio');
     const costReady=!entry.access.cost||Number.isFinite(product.costo_compra);
     const profitReady=!entry.access.profit||(known('ganancia_porcentaje')&&(product.ganancia_porcentaje===null||Number.isFinite(product.ganancia_porcentaje)));
     product.__searchPending=!(baseReady&&costReady&&profitReady);
    }
    return product;
   }),total};
  }
  return {ensure,search,invalidate};
 };
})(typeof window==='undefined'?globalThis:window);
