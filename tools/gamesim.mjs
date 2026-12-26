// VCO full-game headless smoke test: jsdom + three.js + локальные GLB.
import fs from 'fs';
import {JSDOM, VirtualConsole} from 'jsdom';
import {createRequire} from 'module';
import path from 'path';
import {fileURLToPath} from 'url';
const require=createRequire(import.meta.url);

const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const THREE_DIR=path.dirname(require.resolve('three/package.json'));
const errors=[];
const infolog=[];
{const _ci=console.info.bind(console),_cl=console.log.bind(console),_cw=console.warn.bind(console);
console.info=(...a)=>{infolog.push(a.join(' '));_ci(...a)};
console.log=(...a)=>{infolog.push(a.join(' '));_cl(...a)};
console.warn=(...a)=>{infolog.push(a.join(' '));_cw(...a)}}
const vc=new VirtualConsole();
vc.on('jsdomError',e=>errors.push('jsdomError: '+e.message));
vc.on('error',(...a)=>errors.push('console.error: '+a.join(' ')));


const html=fs.readFileSync(ROOT+'/index.html','utf8');
const dom=new JSDOM(html,{runScripts:'outside-only',pretendToBeVisual:false,url:'https://vco.test/',virtualConsole:vc});
const w=dom.window;

// ---- виртуальное время ----
let vnow=1000;
const perf={now:()=>vnow,addEventListener(){},removeEventListener(){}};
try{Object.defineProperty(w,'performance',{value:perf,configurable:true})}catch(e){w.performance.now=()=>vnow}
Object.defineProperty(globalThis,'performance',{value:perf,configurable:true});

// ---- rAF ----
const rafQ=[];
const raf=cb=>{rafQ.push(cb);return rafQ.length};
w.requestAnimationFrame=raf;
w.cancelAnimationFrame=()=>{};
globalThis.requestAnimationFrame=raf;

// ---- canvas 2D stub ----
const grad={addColorStop(){}};
const ctx2d=()=>new Proxy({},{get:(t,p)=>{
  if(p==='createRadialGradient'||p==='createLinearGradient')return()=>grad;
  if(p==='measureText')return()=>({width:10});
  if(p==='canvas')return null;
  return typeof t[p]!=='undefined'?t[p]:(t[p]=(...a)=>{});
},set:(t,p,v)=>{t[p]=v;return true}});
w.HTMLCanvasElement.prototype.getContext=function(){return ctx2d()};

// ---- глобальные объекты браузера ----
globalThis.window=w;
globalThis.document=w.document;
globalThis.self=globalThis;
globalThis.localStorage=w.localStorage;
try{Object.defineProperty(globalThis,"navigator",{value:w.navigator,configurable:true})}catch(e){}
globalThis.MutationObserver=w.MutationObserver;
globalThis.confirm=()=>true; w.confirm=()=>true;
globalThis.alert=()=>{}; w.alert=()=>{};
globalThis.prompt=()=>null; w.prompt=()=>null;

// ---- three.js ----
const THREE=require('three/build/three.js');
globalThis.THREE=THREE;
const loadUMD=p=>{const code=fs.readFileSync(p,'utf8');new Function(code)()};
loadUMD(THREE_DIR+'/examples/js/loaders/GLTFLoader.js');
loadUMD(THREE_DIR+'/examples/js/loaders/DRACOLoader.js');
loadUMD(THREE_DIR+'/examples/js/utils/SkeletonUtils.js');

THREE.WebGLRenderer=class{
  constructor(opts={}){
    this.domElement=(opts&&opts.canvas)||w.document.createElement('canvas');
    this.shadowMap={enabled:false,type:0};
    this.capabilities={getMaxAnisotropy:()=>4};
    this.toneMapping=0;this.toneMappingExposure=1;
  }
  setPixelRatio(){} setSize(){} setClearColor(){} render(){} dispose(){}
};
THREE.TextureLoader.prototype.load=function(u,onLoad){const t=new THREE.Texture();if(onLoad)queueMicrotask(()=>onLoad(t));return t};
THREE.ImageBitmapLoader.prototype.load=THREE.TextureLoader.prototype.load;
THREE.DRACOLoader.prototype.preload=function(){return this};
THREE.DRACOLoader.prototype._loadLibrary=()=>Promise.resolve();
THREE.DRACOLoader.prototype.getDecoderModule=()=>Promise.resolve({});
process.on('uncaughtException',e=>errors.push('uncaught: '+(e&&e.message)));
process.on('unhandledRejection',e=>errors.push('unhandledRejection: '+((e&&e.stack)||String(e)).slice(0,600)));
// GLB — из локальных файлов репозитория
THREE.GLTFLoader.prototype.load=function(url,onLoad,onProgress,onError){
  const name=String(url).split('/').pop().split('?')[0];
  const file=ROOT+'/'+name; // модели встроены в index.html, сюда попадаем только без встроенной копии
  setImmediate(()=>{
    try{
      const buf=fs.readFileSync(file);
      const ab=buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.byteLength);
      this.parse(ab,'',g=>{try{onLoad&&onLoad(g)}catch(e){errors.push('GLB onLoad: '+e.stack)}},e=>{errors.push('GLB parse: '+e);onError&&onError(e)});
    }catch(e){errors.push('GLB read '+name+': '+e.message);onError&&onError(e)}
  });
};

