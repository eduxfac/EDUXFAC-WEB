import test from 'node:test';import assert from 'node:assert/strict';import {cpeItemCode} from '../server/src/cpe-item-code.js';
const observed='ITEM-829c5afa-6470-4c03-ada4-e98bbadf69c6';
test('4269: encodes the entire detailed-item UUID within the 30-character UBL limit',()=>{
 const code=cpeItemCode(observed);assert.equal(code.length,27);assert.match(code,/^ITEM-[A-Za-z0-9_-]{22}$/);assert.equal(Buffer.from(code.slice(5),'base64url').toString('hex'),observed.slice(5).replaceAll('-',''));assert.equal(cpeItemCode(observed),code);assert.equal(cpeItemCode(code),code);
 assert.notEqual(cpeItemCode(observed.slice(0,-1)+'7'),code);
});
test('preserves valid product/service codes and safely maps invalid or oversized codes',()=>{
 for(const value of ['P-A','SERVICIO-001','COMISION AGENTE','A'.repeat(30),'Ñ'.repeat(30)])assert.equal(cpeItemCode(value),value);
 for(const value of ['', 'A'.repeat(31),'COD\n123','COD\t123','COD\0X','COD\u00a0X']){const result=cpeItemCode(value);assert.match(result,/^SKU-[a-f0-9]{26}$/);assert.equal(result.length,30);assert.equal(cpeItemCode(result),result)}
 assert.notEqual(cpeItemCode('X'.repeat(31)+'A'),cpeItemCode('X'.repeat(31)+'B'));
});
