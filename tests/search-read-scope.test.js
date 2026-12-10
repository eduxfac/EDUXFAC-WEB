import test from 'node:test';import assert from 'node:assert/strict';import {AsyncLocalStorage} from 'node:async_hooks';import {EventEmitter} from 'node:events';
import {createSearchReadScope} from '../server/src/search-read-scope.js';
import {searchReadResponse,usesSearchReadScope} from '../server/src/search-read-response.js';

function fixture(){
 const context=new AsyncLocalStorage(),connections=[],user={sub:'A',empresa_id:'COMPANY-A'};let validates=0,prepares=0;
 const scope=createSearchReadScope({currentUser:()=>context.getStore(),connect:async()=>{const c={commands:[],released:0,async query(sql,params){this.commands.push({sql,params});if(sql==='FAIL')throw Error('Synthetic SQL error');return {rows:[{sql}]};},release(){this.released++;}};connections.push(c);return c;},prepare:async c=>{prepares++;await c.query('SELECT tenant');},validate:async c=>{validates++;await c.query('SELECT active_session');}});
 return {scope,context,connections,user,counts:()=>({validates,prepares})};
}
test('una conexión y una validación por petición; comprobaciones frescas en la siguiente',async()=>{
 const f=fixture();await f.context.run(f.user,async()=>{
  for(let i=0;i<2;i++){
   const {value,stats}=await f.scope.run(async()=>{await f.scope.current().query('SELECT permissions');return (await f.scope.current().query('SELECT products')).rows;});
   assert.equal(value[0].sql,'SELECT products');assert.equal(stats.queries,6);
  }
 });
 assert.deepEqual(f.counts(),{validates:2,prepares:2});assert.equal(f.connections.length,2);
 for(const c of f.connections){assert.equal(c.commands[0].sql,'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');assert.equal(c.commands.at(-1).sql,'COMMIT');assert.equal(c.released,1);}
});
test('concurrencia no comparte conexión ni identidad de empresa',async()=>{
 const f=fixture(),other={sub:'B',empresa_id:'COMPANY-B'};
 await Promise.all([f.user,other].map(user=>f.context.run(user,()=>f.scope.run(async()=>{assert.equal(f.scope.current().company,user.empresa_id);await new Promise(resolve=>setTimeout(resolve,5));await f.scope.current().query('SELECT '+user.empresa_id);} ))));
 assert.equal(f.connections.length,2);for(const c of f.connections)assert.equal(c.commands.filter(x=>/SELECT COMPANY-/.test(x.sql)).length,1);
});
test('error SQL revierte y libera; contexto cerrado o cambiado no reutiliza la conexión',async()=>{
 const f=fixture();let late,lateQuery;
 await f.context.run(f.user,async()=>{
  await assert.rejects(f.scope.run(async()=>{await f.scope.current().query('FAIL');}),/Synthetic/);
  await f.scope.run(async()=>{late=AsyncLocalStorage.snapshot();lateQuery=f.scope.current().query;await assert.rejects(f.context.run({sub:'B',empresa_id:'COMPANY-B'},async()=>f.scope.current()),/otra sesión/);});
 });
 assert.equal(f.connections[0].commands.at(-1).sql,'ROLLBACK');assert(f.connections.every(c=>c.released===1));
 assert.throws(()=>late(()=>f.scope.current()),/finalizó/);
 await assert.rejects(lateQuery('SELECT late'),/otra petición/);
});
test('fallo de validación cancela antes de consultar productos',async()=>{
 const commands=[];let released=0,ran=false;
 const scope=createSearchReadScope({currentUser:()=>({sub:'A',empresa_id:'A'}),connect:async()=>({query:async sql=>{commands.push(sql);},release(){released++;}}),prepare:async()=>{},validate:async()=>{throw Error('Company suspended');}});
 await assert.rejects(scope.run(async()=>{ran=true;}),/suspended/);assert.equal(ran,false);assert.equal(commands.at(-1),'ROLLBACK');assert.equal(released,1);
});
function http(){const req=Object.assign(new EventEmitter(),{method:'GET',path:'/api/products',aborted:false}),sent=[];const res=Object.assign(new EventEmitter(),{headers:{},statusCode:200,setHeader(k,v){this.headers[k]=v;},status(code){this.statusCode=code;return this;},json(body){sent.push({kind:'json',body,status:this.statusCode});return this;},send(body){sent.push({kind:'send',body,status:this.statusCode});return this;}});return {req,res,sent};}
test('respuesta retenida hasta COMMIT, conserva redacción financiera y publica tiempos',async()=>{
 const {req,res,sent}=http();let committed=false;
 await searchReadResponse(req,res,async()=>{const json=res.json.bind(res);res.json=data=>json({id:data.id});setTimeout(()=>res.json({id:1,secretCost:99}),0);},async work=>{const value=await work();assert.equal(sent.length,0);committed=true;return {value,stats:{durationMs:5,dbMs:3,queries:7}};});
 assert(committed);assert.deepEqual(sent,[{kind:'json',body:{id:1},status:200}]);assert.match(res.headers['Server-Timing'],/search_queries;desc="7"/);
});
test('COMMIT fallido no entrega resultados; cancelación termina la espera',async()=>{
 for(const abort of [false,true]){
  const {req,res,sent}=http();
  await searchReadResponse(req,res,async()=>{if(abort){req.aborted=true;req.emit('aborted');}else res.json({id:1});},async work=>{await work();throw Error('Synthetic COMMIT failure');});
  if(abort)assert.equal(sent.length,0);else{assert.equal(sent[0].status,500);assert(!Object.hasOwn(sent[0].body,'id'));}
 }
});
test('solo búsquedas GET y actualización de permisos usan la lectura agrupada',()=>{
 for(const path of ['/api/products','/api/purchases/products','/api/auth/permissions'])assert(usesSearchReadScope({method:'GET',path}));
 for(const path of ['/api/products/1/presentations','/api/sales','/api/admin/users','/api/cash/status'])assert(!usesSearchReadScope({method:'GET',path}));
 assert(!usesSearchReadScope({method:'POST',path:'/api/products'}));
});
