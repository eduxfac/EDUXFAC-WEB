import {AsyncLocalStorage} from 'node:async_hooks';

// One short, consistent, read-only transaction per allowlisted HTTP request.
// Neither authorization nor data are cached across requests.
export function createSearchReadScope({currentUser,connect,prepare,validate}){
 const storage=new AsyncLocalStorage();
 function current(){
  const scope=storage.getStore();if(!scope)return null;
  const user=currentUser();
  if(!scope.active||user!==scope.user||user.sub!==scope.subject||user.empresa_id!==scope.company){
   throw Object.assign(Error('La lectura ya finalizó o pertenece a otra sesión.'),{code:'READ_SCOPE_CLOSED'});
  }
  return scope;
 }
 async function run(work){
  if(storage.getStore())throw Error('No se permite anidar lecturas de petición.');
  const user=currentUser();if(!user||user.service)throw Error('Sesión de usuario requerida.');
  const started=performance.now(),connection=await connect();
  const stats={queries:0,dbMs:0,connectMs:performance.now()-started,durationMs:0};
  const query=async(sql,params)=>{const start=performance.now();stats.queries++;try{return await connection.query(sql,params);}finally{stats.dbMs+=performance.now()-start;}};
  const client={query};
  const scope={user,subject:user.sub,company:user.empresa_id,active:false,query:async(sql,params)=>{if(current()!==scope)throw Object.assign(Error('La consulta pertenece a otra petición.'),{code:'READ_SCOPE_CLOSED'});return query(sql,params);}};
  let begun=false;
  try{
   await query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');begun=true;
   await prepare(client);await validate(client);
   scope.active=true;
   const value=await storage.run(scope,work);
   scope.active=false;
   await query('COMMIT');begun=false;
   stats.durationMs=performance.now()-started;
   return {value,stats};
  }catch(error){
   scope.active=false;
   if(begun)await query('ROLLBACK').catch(()=>{});
   throw error;
  }finally{scope.active=false;connection.release();}
 }
 return {current,run};
}
