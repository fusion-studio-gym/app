// Banco de pruebas PERMANENTE del parser del Club WOD.
// Pasa TODAS las planificaciones reales de tests/fixtures/drive/*.json (bloques como los devuelve el Apps Script)
// por la misma cadena que usa la app (wodBlocksToText → parseWodText → wodPresent → wodApplyWeights)
// y verifica reglas generales. También escribe tests/reporte.md para revisar a ojo cómo quedó cada día.
// Correr con: node tests/parser.test.js        (antes de cualquier cambio al parser: si una fixture se rompe, no se mergea)
// Para agregar un caso nuevo: guardar el .json de "Reportar problema de formato" (o uno generado desde un .docx) en tests/fixtures/drive/.
const fs=require('fs'), path=require('path'), vm=require('vm'), assert=require('assert');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const block=a=>{ const m=html.match(new RegExp('// <'+a+'>[\\s\\S]*?// </'+a+'>')); if(!m) throw new Error('No encontré <'+a+'>'); return m[0]; };
function grabFn(n){ const s=html.indexOf('function '+n+'('); let i=html.indexOf('{',s),d=0; for(;i<html.length;i++){ if(html[i]==='{')d++; else if(html[i]==='}'){ d--; if(!d) break; } } return html.slice(s,i+1); }
const ctx={}; vm.createContext(ctx);
vm.runInContext([grabFn('hashStr'),block('block-calendar').replace(/function getBlockCalInfo[\s\S]*$/,''),block('wod-core'),
  'this.W={wodDriveWeeks,wodPresent,wodApplyWeights,wodLinesFromText,wodNormKey,wodCellKind,wodIsHeadText,WOD_LEVELS,wodSetClasses,wodClassOf,wodDayClassIds,wodClassIdsOf};'].join('\n'),ctx);