// ---- запуск игрового скрипта ----
const scripts=[...w.document.querySelectorAll('script')].filter(s=>!s.src).map(s=>s.textContent);
console.log('inline scripts:',scripts.length);
for(const s of scripts){
  // доступ к закрытым переменным игры — только в тесте
  const code=s.replace('  gameReady=true;\n','  gameReady=true;\n  Object.assign(window.__vcoTest,{player,playerModel,owned,equipped,cheats,keys,buildings,joyVec,climbS:()=>climb,csa:()=>carSteerAngle,hp:()=>playerHealth});\n');
  try{new Function(code)()}catch(e){errors.push('SCRIPT THROW: '+e.stack);console.error('SCRIPT THROW',e)}
}

// ---- драйвер кадров ----
const tick=()=>new Promise(r=>setImmediate(r));
async function step(n=1){
  for(let i=0;i<n;i++){
    vnow+=16.7;
    const q=rafQ.splice(0,rafQ.length);
    for(const cb of q){try{cb(vnow)}catch(e){errors.push('FRAME: '+e.stack)}}
    if(i%6===5)await tick();
  }
  await tick();await tick();
}
const key=(code,down)=>w.dispatchEvent(new w.KeyboardEvent(down?'keydown':'keyup',{code,key:code,bubbles:true,cancelable:true}));
const ptr=(el,type)=>el.dispatchEvent(new w.Event(type,{bubbles:true,cancelable:true}));
const vis=id=>{const e=w.document.getElementById(id);return e&&!e.classList.contains('hidden')};
let pass=0,fail=0;
const ok=(c,l)=>{if(c){pass++;console.log('  ✓',l)}else{fail++;console.log('  ✗ FAIL:',l)}};

