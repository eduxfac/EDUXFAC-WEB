import test from 'node:test';
import assert from 'node:assert/strict';
import {createFixture,ids} from './helpers/isolated-web.js';

test('Impresión SUNAT usa logo del tenant y verifica sucursal antes de obtener QR o PDF',async()=>{
 const f=await createFixture(),realFetch=globalThis.fetch;
 const previous={url:process.env.CPE_API_URL,secret:process.env.CPE_WEB_SECRET};
 const id='01010101-0101-4101-8101-010101010101',calls=[];let branch=ids.sucursalA;
 process.env.CPE_API_URL='https://print-test.invalid';process.env.CPE_WEB_SECRET='test-only-'.repeat(8);
 globalThis.fetch=async(url,options)=>{
  if(new URL(url).hostname!=='print-test.invalid')return realFetch(url,options);
  const path=new URL(url).pathname;calls.push({path,options});
  return Response.json(path.endsWith('/print-data')?{id,xml_hash:'signed',qr_image:'data:image/svg+xml;base64,PHN2Zy8+'}:path.endsWith('/print')?{filename:'B001-1.pdf',base64:Buffer.from('%PDF-test').toString('base64')}:{id,branch_id:branch});
 };
 try{
  await f.query("UPDATE empresas SET logo_data=$1,nombre_comercial='BOTICA A',telefono='999 111 222',slogan='ACTIVIDAD A',direccion_fiscal='PRINCIPAL A',distrito='CUSCO',provincia='CUSCO',departamento='CUSCO' WHERE id=$2",['logo-A',ids.empresaA]);
  await f.query(`insert into empresa_config_avanzada(empresa_id,documentos_config) values($1,'{"visibilidad":{"telefono":true}}') on conflict(empresa_id) do update set documentos_config=excluded.documentos_config`,[ids.empresaA]);
  await f.query('UPDATE empresas SET logo_data=$1 WHERE id=$2',['logo-B',ids.empresaB]);
  const qr=await f.request('/api/sunat/documents/'+id+'/print-data',{token:f.tokenA});
  assert.equal(qr.status,200);assert.equal(qr.data.xml_hash,'signed');
  const pdf=await f.request('/api/sunat/documents/'+id+'/files/ticket',{token:f.tokenA});
  assert.equal(pdf.status,200);assert.equal(pdf.data,'%PDF-test');
  assert.deepEqual(JSON.parse(calls.at(-1).options.body),{kind:'ticket',logo_data:'logo-A',print_header:{nombre_comercial:'BOTICA A',actividad:'ACTIVIDAD A',telefono:'999 111 222',direccion_principal:'PRINCIPAL A - CUSCO - CUSCO - CUSCO'}});
  assert.equal(calls.at(-1).options.headers['X-Cpe-Tenant'],ids.empresaA);
  branch=ids.sucursalB;calls.length=0;
  for(const tail of ['print-data','files/ticket']){
   const denied=await f.request('/api/sunat/documents/'+id+'/'+tail,{token:f.tokenA});
   assert.equal(denied.status,403);
  }
  assert.equal(calls.every(c=>c.path==='/v1/documents/'+id),true);
 }finally{
  globalThis.fetch=realFetch;
  for(const [key,value]of [['CPE_API_URL',previous.url],['CPE_WEB_SECRET',previous.secret]])if(value===undefined)delete process.env[key];else process.env[key]=value;
  await f.close();
 }
});