const W=ctx.W, J=x=>JSON.parse(JSON.stringify(x));
const DIR=path.join(__dirname,'fixtures','drive');
const files=fs.readdirSync(DIR).filter(f=>f.endsWith('.json')).sort();
const VIEW={sex:'F',level:'intermedio'};
let fails=0, checks=0; const kinds={};
const fail=(where,msg)=>{ fails++; const k=msg.replace(/"[^"]*"|: .*$/,'').trim(); kinds[k]=(kinds[k]||0)+1; if(fails<=(+process.env.MAXF||40)) console.error('FALLA '+where+': '+msg); };
const ok=(cond,where,msg)=>{ checks++; if(!cond) fail(where,msg); };
const BAD=/&[a-z]+;|&#\d+;|&#x[0-9a-f]+;|[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f�]/i;
// todos los textos que el usuario ve de un WOD (para buscar basura y para ver que no se pierda nada)
function shownTexts(P,w){
  const out=[P.name,P.wname||'',P.badge||''].concat(P.chips.map(c=>c.txt));
  const row=r=>{ out.push(r.reps,r.name); r.tags.forEach(t=>out.push(t)); if(r.iw) ['F','M'].forEach(k=>{ out.push(k==='F'?'mujeres':'hombres'); (r.iw[k]||[]).forEach(v=>out.push(v)); }); r.chips.forEach(c=>out.push(c.txt)); (r.sub||[]).forEach(x=>out.push(x.ab,x.v)); };
  P.items.forEach(it=>{
    if(it.k==='sub'){ out.push(it.txt); (it.tags||[]).forEach(t=>out.push(t)); (it.chipsFmt||[]).forEach(c=>out.push(c.txt)); it.chips.forEach(c=>out.push(c.txt)); }
    else if(it.k==='row') row(it);
    else if(it.k==='note'){ out.push(it.txt); it.rows.forEach(row); }
    else if(it.k==='text') out.push(it.txt);
    else if(it.k==='grid'){ out.push(it.tb.title||''); (it.tb.head||[]).forEach(h=>out.push(h)); (it.tb.rows||[]).forEach(r=>r.forEach(c=>out.push(c))); (it.cols||[]).forEach(c=>{ c.titles.forEach(t=>out.push(t)); c.rows.forEach(row); }); }
  });
  (P.top||[]).forEach(t=>{ out.push(t.label,t.txt||''); (t.compact||[]).forEach(x=>out.push(x.ab,x.v)); });
  (w.weightTables||[]).forEach(tb=>{ out.push(tb.title||''); (tb.head||[]).forEach(h=>out.push(h)); (tb.sub||[]).forEach(h=>out.push(h)); (tb.rows||[]).forEach(r=>{ if(Array.isArray(r)) r.forEach(c=>out.push(c)); else { out.push(r.label,r.orig||''); r.cells.forEach(c=>out.push(c)); } }); });
  return out.filter(x=>x!=null).map(String);
}
const words=s=>W.wodNormKey(s).split(/[^a-z0-9]+/).filter(x=>x.length>=2);
let report='# Reporte del parser del Club WOD\n\nGenerado por `node tests/parser.test.js` a partir de `tests/fixtures/drive/`. Vista de pesos usada: **Mujer · Intermedio**.\n\nLeyenda: `▌` subtítulo · `[..]` chips de peso · `{..}` etiquetas · `(i)` nota · `(¶)` texto libre (no se reconoció) · `⚠` advertencia del parser · _«..»_ nombre del WOD.\n\nEn tablas y grillas cada celda muestra su estilo, decidido por su contenido (nunca por la columna o fila): `**60** T2B` cantidad + movimiento · `#40` número/peso (Orbitron) · `‹Mujeres›` etiqueta · `▌RONDA 1` rótulo · texto normal sin marca. `«..»` = rótulo de columna.\n';
let totalFallback=[];
files.forEach(file=>{
  const resp=JSON.parse(fs.readFileSync(path.join(DIR,file),'utf8'));
  const name=(resp.docs[0]||{}).name||file;
  W.wodSetClasses(resp.clases||[]); // clases del reporte o, si no trae, las iniciales
  const R=J(W.wodDriveWeeks(resp,'2026-12-07'));
  const cls=ids=>'‹'+ids.map(id=>W.wodClassOf(id).nombre).join(' + ')+'›';
  let otras=0; R.weeks.forEach(k=>k.days.forEach(d=>{ if(W.wodDayClassIds(d).some(c=>c!=='wod')) otras++; }));
  // documentos de antes de que hubiera varias clases: todo en "wod", sin warm up partido
  if(/^2026-/.test(file)||/^zz-(regla-estilo|sintetico)\.json$/.test(file)) ok(!otras && R.weeks.every(k=>k.days.every(d=>!d.warmBlocks)),file,'un documento sin otra clase quedó repartido');
  report+=`\n## ${name}\n`;
  ok(R.errors.length===0,file,'errores globales: '+R.errors.join(' | '));
  ok(R.weeks.length>0,file,'no encontró semanas');
  R.weeks.forEach(wk=>{
    report+=`\n### ${wk.label||'Semana'} (${wk.id})\n`;
    wk.errors.forEach(e=>{ if(!(resp.erroresEsperados||[]).some(x=>e.includes(x))) fail(file+' '+wk.id,'error: '+e); // erroresEsperados: errores del propio documento (fecha repetida)
      report+=`\n⚠ ERROR: ${e}\n`; });
    wk.warnings.forEach((e,i)=>{ report+=`\n⚠ ${(wk.warnIds[i]||[]).length&&otras?cls(wk.warnIds[i])+' ':''}${e}\n`; });
    wk.days.forEach(d=>{
      const where=file+' '+d.date;
      ok(/^\d{4}-\d{2}-\d{2}$/.test(d.date),where,'fecha inválida');
      report+=`\n#### ${d.date}${d.label?' · '+d.label:''}\n`;
      const multi=otras>0;
      if(multi){
        report+=`\nClases con contenido: ${cls(W.wodDayClassIds(d))}\n`;
        (d.warmBlocks||(d.warmupText?[{classIds:[],text:d.warmupText}]:[])).forEach(b=>{ report+=`- Warm Up ${b.classIds.length?(b.classIds.length>1?'compartido '+cls(b.classIds):cls(b.classIds)):'de todas las clases del día'}: ${b.text.replace(/\n+/g,' · ').replace(/⁋/g,' + ')}\n`; });
        (d.wods||[]).forEach(w=>{ ok(Array.isArray(w.classIds)&&w.classIds.length>0,where+' '+w.title,'WOD sin clase'); });
        const ks=(d.wods||[]).flatMap(w=>w.classIds.map(c=>c+'_'+w.id)); ok(new Set(ks).size===ks.length,where,'dos trabajos de la misma clase con el mismo id: '+ks);
        // el warm up tampoco pierde palabras al partirse
        if(d.warmBlocks){ const sw=new Set(d.warmBlocks.flatMap(b=>words(b.text))); words(d.warmupText).forEach(x=>ok(sw.has(x),where,'se perdió del warm up "'+x+'"')); }
      }
      // texto de la parte de WODs, línea por línea, para verificar que nada se pierda
      const wodPart=(d.raw.split(/\n/).reduce((a,l)=>{ if(/^[A-Z]\)\s*(WARM|ENTRADA|CALENT)/i.test(l.trim())) a.on=false; else if(/^[A-Z]\)/.test(l.trim())) a.on=true; else if(a.on && !/^(AVISO )?CLASE \||^FIN CLASE$/.test(l.trim())) a.lines.push(l); return a; },{on:false,lines:[]}).lines);
      const shown=new Set();
      (d.wods||[]).forEach(w=>{
        const P=J(W.wodApplyWeights(W.wodPresent(w),w,VIEW));
        const wh=where+' '+w.title;
        ok(String(P.name||'').trim(),wh,'WOD sin título');
        const T=shownTexts(P,w);
        T.forEach(t=>{ ok(!BAD.test(t),wh,'texto con basura/entidad: '+JSON.stringify(t)); });
        T.forEach(t=>words(t).forEach(x=>shown.add(x)));
        P.chips.forEach(c=>ok(String(c.txt||'').trim(),wh,'chip vacío'));
        P.items.forEach(it=>{
          if(it.k==='sub') ok(String(it.txt||'').trim(),wh,'subtítulo vacío');
          if(it.k==='note') ok(String(it.txt||'').trim()||it.rows.length,wh,'nota vacía');
          (it.chips||[]).forEach(c=>ok(String(c.txt||'').trim(),wh,'chip vacío en '+it.k));
        });
        const rows=[]; P.items.forEach(it=>{ if(it.k==='row') rows.push(it); if(it.k==='note') it.rows.forEach(r=>rows.push(r)); if(it.k==='grid'&&it.cols) it.cols.forEach(c=>c.rows.forEach(r=>rows.push(r))); });
        rows.forEach(r=>{
          ok(r.name||r.reps,wh,'fila vacía');
          ok(!(!r.name.trim() && /^[\d\s\/.,-]+$/.test(r.reps)),wh,'número suelto como movimiento: '+r.reps);
          ok(r.scheme||!/^[\d\s\/.,'"-]+$/.test(r.name.trim())||!r.name.trim(),wh,'movimiento que es solo números: '+r.name);
          ok(!/^(mujeres|hombres)\s/i.test(r.name),wh,'fila de tabla de pesos como movimiento: '+r.name);
          r.chips.forEach(c=>ok(String(c.txt||'').trim(),wh,'chip de peso vacío'));
        });
        // regla de estilo por contenido: una cantidad + movimiento nunca es título ni rótulo, esté donde esté
        (w.weightTables||[]).forEach(tb=>ok(!tb.title||W.wodCellKind(tb.title)!=='qm',wh,'cantidad + movimiento usado como título de tabla: '+tb.title));
        P.items.forEach(it=>{ if(it.k==='grid'&&it.cols) it.cols.forEach(c=>{ c.titles.forEach(t=>ok(W.wodCellKind(t)!=='qm',wh,'cantidad + movimiento usado como rótulo de columna: '+t)); c.rows.forEach(r=>ok(!r.head||W.wodCellKind(r.name)!=='qm',wh,'rótulo que es cantidad + movimiento: '+r.name)); }); });
        (P.warnings||[]).forEach(x=>totalFallback.push(wh+': '+x));
        // reporte
        report+=`\n${multi?cls(w.classIds)+' ':''}**${P.name}**${P.wname?' · _«'+P.wname+'»_':''}${P.badge?' · `'+P.badge+'`':''}${P.chips.length?' · '+P.chips.map(c=>'`'+c.txt+'`').join(' '):''}\n\n`;
        P.top.forEach(t=>report+=`- Tu peso: ${t.txt||''}${t.compact?t.compact.map(x=>x.ab+' '+x.v).join(' · '):''}\n`);
        const cellTxt=c=>{ c=String(c||'').replace(/\n/g,' + '); const k=W.wodCellKind(c); return k==='qm'?c.replace(/^(\S+(?:\s*[-\/]\s*\S+)*)\s/,'**$1** '):k==='num'?'#'+c:k==='label'?'‹'+c+'›':k==='sub'?'▌'+c:c; };
        const rowTxt=r=>r.head?'«'+r.name+'»':`${r.reps?'**'+r.reps+'** ':''}${r.name}${r.tags.length?' {'+r.tags.join(' | ')+'}':''}${r.chips.length?' ['+r.chips.map(c=>c.txt).join(', ')+']':''}${r.sub&&r.sub.length?' ['+r.sub.map(x=>x.ab+' '+x.v).join(' · ')+']':''}`;
        P.items.forEach(it=>{
          if(it.k==='sub') report+=`- ▌${it.txt}${(it.tags||[]).length?' {'+it.tags.join(' | ')+'}':''}${(it.chipsFmt||[]).length?' '+it.chipsFmt.map(c=>'`'+c.txt+'`').join(' '):''}${it.chips.length?' ['+it.chips.map(c=>c.txt).join(', ')+']':''}\n`;
          else if(it.k==='row') report+=`  - ${rowTxt(it)}\n`;
          else if(it.k==='note'){ report+=`- (i) ${it.txt}\n`; it.rows.forEach(r=>report+=`  - ${rowTxt(r)}\n`); }
          else if(it.k==='text') report+=`- (¶) ${it.txt}\n`;
          else if(it.k==='grid' && it.mode==='layout') report+=`- [columnas${it.tb.title?' «'+it.tb.title+'»':''}] ${it.cols.map(c=>(c.titles.length?c.titles.join(' · ')+': ':'')+c.rows.map(rowTxt).join(' ; ')).join(' ‖ ')}\n`;
          else if(it.k==='grid') report+=`- [grilla${it.tb.title?' «'+it.tb.title+'»':''}] ${(it.tb.rows||[]).map(r=>r.map(cellTxt).join(' | ')).join(' // ')}\n`;
        });
        (w.weightTables||[]).forEach((tb,i)=>{ if(tb.kind==='grid') return;
          report+=`- tabla ${tb.kind==='level'?'por nivel':'de pesos'}${tb.title?' «'+tb.title+'»':''}: ${(tb.head||[]).map(cellTxt).join(' | ')||'(una columna)'}${tb.kind==='level'?' // '+tb.rows.map(r=>[r.label].concat(r.cells).map(cellTxt).join(' | ')).join(' // '):''}${P.fallback.includes(i)?' → **no asociada: se muestra completa**':''}\n`; });
        (P.warnings||[]).forEach(x=>report+=`- ⚠ ${x}\n`);
      });
      // conservación: cada palabra de la parte de WODs aparece en lo que se muestra
      const ignore=new Set(['wod','wods','tabla','de','pesos','recomendados','fin','grilla','niveles','subencabezado','titulo','workout','workouts'].concat(otras?['athx']:[]));
      // sinónimos que se muestran normalizados en un chip: "TIME CAP" -> "TC"
      wodPart.forEach(l=>{ const syn=/time\s*cap/i.test(l)?new Set(['time','cap']):new Set(); words(l).forEach(x=>{ if(!ignore.has(x)&&!syn.has(x)) ok(shown.has(x),where,'se perdió "'+x+'" de: '+l.trim()); }); });
    });
  });
});
fs.writeFileSync(path.join(__dirname,'reporte.md'),report);
console.log(files.length+' planificaciones · '+checks+' verificaciones · '+totalFallback.length+' líneas en texto libre/advertencias');
if(fails){ console.error(fails+' FALLAS',JSON.stringify(kinds)); process.exitCode=1; } else console.log('OK: todas las planificaciones pasan');
