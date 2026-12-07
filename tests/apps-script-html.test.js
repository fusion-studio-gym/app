// Test del plan B del Apps Script (apps-script/Code.gs): HTML exportado por Google Docs -> mismos bloques que DocumentApp.
// Arma un HTML con el formato de "exportar" a partir de la planificación de noviembre y compara. Correr con: node tests/apps-script-html.test.js
const fs=require('fs'), vm=require('vm'), assert=require('assert');
const ctx={}; vm.createContext(ctx); vm.runInContext(fs.readFileSync(require('path').join(__dirname,'..','apps-script','Code.gs')+'','utf8')+';this.f=htmlABloques;',ctx);
const J=JSON.parse(fs.readFileSync(require('path').join(__dirname,'fixtures','wod-noviembre-2026-drive.json')+'','utf8'));
const esc=t=>t.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;').replace(/ {2}/g,' &nbsp;');
const span=(t,b)=>`<span class="${b?'c3 c7':'c7'}">${esc(t)}</span>`;
let html='<html><head><meta content="text/html; charset=UTF-8" http-equiv="content-type"><style type="text/css">ul.lst-kix_a-0{list-style-type:none}.c3{font-weight:700}.c7{color:#000000;font-size:11pt}.c1{padding-top:0pt}</style></head><body class="c10 doc-content">';
J.docs[0].blocks.forEach(b=>{
  if(b.t==='p'){ const w=b.text.split(' '); const half=Math.ceil(w.length/2); html+=`<p class="c1">${b.text.includes(' ')?span(w.slice(0,half).join(' ')+' ',b.bold)+span(w.slice(half).join(' '),b.bold):span(b.text,b.bold)}</p>`; }
  else if(b.t==='li') html+=`<ul class="c5 lst-kix_a-${b.level} start"><li class="c2 li-bullet-0">${span(b.text,false)}</li></ul>`;
  else html+='<table class="c9"><tbody>'+b.rows.map(r=>'<tr class="c4">'+r.map(c=>`<td class="c6" colspan="1" rowspan="1">${(c?c.split('\n'):['']).map(l=>`<p class="c1">${span(l,false)}</p>`).join('')}</td>`).join('')+'</tr>').join('')+'</tbody></table><p class="c1"><span class="c7"></span></p>';
});
html+='</body></html>';
const got=JSON.parse(JSON.stringify(ctx.f(html)));
const norm=b=>b.t==='p'?{t:'p',text:b.text.replace(/\s+/g,' ').trim(),bold:b.bold}:b.t==='li'?{t:'li',text:b.text.replace(/\s+/g,' ').trim(),level:b.level}:{t:'table',rows:b.rows.map(r=>r.map(c=>c.split('\n').map(x=>x.replace(/\s+/g,' ').trim()).filter(Boolean).join('\n')))};
assert.strictEqual(got.length,J.docs[0].blocks.length);
J.docs[0].blocks.forEach((b,i)=>assert.deepStrictEqual(norm(got[i]),norm(b),'bloque '+i));
// colspan: celda combinada deja vacías
const t=JSON.parse(JSON.stringify(ctx.f('<body><table><tr><td colspan="2"><p><span>300 Synchro Run</span></p></td><td></td></tr></table></body>')));
assert.deepStrictEqual(t[0].rows,[['300 Synchro Run','','']]);
console.log('plan B HTML OK:',got.length,'bloques iguales');
