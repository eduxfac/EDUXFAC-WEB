const PATHS=new Set(['/api/products','/api/purchases/products','/api/auth/permissions','/api/products/search-index','/api/admin/products/search-index','/api/products/search-profit']);
export const usesSearchReadScope=req=>req.method==='GET'&&PATHS.has(req.path);

// Express next() does not await an async route. Wait for its response intent,
// commit the read transaction, and only then send the body to the browser.
export async function searchReadResponse(req,res,dispatch,runRead){
 const originalJson=res.json,originalSend=res.send;
 let settled=false,resolveReply,rejectReply;
 const reply=new Promise((resolve,reject)=>{resolveReply=resolve;rejectReply=reject;});
 // Abort can arrive while dispatch is still awaiting an authorization query.
 reply.catch(()=>{});
 const capture=kind=>function(body){if(!settled){settled=true;resolveReply({kind,body});}return res;};
 res.json=capture('json');res.send=capture('send');
 const aborted=()=>{if(!settled){settled=true;rejectReply(Object.assign(Error('Consulta cancelada.'),{code:'SEARCH_REQUEST_ABORTED'}));}};
 req.once('aborted',aborted);res.once('close',aborted);
 try{
  const {value,stats}=await runRead(async()=>{await dispatch();return await reply;});
  res.json=originalJson;res.send=originalSend;
  req.removeListener('aborted',aborted);res.removeListener('close',aborted);
  if(req.aborted||res.destroyed)return;
  res.setHeader('Server-Timing',`search;dur=${stats.durationMs.toFixed(2)}, search_db;dur=${stats.dbMs.toFixed(2)}, search_queries;desc="${stats.queries}"`);
  return (value.kind==='json'?originalJson:originalSend).call(res,value.body);
 }catch(error){
  res.json=originalJson;res.send=originalSend;
  req.removeListener('aborted',aborted);res.removeListener('close',aborted);
  if(req.aborted||res.destroyed||res.headersSent)return;
  return res.status(error.status||500).json({error:error.status?error.message:'No se pudo completar la consulta.',code:error.code||'SEARCH_READ_FAILED'});
 }
}
