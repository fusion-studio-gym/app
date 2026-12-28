// Prueba de punta a punta de las CLASES del Club WOD (WOD + ATHX y las que se agreguen) con un Firestore SIMULADO en memoria.
// Correr con: node tests/wod-classes.e2e.js   (SHOTS=carpeta y FONTS_DIR=carpeta para guardar capturas)
const assert=require('assert'), fs=require('fs'), path=require('path');
const {chromium}=require('playwright');
const {HASH_1234,PLAN_JSON,doc,val,openApp,listen,close,shot:shot0,noHScroll}=require('./helpers/e2e-harness');
// en las capturas se espera a que termine la animación y se esconde el aviso flotante
const shot=async(page,n)=>{ if(!process.env.SHOTS) return; await page.evaluate(()=>document.getElementById('toast').classList.remove('show')); await page.waitForTimeout(450); await shot0(page,n); };
const DRIVE=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures','drive','zz-sintetico-clases.json'),'utf8'));
const act=c=>({clubs:{wod:Object.assign({status:'active'},c||{})}});
const U=(id,name,sex,c)=>Object.assign({id,name,email:id+'@x.com',hash:HASH_1234,status:'active',club:'wod',sex},act(c));
const L=(date,wodId,level,resultText,classId)=>Object.assign({date,wodId,level,resultText,kgText:'',notes:'',createdAt:1,updatedAt:1},classId?{classId}:{});
const seed={
  fs_users_v1:doc({a1:U('a1','Ana Prueba','F'),a2:U('a2','Beto Prueba','M'),a3:U('a3','Caro Prueba','F'),t1:U('t1','Tomi Profe','M',{role:'teacher'})}),
  fs_plan_v1:{value:PLAN_JSON,updatedAt:1},
  wod_settings_drive_v1:doc({url:'https://script.google.com/macros/s/TEST/exec',token:'x'}),
  wod_drive_cache_v1:doc({fetchedAt:Date.now(),docs:DRIVE.docs}),
  // registro viejo: sin classId y con la clave de antes
  wod_logs_a1_v1:doc({logs:{'2027-01-04_A':L('2027-01-04','A','intermedio','7 rondas')}}),
  wod_logs_a2_v1:doc({logs:{'2027-01-04_athx_A':L('2027-01-04','A','rx','16:20','athx'),'2027-01-06_wod_A':L('2027-01-06','A','rx','11:05','wod')}}),
  wod_logs_a3_v1:doc({logs:{'2027-01-04_athx_B':L('2027-01-04','B','avanzado','completo','athx')}})
};
const V=async(page,k)=>val(await page.evaluate(()=>window.__fakeDb),k);
const css=(page,q,p)=>page.evaluate(([q,p])=>getComputedStyle(document.querySelector(q))[p],[q,p]);
const BLUE='rgb(43, 53, 224)', AMBER='rgb(255, 154, 31)';
const ses=(uid,name,x)=>Object.assign({uid,email:uid+'@x.com',name,club:'wod'},x||{});
const P360={width:360,height:760};
(async()=>{
  await listen();
  const browser=await chromium.launch();
  let db=JSON.parse(JSON.stringify(seed)), page, errors;
  const open=async(session,today,viewport)=>{ ({page,errors}=await openApp(browser,db,null,{club:'wod',session,today,viewport:viewport||P360,scale:process.env.SHOTS?2:1})); };
  const done=async()=>{ assert.deepStrictEqual(errors,[]); db=await page.evaluate(()=>window.__fakeDb); await page.close(); };
  const admin=async()=>{ await page.evaluate(()=>openAdmin()); await page.fill('#adm-pw-inp','wod2026'); await page.evaluate(()=>checkAdminPw()); await page.waitForFunction(()=>adminState.pwOk); };
  const sel=q=>page.locator((q||'.page-tabbed')+' .wcls-sel button');
  try{
    // 1) Admin: borrador con selector, avisos con su clase, lado a lado en tablet, publicar
    await open(null,'2027-01-04'); await admin();
    await page.evaluate(()=>setAdminTab('borrador')); await page.waitForFunction(()=>wodDrive.loaded&&wodDrive.synced&&!wodDrive.loading);
    await page.evaluate(()=>wodDriveOpen('2027-01-04')); await page.waitForTimeout(200);
    assert.deepStrictEqual(await sel('.adm-main').allInnerTexts(),['WOD','ATHX']);
    await page.evaluate(()=>{ wodDrive.tab='staff'; renderModal(); });
    let tx=await page.locator('.adm-main').innerText();
    assert.ok(tx.includes('Cat Cow')&&tx.includes('Ring Rows')&&!tx.includes('Good Mornings'),'warm up de WOD: movilidad compartida + su activación');
    await sel('.adm-main').nth(1).click();
    tx=await page.locator('.adm-main').innerText();
    assert.ok(tx.includes('Cat Cow')&&tx.includes('Good Mornings')&&!tx.includes('Ring Rows'),'warm up de ATHX');
    assert.ok(/WORKOUT A/.test(tx)&&!/ATHX - WORKOUT/i.test(tx),'el nombre va sin la clase');
    assert.ok(tx.includes('Sin ATHX este día.'),'viernes solo WOD');
    assert.ok(tx.includes('no dice de qué clase es'),'aviso de lo que no se pudo asignar');
    await noHScroll(page); await shot(page,'cl-01-borrador-360');
    await page.setViewportSize({width:1024,height:768});
    await page.locator('.adm-main .wcls-side').click();
    assert.strictEqual(await page.locator('.adm-main .wod-day').first().locator('.wcls-cols > .wcls').count(),2);
    const xs=await page.evaluate(()=>[...document.querySelector('.adm-main .wcls-cols').children].map(e=>e.getBoundingClientRect().top)); assert.strictEqual(xs[0],xs[1],'lado a lado');
    await page.evaluate(()=>document.querySelector('.adm-main .wod-day').scrollIntoView()); await noHScroll(page); await shot(page,'cl-02-lado-a-lado-tablet');
    await page.locator('.adm-main .wcls-side').click();
    await page.evaluate(()=>wodDrivePublish('2027-01-04')); await page.waitForTimeout(200);
    const wk=await V(page,'wod_week_2027-01-04_v1'), ix=await V(page,'wod_index_v1');
    assert.ok(wk.days.every(d=>d.wods.every(w=>w.classIds.length)));
    assert.deepStrictEqual(Object.keys(ix.weeks['2027-01-04'].days['2027-01-04'].classes),['wod','athx']);
    assert.strictEqual(ix.weeks['2027-01-04'].days['2027-01-08'].classes,undefined,'un día solo WOD queda como siempre');
    await done();

    // 2) Alumna: selector, color por clase, registro por clase, preferencia
    await open(ses('a1','Ana Prueba'),'2027-01-04'); await page.waitForSelector('.wod-hello');
    assert.ok(/WOD \+ ATHX de hoy/i.test(await page.locator('.page-tabbed').innerText())); await shot(page,'cl-03-inicio');
    await page.evaluate(()=>wodTab('wod')); await page.waitForTimeout(250);
    assert.deepStrictEqual(await sel().allInnerTexts(),['WOD','ATHX']);
    tx=await page.locator('.page-tabbed').innerText();
    assert.ok(tx.includes('Power Clean')&&!tx.includes('Sandbag')&&tx.includes('7 rondas'),'WOD por defecto, con el registro viejo'); 
    assert.strictEqual(await css(page,'.page-tabbed .wb-badge','backgroundColor'),BLUE); await noHScroll(page); await shot(page,'cl-04-alumno-wod');
    await sel().nth(1).click(); tx=await page.locator('.page-tabbed').innerText();
    assert.ok(tx.includes('Sandbag')&&!tx.includes('Power Clean')&&!tx.includes('7 rondas'));
    assert.strictEqual(await css(page,'.page-tabbed .wb-badge','backgroundColor'),AMBER);
    assert.strictEqual(await css(page,'.page-tabbed .wb-badge','color'),'rgb(42, 23, 0)'); await noHScroll(page); await shot(page,'cl-05-alumno-athx');
    await page.locator('button.wt-mob:has-text("Ver pesos")').first().click(); await page.waitForTimeout(300);
    assert.strictEqual(await css(page,'#wod-tbl-root tr.pick td','backgroundColor'),AMBER,'el pop-up de pesos toma el color de la clase'); await shot(page,'cl-06-popup-athx');
    await page.evaluate(()=>wodTblClose());
    await page.locator('button:has-text("Registrar Workout A")').click();
    await page.locator('button:has-text("Guardar registro")').click(); await page.waitForTimeout(80);
    assert.ok((await page.locator('#toast').innerText()).includes('categoría'));
    await page.locator('.wod-form .wod-chip:has-text("Intermedio")').click();
    await page.locator('.wod-form input').first().fill('15:40'); await shot(page,'cl-07-registro-athx');
    await page.locator('button:has-text("Guardar registro")').click(); await page.waitForTimeout(150);
    let logs=(await V(page,'wod_logs_a1_v1')).logs;
    assert.deepStrictEqual(Object.keys(logs).sort(),['2027-01-04_A','2027-01-04_athx_A'],'no se pisan y el viejo no se mueve');
    assert.strictEqual(logs['2027-01-04_athx_A'].classId,'athx'); assert.strictEqual(logs['2027-01-04_A'].classId,undefined);
    assert.strictEqual((await V(page,'wod_prefs_a1_v1')).classId,'athx');
    // editar el registro viejo lo actualiza en su lugar
    await sel().nth(0).click(); await page.locator('button:has-text("Editar registro")').click();
    await page.locator('.wod-form input').first().fill('8 rondas'); await page.locator('button:has-text("Guardar registro")').click(); await page.waitForTimeout(150);
    logs=(await V(page,'wod_logs_a1_v1')).logs; assert.strictEqual(Object.keys(logs).length,2); assert.strictEqual(logs['2027-01-04_A'].resultText,'8 rondas');
    await sel().nth(1).click(); await page.waitForTimeout(50);
    // Registros: filtro, dos colores, chip, desglose
    await page.evaluate(()=>wodTab('reg')); await page.waitForTimeout(300);
    assert.deepStrictEqual(await page.locator('.wcls-filter button').allInnerTexts(),['Todas','WOD','ATHX']);
    const bg=await page.evaluate(()=>getComputedStyle(document.querySelector('.wod-cal-d.logged')).backgroundImage); assert.ok(bg.includes(BLUE)&&bg.includes(AMBER),'los dos colores: '+bg);
    assert.strictEqual(await page.locator('.wod-list-row .wcls-chip').count(),2); assert.strictEqual(await page.locator('.wcls-brk').count(),2);
    await noHScroll(page); await shot(page,'cl-08-registros-todas');
    await page.locator('.wcls-filter button:has-text("ATHX")').click();
    assert.strictEqual(await page.locator('.wod-list-row').count(),1); assert.strictEqual(await css(page,'.wod-cal-d.logged','backgroundColor'),AMBER); await shot(page,'cl-09-registros-athx');
    await page.evaluate(()=>wodOpenDay('2027-01-04','a1',false)); await page.waitForTimeout(150);
    assert.strictEqual(await page.locator('#wod-sheet-root .wcls-sel button.on').innerText(),'ATHX'); assert.ok((await page.locator('#wod-sheet-root').innerText()).includes('15:40'));
    await page.evaluate(()=>wodCloseSheet()); await done();

    // 3) Día con una sola clase: sin selector, aunque la última elegida sea ATHX · la preferencia vuelve en otro equipo
    await open(ses('a1','Ana Prueba'),'2027-01-08'); await page.waitForSelector('.wod-hello');
    await page.evaluate(()=>wodTab('wod')); await page.waitForTimeout(250);
    assert.strictEqual(await sel().count(),0); assert.ok((await page.locator('.page-tabbed').innerText()).includes('PARTNER WOD')); 
    assert.strictEqual(await css(page,'.page-tabbed .wb-badge','backgroundColor'),BLUE); await noHScroll(page); await shot(page,'cl-10-una-sola-clase');
    await page.locator('.wod-seg2 button:has-text("Mañana")').click();
    assert.strictEqual(await page.locator('.page-tabbed .wcls-sel button.on').innerText(),'ATHX','la preferencia guardada en su usuario'); 
    assert.strictEqual(await page.locator('button:has-text("Registrar")').count(),0,'mañana es solo lectura'); await done();

    // 4) Dashboard: cantidad por clase, chip y filtro · registros de un alumno
    await open(null,'2027-01-08'); await admin(); await page.evaluate(()=>setAdminTab('dash')); await page.waitForSelector('.adm-main .wod-cal-d.cnt');
    const cnt=await page.evaluate(()=>[...document.querySelectorAll('.adm-main .wod-cal-d.cnt')].map(e=>[e.firstChild.textContent,[...e.querySelectorAll('.wod-cal-n i')].map(i=>i.textContent).join('/')]));
    assert.deepStrictEqual(cnt,[['4','1/3'],['6','1']]);
    await noHScroll(page); await page.evaluate(()=>document.querySelector('.wod-dash-cal').scrollIntoView()); await shot(page,'cl-11-dashboard-360');
    await page.locator('.adm-main .wod-cal-d.cnt').first().click(); await page.waitForSelector('#wod-sheet-root .wd-row');
    assert.strictEqual(await page.locator('#wod-sheet-root .wd-row').count(),3); await shot(page,'cl-12-dashboard-dia');
    await page.locator('#wod-sheet-root .wcls-filter button:has-text("WOD")').click();
    assert.deepStrictEqual(await page.locator('#wod-sheet-root .wd-name').allInnerTexts(),['Ana Prueba']);
    await page.locator('#wod-sheet-root .wcls-filter button:has-text("ATHX")').click(); await page.locator('#wod-sheet-root .wd-row').first().click();
    tx=await page.locator('#wod-sheet-root').innerText(); assert.ok(tx.includes('1 de 3')&&tx.includes('15:40')); await page.evaluate(()=>wodCloseSheet());
    await page.evaluate(()=>wodAdmOpenUser('a2')); await page.waitForTimeout(200);
    assert.strictEqual(await page.locator('.adm-main .wcls-filter button').count(),3); assert.strictEqual(await page.locator('.adm-main .wod-list-row .wcls-chip').count(),2);
    await page.setViewportSize({width:1024,height:768}); await page.evaluate(()=>setAdminTab('dash')); await page.waitForSelector('.adm-main .wod-cal-d.cnt'); await shot(page,'cl-13-dashboard-tablet');
    // 5) Clases: validación, renombrar sin romper registros, agregar una clase nueva
    await page.setViewportSize(P360); await page.evaluate(()=>setAdminTab('plan')); await page.waitForTimeout(200);
    await page.locator('.adm-main .wod-seg2 button:has-text("Clases")').click(); await page.waitForSelector('.wcls-ed');
    await noHScroll(page); await shot(page,'cl-14-clases-360');
    await page.setViewportSize({width:1024,height:768}); await shot(page,'cl-15-clases-tablet'); await page.setViewportSize(P360);
    await page.evaluate(()=>{ wodClsDraft[1].alias='WOD'; return wodClsSave(); }); assert.ok((await page.locator('#toast').innerText()).includes('está en dos clases'));
    await page.evaluate(()=>{ wodClsDraft[1].alias='ATHX'; wodClsDraft[1].nombre='Atletas'; wodClsDraft.push({id:'',nombre:'Fuerza Olímpica',alias:'OLY',color:'#12B886',activa:true}); return wodClsSave(); });
    const cs=(await V(page,'wod_settings_classes_v1')).clases; assert.deepStrictEqual(cs.map(c=>[c.id,c.nombre]),[['wod','WOD'],['athx','Atletas'],['fuerza-olimpica','Fuerza Olímpica']]);
    await done();
    await open(ses('a1','Ana Prueba'),'2027-01-04'); await page.waitForSelector('.wod-hello'); await page.evaluate(()=>wodTab('wod')); await page.waitForTimeout(250);
    assert.deepStrictEqual(await sel().allInnerTexts(),['WOD','Atletas']); assert.ok((await page.locator('.page-tabbed').innerText()).includes('15:40'),'renombrar no rompe registros'); await done();
    // 6) Profesor: mismas clases, sin edición ni registros
    await open(ses('t1','Tomi Profe',{role:'teacher'}),'2027-01-04'); await page.waitForSelector('.wod-day');
    assert.deepStrictEqual(await sel().allInnerTexts(),['WOD','Atletas']); tx=await page.locator('.page-tabbed').innerText();
    assert.ok(tx.includes('WARM UP')&&!/Registrar|Editar|aviso/.test(tx)); await noHScroll(page); await shot(page,'cl-16-profesor'); await done();
    // 7) Documento real de Enero 2027: vista previa, publicar la primera semana y verla como alumna
    const ENE=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures','drive','2027-01.json'),'utf8'));
    db=JSON.parse(JSON.stringify(seed)); db.wod_drive_cache_v1=doc({fetchedAt:Date.now(),docs:ENE.docs}); ['a1','a2','a3'].forEach(u=>delete db['wod_logs_'+u+'_v1']);
    await open(null,'2027-01-04'); await admin(); await page.evaluate(()=>setAdminTab('borrador')); await page.waitForFunction(()=>wodDrive.loaded&&wodDrive.synced&&!wodDrive.loading);
    await page.evaluate(()=>wodDriveOpen('2027-01-04')); await page.waitForTimeout(200);
    await page.evaluate(()=>{ wodDrive.tab='staff'; renderModal(); }); await noHScroll(page); await shot(page,'en-01-borrador-360');
    await page.setViewportSize({width:1024,height:768}); await page.locator('.adm-main .wcls-side').click(); await page.evaluate(()=>document.querySelector('.adm-main .wod-day').scrollIntoView()); await noHScroll(page); await shot(page,'en-02-lado-a-lado');
    await page.evaluate(()=>wodDrivePublish('2027-01-04')); await page.waitForTimeout(200); assert.ok(await V(page,'wod_week_2027-01-04_v1'));
    await page.evaluate(()=>wodDrivePublish('2027-01-25')); await page.waitForTimeout(200); assert.ok(!(await V(page,'wod_week_2027-01-25_v1')),'una semana con fechas repetidas no se publica'); await done();
    await open(ses('a1','Ana Prueba'),'2027-01-04'); await page.waitForSelector('.wod-hello'); await page.evaluate(()=>wodTab('wod')); await page.waitForTimeout(250);
    await noHScroll(page); await shot(page,'en-03-alumno-wod'); tx=await page.locator('.page-tabbed').innerText(); assert.ok(tx.includes('Hang Power Clean')&&!tx.includes('KB Swing'));
    await sel().nth(1).click(); await noHScroll(page); await shot(page,'en-04-alumno-athx'); tx=await page.locator('.page-tabbed').innerText(); assert.ok(tx.includes('KB Swing')&&!tx.includes('Hang Power Clean')); await done();
    await open(ses('a1','Ana Prueba'),'2027-01-06'); await page.waitForSelector('.wod-hello'); await page.evaluate(()=>wodTab('wod')); await page.waitForTimeout(250);
    assert.strictEqual(await sel().count(),0); await noHScroll(page); await shot(page,'en-05-solo-wod'); await done();
    console.log('E2E clases del Club WOD: OK');
  } catch(e){ console.error(e); if(page&&!page.isClosed()) await page.screenshot({path:path.join(process.env.SHOTS||require('os').tmpdir(),'cl-error.png')}).catch(()=>{}); process.exitCode=1; }
  finally{ await browser.close(); close(); }
})();