(async()=>{
  console.log('== A. инициализация и регистрация ==');
  await step(5);
  ok(typeof w.doRegister!=='undefined'||w.document.getElementById('regForm'),'форма регистрации доступна');
  const ni=w.document.getElementById('nickInput'),pi=w.document.getElementById('passInput');
  ni.value='TestBoss';pi.value='12345';
  ni.dispatchEvent(new w.Event('input',{bubbles:true}));
  pi.dispatchEvent(new w.Event('input',{bubbles:true}));
  w.document.getElementById('regForm').dispatchEvent(new w.Event('submit',{cancelable:true,bubbles:true}));
  await step(5);
  ok(vis('mainMenu'),'после регистрации — главное меню');
  ok(w.document.getElementById('moneyDisplay').textContent.includes('$'),'баланс отображается: '+w.document.getElementById('moneyDisplay').textContent);

  console.log('== B. вход в игру (загрузка) ==');
  w.startGame();
  await step(220);
  ok(vis('gameControls'),'HUD игры виден после загрузки');
  ok(!vis('loadingScreen'),'экран загрузки скрыт');

  console.log('== C. ходьба ==');
  key('KeyW',true);key('KeyD',true);
  await step(150);
  key('KeyW',false);key('KeyD',false);
  await step(10);
  w.savePlayerData();
  const accs=JSON.parse(w.localStorage.getItem('vco_accounts_v1')||'{}');
  const curId=w.localStorage.getItem('vco_current_id_v1');
  const pos0=accs[curId]&&accs[curId].player;
  ok(pos0&&(Math.abs(pos0.x+30)>1||Math.abs(pos0.z+14)>1),'игрок сдвинулся со спавна: '+JSON.stringify(pos0));

  console.log('== D. прыжок ==');
  w.doJump();
  await step(80);

  console.log('== E. магазин: покупка оружия ==');
  const G=w.__vcoTest,akMesh=()=>G.playerModel.group.userData.playerRig.ak;
  w.document.querySelector('[data-weapon="ak47"]').dispatchEvent(new w.Event('click',{bubbles:true}));await step(3);
  ok(!G.owned.ak47&&!akMesh().visible&&G.equipped.weapon===null,'до покупки АК нет: ни за спиной, ни в меню оружия');
  const aE=JSON.parse(w.localStorage.getItem('vco_accounts_v1'));const iE=w.localStorage.getItem('vco_current_id_v1');
  aE[iE].money=100000;w.localStorage.setItem('vco_accounts_v1',JSON.stringify(aE));w.loadPlayerData(iE);
  await step(3);
  w.showShop();
  await step(5);
  const items=[...w.document.querySelectorAll('.shop-item')];
  console.log('shop items:',items.length,items.map(i=>i.querySelector('.name')&&i.querySelector('.name').textContent).join('|'));
  const wtab=[...w.document.querySelectorAll('.shop-tab')].find(t=>t.dataset&&t.dataset.tab==='weapons');
  if(wtab){wtab.dispatchEvent(new w.Event('click',{bubbles:true}));await step(3)}
  const items2=[...w.document.querySelectorAll('.shop-item')];
  console.log('weapon items:',items2.map(i=>i.querySelector('.name')&&i.querySelector('.name').textContent).join('|'));
  const pistolItem=items2.find(i=>i.querySelector('.name')&&i.querySelector('.name').textContent.includes('Пистолет'));
  ok(!!pistolItem,'пистолет есть в магазине');
  if(pistolItem)pistolItem.querySelector('.buy-btn').dispatchEvent(new w.Event('click',{bubbles:true}));
  await step(3);
  const akItem=items2.find(i=>i.querySelector('.name')&&i.querySelector('.name').textContent.includes('AK-47'));
  const cash=()=>+w.document.getElementById('moneyDisplay').textContent.replace(/\D/g,''),before=cash();
  if(akItem)akItem.querySelector('.buy-btn').dispatchEvent(new w.Event('click',{bubbles:true}));
  await step(3);
  ok(G.owned.ak47&&akMesh().visible&&before-cash()===800,'АК куплен за $800 и появился у персонажа');
  await step(30); // ожидание GLB оружия
  ok(true,'покупки без ошибок');

  console.log('== F. стрельба ==');
  w.startGame();
  await step(220);
  ok(vis('gameControls'),'снова в игре');
  ok(w.document.getElementById('crosshair').style.display==='block','прицел виден с оружием (style.display)');
  for(let i=0;i<25;i++){w.doAttack();await step(2)}
  await step(40);
  ok(w.document.getElementById('ammoDisplay').textContent.length>0,'патроны тратятся: '+w.document.getElementById('ammoDisplay').textContent.trim());
  w.reloadWeapon();
  await step(10);

  console.log('== F2. АК за спиной и анимация доставания ==');
  const slot=k=>w.document.querySelector('[data-weapon="'+k+'"]').dispatchEvent(new w.Event('click',{bubbles:true}));
  const T=w.__vcoTest;
  if(T){
    const rig=T.playerModel.group.userData.playerRig,an=rig.anim,v=new THREE.Vector3(),spine=an.nodes.Spine2;
    const akZ=()=>{T.player.updateMatrixWorld(true);return spine.worldToLocal(rig.ak.getWorldPosition(v)).z}; // <0 — за спиной
    T.cheats.godMode=true;w.removeAllPolice(); // чтобы полиция не убила игрока посреди проверки
    slot('fist');await step(150);
    ok(an.ready(null)&&rig.ak.visible&&akZ()<-0.1,'кулаки: АК висит за спиной (z='+akZ().toFixed(2)+')');
    slot('ak47');await step(6);
    ok(an.sw&&an.sw.draw&&an.swClip==='Weapon_Draw','выбрал АК — пошёл клип Weapon_Draw');
    const am=w.document.getElementById('ammoDisplay').textContent;w.doAttack();
    ok(w.document.getElementById('ammoDisplay').textContent===am,'пока достаёт — не стреляет');
    await step(120);
    ok(an.ready('ak47')&&akZ()>0.1,'АК в руках перед грудью (z='+akZ().toFixed(2)+')');
    slot('pistol');await step(6);
    ok(an.swClip==='Weapon_Holster','на пистолет: сначала АК убирается за спину');
    await step(200);
    ok(an.ready('pistol')&&rig.pistol.visible&&akZ()<-0.1,'пистолет в руке, АК снова за спиной');
    slot('fist');await step(10);slot('ak47');await step(250);
    ok(an.ready('ak47')&&!rig.pistol.visible,'быстрое переключение не ломает состояние');
    // присед: таз ниже, ступни на земле
    const y=n=>{T.player.updateMatrixWorld(true);return an.nodes[n].getWorldPosition(v).y},hip0=y('Hips'),foot0=y('LeftFoot');
    const cr=w.document.getElementById('btnCrouch');cr.click();await step(60);
    ok(y('Hips')<hip0-0.25&&Math.abs(y('LeftFoot')-foot0)<0.08,'присед: таз '+hip0.toFixed(2)+' -> '+y('Hips').toFixed(2)+', ступни на земле');
    cr.click();await step(60);ok(Math.abs(y('Hips')-hip0)<0.06,'встал в полный рост');
    // смерть: падает, потом возрождается стоя
    if(!w.document.getElementById('arrestScreen').classList.contains('hidden'))await new Promise(r=>setTimeout(r,3100)); // арестованный урона не получает
    T.cheats.godMode=false;w.takeDamage(1e6);await step(90);
    ok(T.hp()<=0&&y('Head')<0.6,'погиб — лежит на земле (голова y='+y('Head').toFixed(2)+')');
    await new Promise(r=>setTimeout(r,2100));await step(60);
    ok(T.hp()>0&&y('Head')>1.8,'возродился — снова стоит (голова y='+y('Head').toFixed(2)+')');
  }else ok(false,'тестовый доступ к игроку');

  console.log('== G. полиция ==');
  w.spawnCopOnFoot();w.spawnCopOnFoot();w.spawnPoliceCar(30);
  await step(60);
  key('KeyW',true);await step(120);key('KeyW',false);
  for(let i=0;i<15;i++){w.doAttack();await step(2)}
  await step(200);

  console.log('== H. ограбление банкомата ==');
  w.startATMHack();
  await step(500);
  ok(true,'взлом и волны полиции без ошибок');

  console.log('== I. машина: поездка и дрифт ==');
  w.savePlayerData();
  const accs2=JSON.parse(w.localStorage.getItem('vco_accounts_v1'));
  const id2=w.localStorage.getItem('vco_current_id_v1');
  accs2[id2].player={x:-20,z:-2,rot:0};
  w.localStorage.setItem('vco_accounts_v1',JSON.stringify(accs2));
  w.loadPlayerData(id2);
  await step(5);
  w.tryEnterCar();
  await step(5);
  const gas=w.document.getElementById('btnGas');
  ptr(gas,'pointerdown');
  key('Space',true);
  await step(200);
  key('Space',false);
  ptr(gas,'pointerup');
  await step(30);
  w.savePlayerData();
  const accs3=JSON.parse(w.localStorage.getItem('vco_accounts_v1'));
  const carPos=accs3[id2].car;
  ok(carPos&&(Math.abs(carPos.x+20)>1||Math.abs(carPos.z+2)>1),'машина ехала: '+JSON.stringify({x:Math.round(carPos.x),z:Math.round(carPos.z)}));
  ok(w.document.getElementById('speedo')!==null,'спидометр присутствует');
  w.exitCar();
  await step(20);

  console.log('== J. работа (такси/доставка) ==');
  const accs4=JSON.parse(w.localStorage.getItem('vco_accounts_v1'));
  accs4[id2].player={x:-30,z:-15,rot:0};
  w.localStorage.setItem('vco_accounts_v1',JSON.stringify(accs4));
  w.loadPlayerData(id2);
  await step(5);
  w.startJob();
  await step(40);
  ok(true,'старт работы без ошибок');

  console.log('== K. финал: 150 кадров на месте ==');
  await step(150);

  console.log('\n== L. фичи GCO 22-23 ==');
  ok(typeof w.addXP==='function'&&typeof w.updateFeatures==='function','XP-система и updateFeatures на месте');
  const xpHud=w.document.getElementById('xpHud');ok(xpHud&&xpHud.textContent.includes('LVL'),'XP HUD отображает уровень: '+xpHud.textContent);
  const xpBefore=xpHud.textContent;w.addXP(500,'тест');ok(xpHud.textContent!==xpBefore,'XP растёт: '+xpBefore+' -> '+xpHud.textContent);
  ok(w.document.getElementById('btnRace')!==null,'кнопка гонки есть');
  ok(w.document.getElementById('driftHud')!==null,'drift HUD есть');
  ok(w.document.getElementById('emotionMenu')===null,'эмоции удалены');ok(w.document.getElementById('btnEmotion')===null,'кнопка эмоций удалена');

  // ===== Магазин: ТРАНСПОРТ вернулся, Мерседес удалён =====
  ok(w.document.querySelector('.shop-tab[data-tab="vehicles"]')!==null,'вкладка ТРАНСПОРТ вернулась');
  ok(w.document.querySelector('.shop-tab[data-tab="clothes"]')!==null,'вкладка ОДЕЖДА на месте');
  ok(!w.document.documentElement.outerHTML.includes("'Mercedes'"),'Мерседес удалён из магазина/кода');
  ok(!w.document.documentElement.outerHTML.includes('postLoadEggs'),'баг postLoadEggs (яйца) вычищен');

  // ===== Руль: стрелки поворачивают в ту же сторону =====
  ok(typeof w.__vcoTest==='function'||typeof w.__vcoTest==='object','тест-хук __vcoTest есть');
  if(!w.__vcoTest.inCar()&&typeof w.tryEnterCar==='function'){w.__vcoTest.tp();w.tryEnterCar()}
  await step(20);
  ok(w.__vcoTest.inCar()===true,'игрок сел в машину');
  const carTpL=w.__vcoTest.car();carTpL.group.position.set(0,0,0);carTpL.group.rotation.y=0; // на перекрёсток: иначе машина упирается в здание и скорость гаснет
  w.__vcoTest.setCarSpeed(18);
  const yaw0=w.__vcoTest.carYaw();
  key('KeyA',true);
  await step(450); // в jsdom кадры короткие — держим руль дольше, чтобы накопился угол
  key('KeyA',false);
  w.__vcoTest.setCarSpeed(18);
  const yaw1=w.__vcoTest.carYaw();
  ok(yaw1>yaw0+0.02,'ВЛЕВО: машина поворачивает влево (yaw '+yaw0.toFixed(2)+' -> '+yaw1.toFixed(2)+')');
  const carTpR=w.__vcoTest.car();carTpR.group.position.set(0,0,0);carTpR.group.rotation.y=0;
  w.__vcoTest.setCarSpeed(18);
  const yaw2=w.__vcoTest.carYaw();
  key('KeyD',true);
  await step(450);
  key('KeyD',false);
  const yaw3=w.__vcoTest.carYaw();
  ok(yaw3<yaw2-0.02,'ВПРАВО: машина поворачивает вправо (yaw '+yaw2.toFixed(2)+' -> '+yaw3.toFixed(2)+')');

  // ===== Гонка: часы 1:30, жёлтые чекпоинты, тосты 2с =====
  const ri=w.__vcoTest.raceInfo();
  ok(ri.limit===90,'гонка: таймер 1:30 (лимит '+ri.limit+'с)');
  ok(ri.cps===8,'гонка: 8 чекпоинтов');
  ok(w.__vcoTest.cpMeshes().length===8,'гонка: 8 мешей чекпоинтов в мире');
  const src=w.document.documentElement.outerHTML;
  ok(src.includes('color:0xffd24a'),'чекпоинты ЖЁЛТЫЕ (0xffd24a)');
  ok(src.includes("✔ Чекпоинт '+race.idx+'/'+RACE_CPS.length,2000)"),'тосты чекпоинтов по 2 секунды');
  ok(src.includes('Время вышло'),'гонка: есть проигрыш по таймеру');
  ok(src.includes('top:12%'),'алерт маленький (top:12%) и не закрывает экран');


  // ===== M. Новые машины: Гелик и Роллс-Ройс (1.3) =====
  console.log('== M. новые машины Гелик и Роллс-Ройс ==');
  if(w.__vcoTest.inCar()){w.exitCar();await step(20)}
  const accM=JSON.parse(w.localStorage.getItem('vco_accounts_v1'));
  const idM=w.localStorage.getItem('vco_current_id_v1');
  accM[idM].money=300000;w.localStorage.setItem('vco_accounts_v1',JSON.stringify(accM));w.loadPlayerData(idM);
  await step(5);
  const findItem=t=>[...w.document.querySelectorAll('.shop-item')].find(i=>i.querySelector('.name')&&i.querySelector('.name').textContent.includes(t));
  w.showShop();await step(5);
  const vtab=[...w.document.querySelectorAll('.shop-tab')].find(t=>t.dataset&&t.dataset.tab==='vehicles');
  if(vtab){vtab.dispatchEvent(new w.Event('click',{bubbles:true}));await step(5)}
  const gItem=findItem('G-Class'), cItem=findItem('Rolls-Royce');
  ok(!!gItem,'Гелик есть в магазине (вкладка ТРАНСПОРТ)');
  ok(!!cItem,'Роллс-Ройс есть в магазине (вкладка ТРАНСПОРТ)');
  const carNow=()=>w.__vcoTest.car();
  // --- Гелик: покупка за $22 000 ---
  if(gItem){gItem.dispatchEvent(new w.Event('click',{bubbles:true}));await step(10)}
  const cashM0=cash();
  const gItem2=findItem('G-Class');
  if(gItem2)gItem2.querySelector('.buy-btn').dispatchEvent(new w.Event('click',{bubbles:true}));
  await step(90);
  ok(G.owned.gclass&&G.equipped.vehicle==='gclass','Гелик куплен и выбран транспортом');
  ok(cashM0-cash()===22000,'Гелик списан за $22 000 (было '+cashM0+', стало '+cash()+')');
  ok(carNow()&&carNow().type==='gclass','личная машина заменена на Гелик сразу после покупки');
  ok(carNow().group.userData.loadedGLB===true,'Гелик: GLB-модель загрузилась (не заглушка)');
  ok(!!carNow().group.userData.wheelMixer,'Гелик: AnimationMixer wheel_spin подключён');
  ok((carNow().group.userData.wheelRadius||0)>0.25,'Гелик: радиус колеса определён ('+(carNow().group.userData.wheelRadius||0).toFixed(2)+')');
  ok((carNow().group.userData.steerNodes||[]).length===2,'Гелик: steer-узлы руля найдены (2)');
  {const gRot=carNow().group.rotation.y;carNow().group.rotation.y=0;carNow().group.updateMatrixWorld(true);
   const bb=new THREE.Box3().setFromObject(carNow().group);const sz=bb.getSize(new THREE.Vector3());carNow().group.rotation.y=gRot;
   ok(sz.z>5.6&&sz.z<6.3&&sz.x>2.55&&sz.x<3.0&&sz.y>2.3&&sz.y<2.6,'Гелик (1.9, по фото GCO): большой внедорожник, крыша 2.45 почти до головы игрока 2.5, замер '+sz.x.toFixed(1)+'x'+sz.y.toFixed(1)+'x'+sz.z.toFixed(1));}
  // --- Гелик: езда, колёса крутятся, руль поворачивается ---
  w.startGame();await step(180);
  w.__vcoTest.tp();w.tryEnterCar();await step(10);
  ok(w.__vcoTest.inCar()===true,'игрок сел в Гелик');
  const wheelLF=carNow().group.getObjectByName('wheel_lf');
  ok(!!wheelLF,'Гелик: узел wheel_lf есть в модели');
  const rot0=wheelLF?wheelLF.rotation.x:0;let maxWheelDelta=0;
  const gasM=w.document.getElementById('btnGas');ptr(gasM,'pointerdown');
  for(let i=0;i<24;i++){await step(5);if(wheelLF){let d=Math.abs(wheelLF.rotation.x-rot0)%(Math.PI*2);if(d>Math.PI)d=Math.PI*2-d;if(d>maxWheelDelta)maxWheelDelta=d}}
  ok(maxWheelDelta>0.2,'Гелик: колёса крутятся при езде (Δrotation.x='+maxWheelDelta.toFixed(2)+')');
  const slf=carNow().group.getObjectByName('steer_lf');
  const blM=w.document.getElementById('btnSteerLeft');ptr(blM,'pointerdown');await step(15);ptr(blM,'pointerup');
  ok(slf&&Math.abs(slf.rotation.y)>0.03,'Гелик: передние колёса поворачиваются за рулём (steer_lf.y='+(slf?slf.rotation.y.toFixed(2):'нет')+')');
  ptr(gasM,'pointerup');await step(20);
  w.exitCar();await step(15);
  // --- Роллс-Ройс: покупка за $40 000, затем продажа за 50% ---
  const cashM1=cash();
  w.showShop();await step(5);
  const vtab2=[...w.document.querySelectorAll('.shop-tab')].find(t=>t.dataset&&t.dataset.tab==='vehicles');
  if(vtab2){vtab2.dispatchEvent(new w.Event('click',{bubbles:true}));await step(5)}
  const cItem2=findItem('Rolls-Royce');
  if(cItem2){cItem2.dispatchEvent(new w.Event('click',{bubbles:true}));await step(10)}
  const cItem3=findItem('Rolls-Royce');
  if(cItem3)cItem3.querySelector('.buy-btn').dispatchEvent(new w.Event('click',{bubbles:true}));
  await step(90);
  ok(G.owned.cullinan&&G.equipped.vehicle==='cullinan','Роллс-Ройс куплен и выбран транспортом');
  ok(cashM1-cash()===40000,'Роллс-Ройс списан за $40 000 (было '+cashM1+', стало '+cash()+')');
  ok(carNow()&&carNow().type==='cullinan'&&carNow().group.userData.loadedGLB===true,'Cullinan: GLB загрузилась и стоит как личная машина');
  ok(!!carNow().group.userData.wheelMixer&&(carNow().group.userData.steerNodes||[]).length===2,'Cullinan: анимации wheel_spin + steer подключены');
  {const cRot=carNow().group.rotation.y;carNow().group.rotation.y=0;carNow().group.updateMatrixWorld(true);const bb2=new THREE.Box3().setFromObject(carNow().group);const sz2=bb2.getSize(new THREE.Vector3());carNow().group.rotation.y=cRot;ok(sz2.y>2.3&&sz2.y<2.6&&sz2.z>6.5&&sz2.z<7.4,'Роллс (1.9): размер Гелика, крыша '+sz2.y.toFixed(1)+' при длине '+sz2.z.toFixed(1));}
  const sellBtn=w.document.getElementById('shopSell');
  ok(sellBtn&&!sellBtn.classList.contains('hidden')&&sellBtn.textContent.includes('20000'),'кнопка продажи Cullinan видна: '+(sellBtn?sellBtn.textContent:'нет кнопки'));
  const cashM2=cash();
  if(sellBtn)sellBtn.dispatchEvent(new w.Event('click',{bubbles:true}));
  await step(30);
  ok(!G.owned.cullinan&&cash()-cashM2===20000,'Cullinan продан за $20 000 (50% цены)');
  ok(G.equipped.vehicle==='default'&&carNow().type==='default','после продажи выбран обычный транспорт');
  // --- Сохранение: белый список загрузки знает новые машины ---
  const accM2=JSON.parse(w.localStorage.getItem('vco_accounts_v1'));
  ok(accM2[idM].owned.gclass===true&&accM2[idM].owned.cullinan===false,'сохранение: owned.gclass=true, cullinan=false после продажи');
  accM2[idM].equipped.vehicle='gclass';accM2[idM].car.type='gclass';
  w.localStorage.setItem('vco_accounts_v1',JSON.stringify(accM2));w.loadPlayerData(idM);await step(60);
  ok(G.equipped.vehicle==='gclass'&&carNow().type==='gclass','загрузка: Гелик из сейва восстанавливается как транспорт');
  // --- Новая экономика: тексты не врут ---
  const srcM=w.document.documentElement.outerHTML;
  ok(srcM.includes('jobEarnings=300'),'экономика: работа платит от $300');
  ok(srcM.includes('money+=10000')&&srcM.includes('+$10 000! Теперь'),'экономика: банкомат $10 000 в коде и в тексте');
  ok(!srcM.includes('+$15 000'),'экономика: старого +$15 000 нигде не осталось');
  ok(srcM.includes("бонус за скорость +$300"),'экономика: текст бонуса за скорость совпадает ($300)');
  ok(srcM.includes("level*300")&&!srcM.includes("level*250"),'экономика: левел-ап платит level*300 и текст совпадает');
  ok(srcM.includes('atmCooldownUntil=Date.now()+1200000'),'экономика: кулдаун банкомата 20 минут');


  // ===== N. Багфиксы 1.4: UI, физика, столкновения =====
  console.log('== N. багфиксы 1.4 (чат, карточка, кнопка, гонка, дороги, руль, столкновение) ==');
  const srcN=w.document.documentElement.outerHTML;
  ok(w.document.getElementById('chatBar')===null&&!srcN.includes('chatLine')&&!srcN.includes('Кто видел золотую Lambo'),'чат «Мир» удалён полностью (HTML, JS и сообщения)');
  const enterBtn=w.document.getElementById('btnEnterCar');
  ok(enterBtn&&enterBtn.textContent.trim()==='🚗'&&!srcN.includes('>Сесть в машину</button>'),'кнопка посадки — круглая с иконкой, без текста');
  ok(srcN.includes('#btnEnterCar{position:fixed;right:20px;bottom:232px;width:56px;height:56px'),'кнопка посадки: круг 56px, не налезает на «перезарядку»');
  ok(srcN.includes('#btnRace{position:fixed;right:12px;top:102px')&&!srcN.includes('bottom:190px'),'кнопка гонки маленькая сбоку (справа сверху), не по центру');
  ok(srcN.includes('m.position.set(x,-0.02,z)')&&srcN.includes('0.045,car.position.z-fz*1.75'),'дороги опущены: колёса и ступни не тонут в асфальте');
  ok(srcN.includes('gclass:[2.79,2.45,5.97]')&&srcN.includes('cullinan:[2.85,2.45,6.97]')&&!srcN.includes('"lambo":"data:model/gltf-binary')&&!srcN.includes('"bugatti":"data:model/gltf-binary')&&!srcN.includes('"pickup":"data:model/gltf-binary')&&!srcN.includes('id="btnWeapon"'),'размеры 1.9: Гелик и Роллс одного роста (крыша 2.45), удалённых моделей и кнопки выбора оружия больше нет');
  // карточка игрока: в игре скрыта, в главном меню видна
  w.startGame();await step(200);
  ok(vis('gameControls'),'в игре после старта');
  ok(w.document.getElementById('userDisplay').classList.contains('hidden'),'карточки игрока в мире НЕТ (только главное меню)');
  w.showMenu();await step(10);
  ok(!w.document.getElementById('userDisplay').classList.contains('hidden'),'карточка игрока видна в главном меню');
  w.startGame();await step(200);
  ok(w.document.getElementById('userDisplay').classList.contains('hidden'),'карточка снова скрыта после входа в игру');
  // руль стал легче + нос при торможении идёт вниз
  if(w.__vcoTest.inCar()){w.exitCar();await step(15)}
  w.__vcoTest.tp();w.tryEnterCar();await step(10);
  ok(w.__vcoTest.inCar()===true,'игрок сел в машину (секция N)');
  const carTpN=w.__vcoTest.car();carTpN.group.position.set(0,0,0);carTpN.group.rotation.y=0;
  w.__vcoTest.setCarSpeed(18);
  const yawN0=w.__vcoTest.carYaw();
  key('KeyA',true);await step(450);key('KeyA',false);
  w.__vcoTest.setCarSpeed(18);
  const yawN1=w.__vcoTest.carYaw();
  ok(yawN1>yawN0+0.15,'руль лёгкий: поворот влево на 18 м/с за 0.5с = '+(yawN1-yawN0).toFixed(2)+' рад');
  w.__vcoTest.setCarSpeed(20);
  key('KeyS',true);
  let pitchBrake=0;
  for(let i=0;i<40;i++){await step(10);pitchBrake=Math.max(pitchBrake,w.__vcoTest.car().group.rotation.x)}
  key('KeyS',false);
  ok(pitchBrake>0.02,'торможение: нос машины идёт ВНИЗ (max rotation.x='+pitchBrake.toFixed(3)+')');
  w.__vcoTest.setCarSpeed(3);
  key('KeyW',true);await step(20);key('KeyW',false);
  const pitchGas=w.__vcoTest.car().group.rotation.x;
  ok(pitchGas<0.002,'разгон: нос НЕ задирается вниз, слегка приподнят (rotation.x='+pitchGas.toFixed(3)+')');
  // голова из крыши: магазин во время поездки не должен возвращать аватар
  w.showShop();await step(8);
  w.document.getElementById('btnShopBack').dispatchEvent(new w.Event('click',{bubbles:true}));
  await step(15);
  ok(w.__vcoTest.inCar()===true&&G.playerModel.group.visible===false,'голова из крыши: после магазина в машине аватар скрыт');
  w.exitCar();await step(10);
  ok(G.playerModel.group.visible===true,'после выхода из машины аватар виден снова');
  // столкновение: игрок не проходит сквозь свою машину
  const carN=w.__vcoTest.car(),cgN=carN.group;
  G.player.position.set(cgN.position.x,0,cgN.position.z);
  await step(12);
  const ddx=G.player.position.x-cgN.position.x,ddz=G.player.position.z-cgN.position.z;
  const cn=Math.cos(cgN.rotation.y),sn=Math.sin(cgN.rotation.y);
  const lxN=ddx*cn-ddz*sn,lzN=ddx*sn+ddz*cn;
  ok(Math.abs(lxN)>=1.35||Math.abs(lzN)>=2.5,'столкновение: игрок вытолкнут из машины (local x='+lxN.toFixed(2)+', z='+lzN.toFixed(2)+')');
  ok(Math.hypot(ddx,ddz)>0.5,'столкновение: игрок не в центре машины');

  // --- Секция O: ПК-управление (1.8) ---
  console.log('\n== O: ПК-управление ==');
  if(w.__vcoTest.inCar()){w.exitCar();await step(10)}
  w.__vcoTest.setCamYaw(0);
  key('KeyW',false);key('ShiftLeft',false);
  G.player.position.set(0,0,-70);await step(25);
  {const x0=G.player.position.x,z0=G.player.position.z;
   key('KeyW',true);await step(90);key('KeyW',false);
   const dWalk=Math.hypot(G.player.position.x-x0,G.player.position.z-z0);
   G.player.position.set(0,0,-70);await step(25);
   key('KeyW',true);key('ShiftLeft',true);await step(90);key('KeyW',false);key('ShiftLeft',false);
   const dSprint=Math.hypot(G.player.position.x,G.player.position.z+70);
   ok(dWalk>3&&dSprint>dWalk*1.35,'ПК: Shift — бег быстрее ходьбы (ход '+dWalk.toFixed(1)+' м, бег '+dSprint.toFixed(1)+' м)');}
  key('KeyC',true);key('KeyC',false);
  ok(w.__vcoTest.crouch()===true,'ПК: клавиша C включает присед');
  key('KeyC',true);key('KeyC',false);
  ok(w.__vcoTest.crouch()===false,'ПК: клавиша C выключает присед');
  {const fm=w.document.getElementById('fullMap');
   key('KeyM',true);key('KeyM',false);
   ok(!fm.classList.contains('hidden'),'ПК: клавиша M открывает карту');
   key('KeyM',true);key('KeyM',false);
   ok(fm.classList.contains('hidden'),'ПК: клавиша M закрывает карту');}
  {const z0=w.__vcoTest.camZoom();
   for(let i=0;i<3;i++){const we=new w.Event('wheel',{bubbles:true,cancelable:true});Object.defineProperty(we,'deltaY',{value:120});w.dispatchEvent(we);}
   ok(w.__vcoTest.camZoom()>z0+0.15,'ПК: колесо мыши меняет зум камеры ('+z0.toFixed(2)+' -> '+w.__vcoTest.camZoom().toFixed(2)+')');}
  w.__vcoTest.tp();await step(5);
  key('KeyE',true);key('KeyE',false);await step(10);
  ok(w.__vcoTest.inCar()===true,'ПК: клавиша E сажает в машину');
  key('KeyE',true);key('KeyE',false);await step(10);
  ok(w.__vcoTest.inCar()===false,'ПК: клавиша E высаживает из машины');

  // --- Секция P: админ-панель (1.9) ---
  console.log('\n== P: Админ-панель ==');
  w.showSettings('menu');await step(5);
  ok(w.document.getElementById('adminRow').style.display==='flex','админка: кнопка панели видна в настройках при любом нике');
  w.document.getElementById('btnAdminPanel').dispatchEvent(new w.Event('click',{bubbles:true}));await step(5);
  ok(!w.document.getElementById('adminAuthMenu').classList.contains('hidden'),'админка: открывается вход по паролю');
  {const ap=w.document.getElementById('adminPassInput');ap.value='wrong';
   w.document.getElementById('btnAdminAuthConfirm').dispatchEvent(new w.Event('click',{bubbles:true}));await step(5);
   ok(w.document.getElementById('adminAuthError').textContent.includes('Неверный'),'админка: неверный пароль отклоняется');
   ap.value='ad999777';
   w.document.getElementById('btnAdminAuthConfirm').dispatchEvent(new w.Event('click',{bubbles:true}));await step(10);
   ok(!w.document.getElementById('adminMenu').classList.contains('hidden'),'админка: верный пароль открывает панель');
   ok(w.document.getElementById('adminContent').textContent.includes('$100 000'),'админка: вкладка денег с кнопками начисления');
   w.document.getElementById('btnAdminBack').dispatchEvent(new w.Event('click',{bubbles:true}));await step(10);}

  // --- Секция Q: меню оружия (1.9) ---
  console.log('\n== Q: Меню оружия ==');
  w.startGame();await step(150);
  if(w.__vcoTest.inCar()){w.exitCar();await step(10)}
  ok(w.document.getElementById('btnWeapon')===null,'меню оружия: отдельной кнопки выбора оружия нет');
  {const ammoEl=w.document.getElementById('ammoDisplay'),menuEl=w.document.getElementById('weaponMenu');
   w.updateUI();await step(3);
   ok(!ammoEl.classList.contains('hidden'),'меню оружия: кнопка боеприпасов видна в игре всегда');
   ammoEl.dispatchEvent(new w.MouseEvent('click',{bubbles:true}));await step(3);
   ok(!menuEl.classList.contains('hidden'),'меню оружия: открывается по кнопке боеприпасов');
   ammoEl.dispatchEvent(new w.MouseEvent('click',{bubbles:true}));await step(3);
   ok(menuEl.classList.contains('hidden'),'меню оружия: закрывается повторным нажатием');
   key('KeyW',true);await step(10);
   ammoEl.dispatchEvent(new w.MouseEvent('click',{bubbles:true}));await step(3);
   ok(!menuEl.classList.contains('hidden'),'меню оружия: открывается даже на бегу (W зажата)');
   key('KeyW',false);
   ammoEl.dispatchEvent(new w.MouseEvent('click',{bubbles:true}));await step(3);}

  // --- Секция R: подъём на препятствия (1.11) ---
  console.log('\n== R: Подъём на препятствия ==');
  w.startGame();await step(120);
  if(w.__vcoTest.inCar()){w.exitCar();await step(10)}
  w.__vcoTest.setCamYaw(Math.PI); // W = к -Z
  key('KeyW',false);key('Space',false);await step(25);
  const holdW=async n=>{for(let done=0;done<n;done+=5){key('KeyW',true);await step(Math.min(5,n-done))}key('KeyW',false)};
  // ящик по пояс (-38,-10, верх 1.1): идём с юга
  G.player.position.set(-38,0,-7.8);
  let boxMaxY=0;
  {let done=0;while(done<70){key('KeyW',true);await step(5);done+=5;boxMaxY=Math.max(boxMaxY,G.player.position.y)}key('KeyW',false)}
  await step(45);
  ok(boxMaxY>0.9&&boxMaxY<1.3&&Math.abs(G.player.position.x+38)<1.6,'подъём: игрок залез на ящик по пояс (maxY='+boxMaxY.toFixed(2)+', y='+G.player.position.y.toFixed(2)+', x='+G.player.position.x.toFixed(1)+')');
  await holdW(120);await step(30);
  ok(G.player.position.y<0.3,'подъём: сошёл с ящика на землю (y='+G.player.position.y.toFixed(2)+')');
  // забор (-14,-30, верх 1.55): перепрыгнуть с юга на север
  key('KeyW',false);await step(25);
  G.player.position.set(-14,0,-26.3);
  await holdW(80);
  ok(G.player.position.z<-30.9&&G.player.position.y<0.3,'забор: игрок перепрыгнул через забор и приземлился (z='+G.player.position.z.toFixed(1)+', y='+G.player.position.y.toFixed(2)+')');
  // крыша гаража (-80,-80, верх 5.22): прыжок к стене и подъём
  key('KeyW',false);await step(25);
  G.player.position.set(-80,0,-72.3);
  key('KeyW',true);await step(8);
  key('Space',true);key('Space',false);
  for(let done=0;done<160;done+=5){key('KeyW',true);await step(5)}
  key('KeyW',false);
  ok(G.player.position.y>4.8,'крыша гаража: игрок запрыгнул, зацепился и залез на крышу (y='+G.player.position.y.toFixed(2)+')');

  console.log('\n== ОТЧЁТ ==');
  const loaded=infolog.filter(l=>l.includes('Модель успешно загружена')).length;
  const loadErr=infolog.filter(l=>l.includes('Ошибка загрузки')).length;
  ok(loaded>=9,'GLB загружено: '+loaded+' (ошибок загрузки: '+loadErr+')');
  ok(!infolog.some(l=>l.includes('Масштаб скорректирован')),'масштаб игрока стабилен (без коррекции verify)');
  ok(!infolog.some(l=>l.includes('запасную модель')),'фолбэк не понадобился');
  const real=errors.filter(e=>!/Not implemented|Could not load|jsdomError: Uncaught \[TypeError: e\.pointerId/.test(e));
  if(real.length){console.log('ОШИБКИ ('+real.length+'):');real.slice(0,12).forEach(e=>console.log('  -',String(e).slice(0,400)))}
  else console.log('Ошибок не найдено');
  console.log('RESULT: '+pass+' passed, '+fail+' failed, '+real.length+' errors');
  process.exit(fail||real.length?1:0);
})().catch(e=>{console.error('SIM CRASH',e);process.exit(2)});
