import {execFile,spawn} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdirSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import net from 'node:net';
import pg from 'pg';
export async function createCatalogNativeDb(){
 if(process.platform!=='win32'||process.env.EDUXFAC_CATALOG_NATIVE!=='yes')throw Error('EXPLICIT_ISOLATED_NATIVE_TEST_REQUIRED');
 const root=fileURLToPath(new URL('../../',import.meta.url)),parent=path.resolve(root,'tests/.native-catalog'),directory=path.resolve(parent,randomUUID()),data=path.join(directory,'cluster');
 if(!directory.startsWith(parent+path.sep)||!directory.startsWith('D:'))throw Error('UNSAFE_NATIVE_TEST_DIRECTORY');
 mkdirSync(directory,{recursive:true});writeFileSync(path.join(directory,'TEST_ONLY.json'),JSON.stringify({purpose:'Independent branch catalogs: fictitious database only',data}));
 const socket=net.createServer();await new Promise(r=>socket.listen(0,'127.0.0.1',r));const port=socket.address().port;await new Promise(r=>socket.close(r));
 const bin='C:/Program Files (x86)/EDUXFAC/PostgreSQL/bin',run=promisify(execFile),options={windowsHide:true,timeout:60000,maxBuffer:1024*1024};let started=false,pool;
 async function close(){if(pool){await pool.end();pool=null;}if(started){await run(path.join(bin,'pg_ctl.exe'),['-D',data,'stop','-m','fast','-w'],options);started=false;}}
 try{
  await run(path.join(bin,'initdb.exe'),['-D',data,'-A','trust','-U','eduxfac_catalog_test','-E','UTF8','--locale=C'],options);
  // No inherited pipes: on Windows a postgres child can keep pg_ctl's pipes open.
  await new Promise((resolve,reject)=>{const child=spawn(path.join(bin,'pg_ctl.exe'),['-D',data,'-l',path.join(directory,'postgres.log'),'-w','start','-o',`-h 127.0.0.1 -p ${port} -F -c max_connections=30 -c shared_buffers=16MB`],{windowsHide:true,stdio:'ignore'});child.once('error',reject);child.once('exit',code=>code===0?resolve():reject(Error('Native test PostgreSQL failed to start.')));});started=true;
  pool=new pg.Pool({host:'127.0.0.1',port,user:'eduxfac_catalog_test',database:'postgres',max:12});
  const normal=r=>Array.isArray(r)?r.at(-1):r;
  const query=async(sql,params)=>normal(await pool.query(sql,params));
  return {query,exec:query,connect:()=>pool.connect(),close,directory};
 }catch(error){await close();throw error;}
}
