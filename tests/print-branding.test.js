import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync} from 'node:fs';import {printBranding} from '../server/src/print-branding.js';
const company={nombre_comercial:'Botica Sanafarma',razon_social:'CORPORACION NUEVA UNION S.A.C.',telefono:'935 379 202 - 951 182 761',slogan:'Venta de medicamentos y perfumería',direccion_fiscal:'CALLE BELEN, LOTE 607',departamento:'CUSCO',provincia:'CUSCO',distrito:'CUSCO',documentos_config:{visibilidad:{telefono:true}}};
test('metadatos de impresión toman contacto y dirección principal sin alterar datos fiscales',()=>{
 const input=structuredClone(company),header=printBranding(input);assert.equal(header.telefono,company.telefono);assert.equal(header.direccion_principal,'CALLE BELEN, LOTE 607 - CUSCO - CUSCO - CUSCO');assert.deepEqual(input,company);
 assert.equal(printBranding({...company,documentos_config:{visibilidad:{telefono:false,slogan:false,direccion:false}}}).telefono,'');assert.equal(printBranding({}).direccion_principal,'');
});
test('vista de impresión coloca marca, razón social, actividad, teléfonos y las dos direcciones en orden',()=>{
 const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8'),source=html.slice(html.indexOf('function printDocumentHeader('),html.indexOf('let receiptLoadVersion='));
 const ctx=vm.createContext({esc:v=>String(v??'').replaceAll('<','&lt;').replaceAll('>','&gt;')});vm.runInContext(source,ctx);
 const branch={...company,direccion:'APV. AGUA BUENA Mz A Lote 5',sucursal:'AGUA BUENA',ruc:'20606624043',logo_data:'data:image/png;base64,LOGO'};
 const out=ctx.printDocumentHeader(branch,{telefono:true});let last=-1;for(const text of ['Logo de empresa','BOTICA SANAFARMA','CORPORACION NUEVA UNION S.A.C.','VENTA DE MEDICAMENTOS Y PERFUMERÍA','CEL: 935 379 202 - 951 182 761','Principal: CALLE BELEN','Sucursal: APV. AGUA BUENA','RUC: 20606624043']){const next=out.indexOf(text,last+1);assert(next>last,text);last=next;}
 const hidden=ctx.printDocumentHeader(branch,{telefono:false,direccion:false,slogan:false,logo:false});assert(!hidden.includes('935 379'));assert(!hidden.includes('Principal:'));assert(!hidden.includes('Sucursal:'));assert(!hidden.includes('VENTA DE MEDICAMENTOS'));
 const escaped=ctx.printDocumentHeader({...branch,slogan:'<script>no</script>'});assert(!escaped.includes('<script>'));assert(escaped.includes('&lt;SCRIPT&gt;'));
 const principal=ctx.printDocumentHeader({...branch,direccion:branch.direccion_fiscal});assert(!principal.includes('Sucursal:'));
});
