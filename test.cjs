const {test}=require('node:test');const assert=require('node:assert/strict');const core=require('./core.cjs');
test('time/rate arithmetic and validation',()=>{assert.equal(core.lineAmountMinor(5400,5000),7500);assert.equal(core.lineAmountMinor(1800,1),1);assert.throws(()=>core.lineAmountMinor(-1,50));});
