// Tests de las clases del Club WOD (WOD, ATHX y las que se agreguen): cómo se reconoce una clase en un
// título o columna, cómo se reparte el contenido, y registros viejos y nuevos.
// Correr con: node tests/wod-classes.test.js
const fs=require('fs'), path=require('path'), vm=require('vm'), assert=require('assert');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const core=html.match(/\/\/ <wod-core>[\s\S]*?\/\/ <\/wod-core>/)[0];
const cal=html.match(/\/\/ <block-calendar>[\s\S]*?\/\/ <\/block-calendar>/)[0].replace(/function getBlockCalInfo[\s\S]*$/,'');
const hash=(()=>{ const s=html.indexOf('function hashStr('); let i=html.indexOf('{',s),d=0; for(;i<html.length;i++){ if(html[i]==='{')d++; else if(html[i]==='}'){ d--; if(!d) break; } } return html.slice(s,i+1); })();
const ctx={}; vm.createContext(ctx);
const NAMES=['WOD_CLASSES_DEFAULT','wodSetClasses','wodValidateClasses','wodNamed','wodHeaderOf','wodDriveWeeks','wodPresent','wodClassTones','wodContrast','wodLogKey','wodLogKeyIn','wodFindLog','wodLogClass','wodProgressPairs','wodDayClassIds','wodWarmFor','wodStreak'];
vm.runInContext([hash,cal,core,'this.W={'+NAMES.join(',')+'};'].join('\n'),ctx);
const W=ctx.W, J=x=>JSON.parse(JSON.stringify(x));
let passed=0;
function test(name,fn){ try{ W.wodSetClasses(null); fn(); passed++; console.log('  ok  '+name); }catch(e){ console.error('FALLA '+name+'\n      '+e.stack.split('\n').slice(0,3).join('\n      ')); process.exitCode=1; } }
const p=text=>({t:'p',text}), li=text=>({t:'li',text}), T=(...rows)=>({t:'table',rows});
const week=(...b)=>J(W.wodDriveWeeks({docs:[{id:'x',name:'Enero 2027',blocks:[p('4/1'),...b]}]},'2027-01-01')).weeks[0];
// cada trabajo como "clases|título|movimientos"
const works=w=>w.days[0].wods.map(x=>[x.classIds.join('+'),x.title,J(W.wodPresent(x)).items.filter(i=>i.k==='row').map(i=>((i.reps||'')+' '+i.name).trim()).join(', ')].join('|'));
const head=s=>{ const h=J(W.wodHeaderOf(s)); return h&&[h.ids.join('+'),h.name,h.rest]; };

