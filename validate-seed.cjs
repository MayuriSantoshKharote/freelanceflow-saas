const fs=require('node:fs');const path=require('node:path');const assert=require('node:assert/strict');
const seed=JSON.parse(fs.readFileSync(path.join(__dirname,'data/seed.json'),'utf8'));
for(const [name,rows] of Object.entries(seed)){if(!Array.isArray(rows))continue;const ids=rows.filter(r=>r.id!==undefined).map(r=>r.id);assert.equal(new Set(ids).size,ids.length,`${name}: duplicate id`);console.log(name,rows.length);}
console.log('Basic seed structure validated. No DB connection or mutation performed.');