test('un título nombra una clase solo como palabra completa',()=>{
  assert.deepStrictEqual(head('ATHX - WORKOUT A'),['athx','Workout A','']);
  assert.deepStrictEqual(head('athx workout b – TC 12\''),['athx','Workout B',"TC 12'"]);
  assert.deepStrictEqual(head('WORKOUT A (ATHX)'),['athx','Workout A','']);
  assert.deepStrictEqual(head('WODs / ATHX WORKOUTs'),['wod+athx','Workout','']);
  assert.deepStrictEqual(J(W.wodNamed('ATHXTREME')),[]);
  assert.strictEqual(head('ATHX hoy arranca más tarde por el feriado'),null);
});
test('columnas con clase: lo de abajo es de esa clase, con celdas combinadas',()=>{
  const w=week(p('B) WODs / ATHX WORKOUTs'),T(['WOD','','ATHX',''],['WOD A','WOD B','WORKOUT A','WORKOUT B'],['10 Burpees','20 Squats','30 Row','40 Run']));
  assert.deepStrictEqual(works(w),['wod|WOD A|10 Burpees','wod|WOD B|20 Squats','athx|Workout A|30 Row','athx|Workout B|40 Run']);
  assert.deepStrictEqual(w.warnings,[]);
});
test('nota combinada entre trabajos: va en las dos clases, en su lugar',()=>{
  const w=week(p('B) WODs / ATHX WORKOUTs'),T(['WOD A\n10 Burpees','ATHX - WORKOUT A\n30 Cal Row'],["Rest 8' entre WODs / Workouts",''],['WOD B\n5 Snatch','WORKOUT B\n5 Clean']));
  const note=id=>w.days[0].wods.filter(x=>x.classIds.includes(id)).map(x=>/Rest 8/.test(JSON.stringify(x)));
  assert.deepStrictEqual([note('wod'),note('athx')],[[true,false],[true,false]]);
});
test('lo que no se puede asignar queda compartido y con aviso; no se pierde nada',()=>{
  const w=week(p('B) WODs / ATHX WORKOUTs'),T(['COMÚN','ATHX'],['10 Burpees','30 Row']));
  assert.strictEqual(w.warnings.length,1); assert.ok(/COMÚN/.test(w.warnings[0]));
  assert.deepStrictEqual(w.days[0].wods.map(x=>x.classIds),[['wod','athx']]);
  assert.ok(/10 Burpees/.test(JSON.stringify(w))&&/30 Row/.test(JSON.stringify(w)));
});
test('un día con una sola clase vale y no avisa',()=>{
  const w=week(p('B) ATHX WORKOUTs'),T(['ATHX - WORKOUT A'],['10 Burpees\n30 Row']));
  assert.deepStrictEqual([J(W.wodDayClassIds(w.days[0])),w.warnings],[['athx'],[]]);
});
test('documento sin otra clase: todo a "wod", sin partes de warm up por clase',()=>{
  const w=week(p('A) WARM UP'),li('Movilidad de cadera'),p('B) WOD'),li('10 Burpees'));
  assert.deepStrictEqual([works(w),w.days[0].warmBlocks],[['wod|WOD|10 Burpees'],undefined]);
});
test('una clase nueva se reconoce solo con agregarla a la lista',()=>{
  const v=J(W.wodValidateClasses(J(W.WOD_CLASSES_DEFAULT).concat({nombre:'Fusión Kids',alias:'KIDS, NIÑOS',color:'#12B886'})));
  assert.ok(v.ok); assert.strictEqual(v.list[2].id,'fusion-kids'); W.wodSetClasses(v.list);
  const w=week(p('B) WODs / KIDS'),T(['WOD','ATHX','Niños'],['10 Burpees','30 Row','5 Sentadillas']));
  assert.deepStrictEqual(works(w).map(x=>x.split('|')[0]+'|'+x.split('|')[2]),['wod|10 Burpees','athx|30 Row','fusion-kids|5 Sentadillas']);
});
test('cambiar el nombre no cambia el id; se rechazan alias repetidos o generales',()=>{
  const L=()=>J(W.WOD_CLASSES_DEFAULT);
  let l=L(); l[1].nombre='Atletas'; assert.strictEqual(J(W.wodValidateClasses(l)).list[1].id,'athx');
  l=L(); l[1].alias=['WODs']; assert.strictEqual(W.wodValidateClasses(l).ok,false);
  l=L(); l[1].alias=['Workout']; assert.strictEqual(W.wodValidateClasses(l).ok,false);
  l=L(); l.forEach(c=>c.activa=false); assert.strictEqual(W.wodValidateClasses(l).ok,false);
});
test('contraste legible (4,5 o más) con cualquier color de clase',()=>{
  ['#2B35E0','#FF9A1F','#12B886','#E03E8C','#00A3D9','#FFEC03','#101010','#FFFFFF'].forEach(c=>{ const t=W.wodClassTones(c);
    [[t.on,t.accent],[t.light,t.card],[t.text,t.soft],['#FFFFFF',t.soft]].forEach(([a,b])=>assert.ok(W.wodContrast(a,b)>=4.5,c+' '+a+' sobre '+b+': '+W.wodContrast(a,b).toFixed(2))); });
  assert.strictEqual(W.wodClassTones('#FF9A1F').on.toUpperCase(),'#2A1700');
});
test('registros: los viejos se leen como "wod" y no se mezclan con otra clase',()=>{
  const logs={'2027-01-04_A':{date:'2027-01-04',wodId:'A',resultText:'viejo'},'2027-01-04_athx_A':{date:'2027-01-04',wodId:'A',classId:'athx',resultText:'nuevo'}};
  assert.strictEqual(W.wodLogKey('2027-01-04','A','athx'),'2027-01-04_athx_A');
  assert.strictEqual(W.wodLogKeyIn(logs,'2027-01-04','A','wod'),'2027-01-04_A');
  assert.strictEqual(W.wodFindLog(logs,'2027-01-04','A','wod').resultText,'viejo');
  assert.strictEqual(W.wodFindLog(logs,'2027-01-04','A','athx').resultText,'nuevo');
  assert.strictEqual(W.wodFindLog({'2027-01-04_A':logs['2027-01-04_A']},'2027-01-04','A','athx'),null);
});
test('progresión: solo compara trabajos de la misma clase',()=>{
  const wod=week(p('B) WOD'),p("AMRAP 12'"),li('10 Burpees'),li('20 Squats')).days[0].wods[0], wodOf=()=>wod;
  const logs=[{date:'2027-01-04',wodId:'U',scoreType:'reps',reps:100},{date:'2027-01-11',wodId:'U',classId:'athx',scoreType:'reps',reps:120},{date:'2027-01-18',wodId:'U',classId:'wod',scoreType:'reps',reps:130}];
  const pairs=J(W.wodProgressPairs(logs,wodOf,'2027-01-01','2027-01-31'));
  assert.deepStrictEqual(pairs.map(x=>[x.cur.date,x.prev.date]),[['2027-01-18','2027-01-04']]);
});
// Documento real de Enero 2027 (primera semana con dos clases)
const ENE=J(W.wodDriveWeeks(JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures','drive','2027-01.json'),'utf8')),'2026-12-27'));
const eneDay=d=>{ for(const w of ENE.weeks) for(const x of w.days) if(x.date===d) return x; };
test('Enero real, 4/1: cada clase con sus dos trabajos, su tabla de pesos y sus "3 RONDAS" de activación',()=>{
  const d=eneDay('2027-01-04');
  assert.deepStrictEqual(ENE.weeks[0].warnings,[]);
  assert.deepStrictEqual(d.wods.map(w=>w.classIds+' '+w.title),['wod WOD A','wod WOD B','athx Workout A','athx Workout B']);
  const kg=i=>d.wods[i].weightTables.find(t=>t.kind==='sex').rows.find(r=>/Mujeres intermedio/i.test(r.orig||r.label)||r.sex==='F'&&r.level==='intermedio').cells;
  assert.deepStrictEqual([kg(0),kg(2)],[['30','30','35','35'],['40','40','45','50']]);
  assert.deepStrictEqual(d.warmBlocks.map(b=>b.classIds.join('+')),['wod+athx','wod','athx']);
  assert.ok(!/3 RONDAS/.test(d.warmBlocks[0].text)&&/3 RONDAS/.test(d.warmBlocks[1].text)&&/3 RONDAS/.test(d.warmBlocks[2].text));
  const all=JSON.stringify(d.wods.slice(0,2)); assert.ok(!/KB Swing|Strict Press/.test(all)&&/Hang Power Clean/.test(all));
});
test('peso en su propia línea "(M: 80/100, H: 100/120)": va al movimiento de arriba',()=>{
  const r=J(W.wodPresent(eneDay('2027-01-04').wods[0])).items.find(i=>i.k==='grid').cols[0].rows;
  assert.deepStrictEqual(r.map(x=>x.name),['Wall Walk','mts Sled Push']); assert.deepStrictEqual(r[1].iw,{F:['80','100'],M:['100','120']});
});
test('"WODs – 19.30 HS" como viñeta abre la sección; los demás días van solo a "wod"',()=>{
  assert.deepStrictEqual(eneDay('2027-01-06').wods.map(w=>w.title),['WOD A','WOD B','WOD C']);
  assert.ok(eneDay('2027-01-20').wods.length===1);
  ENE.weeks.flatMap(w=>w.days).filter(d=>d.date!=='2027-01-04').forEach(d=>assert.deepStrictEqual([J(W.wodDayClassIds(d)),d.warmBlocks],[['wod'],undefined],d.date));
});
test('"SEMANA 2" adentro de una tabla no corta el día; la fecha repetida se avisa como error',()=>{
  const w=ENE.weeks[3]; assert.ok(!w.warnings.some(m=>/Fuera de un día/.test(m))); assert.ok(w.errors.some(m=>/29\/1 está repetida/.test(m)));
});
console.log(passed+' tests de clases');
