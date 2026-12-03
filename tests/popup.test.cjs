const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../extension/popup.js'),'utf8');
const markup=fs.readFileSync(path.join(__dirname,'../extension/popup.html'),'utf8');
const ids=['state','statusIndicator','enabled','count','restored','updated','ownIndex','ownAudio','ownVersion','ownStatus','error','refresh','open','themeEnabled','themeState','themeCaption','themeStatusIndicator','modeCover','modePulse','modeOrbit','stageIntensity','intensityValue','stageParticles','stageCapture','stageHint','stageError','waveDiagnostics','diagnosticsState','diagnosticReport'];
function fixture(overrides={}){
  const events=new Map(),elements=new Map(ids.map(id=>[id,{
    checked:false,disabled:false,hidden:false,textContent:'',value:'',dataset:{},attrs:{},
    focus(){this.focused=true},select(){this.selected=true},
    setAttribute(k,v){this.attrs[k]=v},removeAttribute(k){delete this.attrs[k]},
    addEventListener(type,fn){events.set(id+':'+type,fn)}
  }]));
  const calls=[],tabs=[],messages=[],closed={n:0},storageCalls=[],storageListeners=[],clipboard=[];
  let pollCallback=null;
  const timer=(fn,ms)=>ms===1800?(pollCallback=fn,'poll'):setTimeout(fn,ms);
  const clearTimer=id=>id==='poll'?(pollCallback=null):clearTimeout(id);
  const stored={...overrides.initialStorage};
  const setPreference=(key,value)=>{const oldValue=stored[key];stored[key]=value;for(const listener of storageListeners)listener({[key]:{oldValue,newValue:value}},'local')};
  const storageChange=value=>setPreference('themeEnabled',value);
  let captureActive=false;
  const data={ok:true,enabled:false,count:2518,restored:242,updated:Date.UTC(2026,11,2,12)};
  const chrome={
    storage:{local:{
      get:async keys=>{storageCalls.push({type:'get',keys:[...keys]});return overrides.getStorage?overrides.getStorage(keys):{...stored}},
      set:async values=>{storageCalls.push({type:'set',values:{...values}});if(overrides.setStorage)await overrides.setStorage(values);for(const [key,value] of Object.entries(values))setPreference(key,value)}
    },onChanged:{addListener:fn=>storageListeners.push(fn)}},
    runtime:{sendMessage:async msg=>{
      calls.push({...msg});
      if(overrides.runtime)return overrides.runtime(msg,data);
      if(msg.type==='toggle')data.enabled=msg.enabled;
      if(msg.type.startsWith('stage-capture-')){
        if(msg.type==='stage-capture-start')captureActive=true;
        if(msg.type==='stage-capture-stop')captureActive=false;
        return {ok:true,active:captureActive,tabId:msg.tabId,captureSupported:true};
      }
      return {...data};
    }},
    tabs:{
      query:overrides.query|| (async()=>[{id:11}]),
      sendMessage:async (id,msg)=>{messages.push({id,msg:{...msg}});return overrides.sendTab?overrides.sendTab(id,msg):msg.type==='native-theme-status'?{ok:true,fullscreen:false,wave:false,cover:false,theme:true,backdrop:false}:msg.type==='native-wave-diagnostics'?{ok:true,report:'wave: yes'}:{ok:true}},
      create:async msg=>{tabs.push({...msg});return overrides.create?overrides.create(msg):{id:12}}
    }
  };
  const ctx=vm.createContext({document:{getElementById:id=>elements.get(id),visibilityState:overrides.visible?'visible':'hidden'},chrome,URL,setTimeout:timer,clearTimeout:clearTimer,navigator:{clipboard:{writeText:async report=>{if(overrides.copy)await overrides.copy(report);clipboard.push(report)}}},window:{close(){closed.n++}}});
  vm.runInContext(source,ctx,{filename:'popup.js'});
  return {elements,calls,tabs,messages,closed,data,storageCalls,stored,storageChange,setPreference,clipboard,
    flush:()=>new Promise(resolve=>setImmediate(resolve)),
    tickPoll:async()=>{const fn=pollCallback;pollCallback=null;if(fn)await fn();},
    fire:(id,type)=>events.get(id+':'+type)()
  };
}
test('popup retains expected DOM IDs and displays startup status/readable database metrics',async()=>{
  for(const id of ids)assert.ok(markup.includes('id="'+id+'"'),id);
  const f=fixture();await f.flush();
  assert.equal(f.calls[0].type,'status');
  assert.equal(f.elements.get('state').textContent,'Выключено');
  assert.equal(f.elements.get('statusIndicator').dataset.state,'inactive');
  assert.equal(f.elements.get('count').textContent,new Intl.NumberFormat('ru-RU').format(2518));
  assert.equal(f.elements.get('restored').textContent,'242');
  assert.equal(f.elements.get('updated').dateTime,new Date(f.data.updated).toISOString());
  assert.equal(f.elements.get('refresh').disabled,true);
  assert.equal(f.elements.get('open').disabled,true);
});
test('own data status does not confuse indexed IDs with playable audio',async()=>{
  const f=fixture({runtime:(msg,data)=>({...data,enabled:true,count:2589,ownIndexCount:2556,ownAudioCount:0,ownVersion:'0.2.0',ownState:'ready'})});
  await f.flush();
  assert.equal(f.elements.get('count').textContent,new Intl.NumberFormat('ru-RU').format(2589));
  assert.equal(f.elements.get('ownIndex').textContent,new Intl.NumberFormat('ru-RU').format(2556));
  assert.equal(f.elements.get('ownAudio').textContent,'0');
  assert.equal(f.elements.get('ownVersion').textContent,'v0.2.0');
  assert.match(f.elements.get('ownStatus').textContent,/резерв/i);
  assert.match(markup,/href="https:\/\/github\.com\/Iakovyt\/Yandex-Music-UnCensored-Data"/);
});
test('own database status handles absent, cached and partially loaded fields',async()=>{
  const f=fixture();await f.flush();
  assert.equal(f.elements.get('ownIndex').textContent,'—');
  assert.equal(f.elements.get('ownAudio').textContent,'—');
  assert.match(f.elements.get('ownStatus').textContent,/не проверена/i);
  const cached=fixture({runtime:(msg,data)=>({...data,enabled:true,ownIndexCount:2556,ownAudioCount:12,ownVersion:'0.2.1',ownState:'cached'})});
  await cached.flush();
  assert.equal(cached.elements.get('ownAudio').textContent,'12');
  assert.match(cached.elements.get('ownStatus').textContent,/кэш/i);
  const partial=fixture({runtime:(msg,data)=>({...data,enabled:true,ownIndexCount:2556,ownAudioCount:0,ownVersion:'0.2.0',ownState:'partial'})});
  await partial.flush();
  assert.match(partial.elements.get('ownStatus').textContent,/частично/i);
  assert.match(partial.elements.get('ownStatus').textContent,/резерв/i);
});
test('popup toggle and refresh use existing message protocol and indicate loading',async()=>{
  let complete;
  const f=fixture({runtime:(msg,data)=>{
    if(msg.type==='toggle')data.enabled=msg.enabled;
    if(msg.type==='refresh')return new Promise(resolve=>{complete=resolve});
    return {...data};
  }});
  await f.flush();
  f.elements.get('enabled').checked=true;await f.fire('enabled','change');
  assert.equal(f.calls[1].type,'toggle');assert.equal(f.calls[1].enabled,true);
  assert.equal(f.elements.get('state').textContent,'Активно');
  assert.equal(f.elements.get('statusIndicator').dataset.state,'active');
  assert.equal(f.elements.get('refresh').disabled,false);
  const pending=f.fire('refresh','click');
  assert.equal(f.calls[2].type,'refresh');
  assert.equal(f.elements.get('state').textContent,'Обновляем каталог…');
  assert.equal(f.elements.get('refresh').attrs['aria-busy'],'true');
  assert.equal(f.elements.get('enabled').disabled,true);
  complete({...f.data,count:3000});await pending;
  assert.equal(f.elements.get('refresh').attrs['aria-busy'],'false');
  assert.equal(f.elements.get('count').textContent,new Intl.NumberFormat('ru-RU').format(3000));
});
test('popup open sends open-restored to the active tab and closes; fallback opens Yandex Music',async()=>{
  const direct=fixture();await direct.flush();
  direct.elements.get('enabled').checked=true;await direct.fire('enabled','change');
  await direct.fire('open','click');
  assert.deepEqual(direct.messages,[{id:11,msg:{kind:'open-restored'}}]);
  assert.equal(direct.closed.n,1);assert.equal(direct.tabs.length,0);
  const fallback=fixture({sendTab:async()=>({ok:false})});await fallback.flush();
  fallback.elements.get('enabled').checked=true;await fallback.fire('enabled','change');
  await fallback.fire('open','click');
  assert.deepEqual(fallback.tabs,[{url:'https://music.yandex.ru/'}]);
  assert.equal(fallback.closed.n,1);
});
test('popup rollback and error handling preserve last metrics and allow retry',async()=>{
  const f=fixture({runtime:(msg,data)=>msg.type==='toggle'?Promise.reject(Error('Нет связи')):{...data}});
  await f.flush();
  f.elements.get('enabled').checked=true;await f.fire('enabled','change');
  assert.equal(f.elements.get('enabled').checked,false);
  assert.equal(f.elements.get('count').textContent,new Intl.NumberFormat('ru-RU').format(2518));
  assert.equal(f.elements.get('error').hidden,false);
  assert.equal(f.elements.get('error').textContent,'Нет связи');
  assert.equal(f.elements.get('enabled').disabled,false);
  const broken=fixture({sendTab:async()=>({ok:false}),create:async()=>{throw Error('Не удалось открыть вкладку')}});
  await broken.flush();broken.elements.get('enabled').checked=true;await broken.fire('enabled','change');
  await broken.fire('open','click');
  assert.equal(broken.closed.n,0);
  assert.equal(broken.elements.get('open').disabled,false);
  assert.equal(broken.elements.get('error').textContent,'Не удалось открыть вкладку');
});

test('Atmosphere is on by default and stores explicit opt-out independent of anti-censor',async()=>{
  const f=fixture();await f.flush();
  assert.equal(f.elements.get('themeEnabled').checked,true);
  assert.equal(f.elements.get('themeEnabled').disabled,false);
  assert.equal(f.elements.get('themeState').textContent,'Включено');
  f.elements.get('themeEnabled').checked=false;await f.fire('themeEnabled','change');
  assert.equal(f.stored.themeEnabled,false);
  assert.deepEqual(f.storageCalls[1],{type:'set',values:{themeEnabled:false}});
  assert.equal(f.elements.get('themeState').textContent,'Выключено');
  assert.equal(f.elements.get('enabled').checked,false);
  assert.deepEqual(f.calls,[{type:'status'}]);
  f.elements.get('enabled').checked=true;await f.fire('enabled','change');
  assert.equal(f.elements.get('themeEnabled').checked,false);
  f.elements.get('enabled').checked=false;await f.fire('enabled','change');
  assert.equal(f.elements.get('themeEnabled').checked,false);
});
test('Atmosphere stored preference loads and external storage changes update its state',async()=>{
  const f=fixture({initialStorage:{themeEnabled:true}});await f.flush();
  assert.equal(f.elements.get('themeEnabled').checked,true);
  assert.equal(f.elements.get('themeState').textContent,'Включено');
  f.storageChange(false);
  assert.equal(f.elements.get('themeEnabled').checked,false);
  assert.equal(f.elements.get('themeState').textContent,'Выключено');
});
test('Atmosphere storage failure rolls back only theme and preserves retry liveness',async()=>{
  let fail=true;
  const f=fixture({initialStorage:{themeEnabled:true},setStorage:async()=>{if(fail)throw Error('Storage unavailable')}});
  await f.flush();f.elements.get('themeEnabled').checked=false;
  await f.fire('themeEnabled','change');
  assert.equal(f.elements.get('themeEnabled').checked,true);
  assert.equal(f.elements.get('themeEnabled').disabled,false);
  assert.equal(f.elements.get('themeState').textContent,'Не удалось сохранить');
  assert.equal(f.elements.get('themeStatusIndicator').dataset.state,'warning');
  assert.equal(f.elements.get('state').textContent,'Выключено');
  fail=false;f.elements.get('themeEnabled').checked=false;
  await f.fire('themeEnabled','change');
  assert.equal(f.stored.themeEnabled,false);
  assert.equal(f.elements.get('themeState').textContent,'Выключено');
});
test('Atmosphere can be enabled during catalog startup and recovered after storage read failure',async()=>{
  let complete;
  const f=fixture({runtime:()=>new Promise(resolve=>{complete=resolve}),getStorage:async()=>{throw Error('Read failed')}});
  await f.flush();assert.equal(f.elements.get('enabled').disabled,true);
  assert.equal(f.elements.get('themeEnabled').disabled,false);
  assert.equal(f.elements.get('themeState').textContent,'Не удалось прочитать');
  f.elements.get('themeEnabled').checked=true;await f.fire('themeEnabled','change');
  assert.equal(f.stored.themeEnabled,true);
  assert.equal(f.elements.get('themeState').textContent,'Включено');
  complete({...f.data});await f.flush();
  assert.equal(f.elements.get('themeEnabled').checked,true);
});

const musicTab=async()=>[{id:11,url:'https://music.yandex.ru/album/1'}];
test('mode selection explicitly enables Atmosphere in the same preference write',async()=>{
  const f=fixture({initialStorage:{themeEnabled:false}});await f.flush();
  assert.equal(f.elements.get('modeCover').attrs['aria-pressed'],'true');
  assert.equal(f.elements.get('stageIntensity').value,'65');
  assert.equal(f.elements.get('stageParticles').checked,false);
  await f.fire('modeOrbit','click');assert.equal(f.stored.stageMode,'orbit');
  assert.deepEqual(f.storageCalls[1],{type:'set',values:{stageMode:'orbit',themeEnabled:true}});
  assert.equal(f.stored.themeEnabled,true);
  assert.equal(f.elements.get('modeOrbit').attrs['aria-pressed'],'true');
  assert.equal(f.elements.get('modeCover').attrs['aria-pressed'],'false');
  f.elements.get('stageIntensity').value='110';
  await f.fire('stageIntensity','change');assert.equal(f.stored.stageIntensity,100);
  f.elements.get('stageParticles').checked=true;await f.fire('stageParticles','change');
  assert.equal(f.stored.stageParticles,true);
  assert.equal(f.elements.get('themeEnabled').checked,true);
  assert.deepEqual(f.calls,[{type:'status'}]);
  f.setPreference('stageMode','unknown');assert.equal(f.elements.get('modeCover').attrs['aria-pressed'],'true');
  f.setPreference('stageIntensity',22);assert.equal(f.elements.get('stageIntensity').value,'22');
});
test('popup does not offer a separate musical overlay or send its message',()=>{
  assert.doesNotMatch(markup,/id="stageOpen"|Отдельный музыкальный экран/);
  assert.doesNotMatch(source,/stage-open|openStage/);
  assert.match(markup,/Firefox не поддерживает захват звука вкладки/);
});
test('explicit sound button starts and stops native tab capture without opening stage',async()=>{
  const f=fixture({query:musicTab,initialStorage:{themeEnabled:false}});await f.flush();
  await f.fire('stageCapture','click');
  assert.deepEqual(f.calls.at(-1),{type:'stage-capture-start',tabId:11});
  assert.ok(f.messages.length>=1&&f.messages.every(({id,msg})=>id===11&&msg.type==='native-theme-status'));
  assert.equal(f.stored.themeEnabled,true);
  assert.equal(f.elements.get('stageCapture').textContent,'Отключить звук');
  assert.equal(f.elements.get('themeEnabled').checked,true);
  assert.equal(f.elements.get('enabled').checked,false);
  await f.fire('stageCapture','click');
  assert.deepEqual(f.calls.at(-1),{type:'stage-capture-stop',tabId:11});
  assert.equal(f.elements.get('stageCapture').textContent,'Подключить звук');
});
test('music stage and capture reject non-Yandex active tabs',async()=>{
  const f=fixture({query:async()=>[{id:11,url:'https://music.yandex.ru.evil.invalid/'}]});await f.flush();
  assert.equal(f.elements.get('stageCapture').disabled,true);
  await f.fire('stageCapture','click');
  assert.equal(f.stored.themeEnabled,undefined);
  assert.equal(f.messages.length,0);
  assert.deepEqual(f.calls,[{type:'status'}]);
});
test('unsupported Firefox tab capture is disabled with an explanatory status',async()=>{
  const f=fixture({query:musicTab,runtime:(msg,data)=>msg.type==='stage-capture-status'?
    {ok:false,active:false,tabId:11,captureSupported:false,error:'Захват звука вкладки этим браузером не поддерживается'}:{...data}});
  await f.flush();
  assert.equal(f.elements.get('stageCapture').disabled,true);
  assert.match(f.elements.get('stageHint').textContent,/не поддерживается/i);
});
test('stage preference write failure rolls back only the relevant value',async()=>{
  const f=fixture({initialStorage:{themeEnabled:false},setStorage:async()=>{throw Error('Storage unavailable')}});await f.flush();
  await f.fire('modePulse','click');
  assert.equal(f.elements.get('themeEnabled').checked,false);
  assert.equal(f.elements.get('modeCover').attrs['aria-pressed'],'true');
  assert.equal(f.elements.get('stageError').hidden,false);
  assert.equal(f.elements.get('modePulse').disabled,false);
});
test('capture failure shows error and allows retry',async()=>{
  const f=fixture({query:musicTab,runtime:(msg,data)=>msg.type==='stage-capture-status'?
    {ok:true,active:false,tabId:11,captureSupported:true}:msg.type==='stage-capture-start'?
    {ok:false,active:false,tabId:11,captureSupported:true,error:'Нет разрешения'}:{...data}});
  await f.flush();await f.fire('stageCapture','click');
  assert.equal(f.elements.get('stageCapture').disabled,false);
  assert.equal(f.elements.get('stageCapture').textContent,'Подключить звук');
  assert.equal(f.elements.get('stageError').textContent,'Нет разрешения');
});

test('disabling Atmosphere clears the popup capture state while keeping anti-censor independent',async()=>{
  const f=fixture({query:musicTab});await f.flush();
  await f.fire('stageCapture','click');
  assert.equal(f.elements.get('stageCapture').attrs['aria-pressed'],'true');
  f.elements.get('themeEnabled').checked=false;
  await f.fire('themeEnabled','change');
  assert.equal(f.elements.get('stageCapture').attrs['aria-pressed'],'false');
  assert.equal(f.elements.get('enabled').checked,false);
});

test('explicit opt-out is retained until user picks a mode or enables Atmosphere',async()=>{
  const f=fixture({initialStorage:{themeEnabled:false,stageMode:'pulse'}});await f.flush();
  assert.equal(f.elements.get('themeEnabled').checked,false);
  assert.equal(f.elements.get('modePulse').attrs['aria-pressed'],'true');
  f.elements.get('stageIntensity').value='45';await f.fire('stageIntensity','change');
  assert.equal(f.stored.themeEnabled,false);
  assert.equal(f.elements.get('themeEnabled').checked,false);
  await f.fire('modePulse','click');
  assert.equal(f.stored.themeEnabled,true);
});

test('malformed stored Atmosphere preferences fail closed',async()=>{
  for(const malformed of [null,1,'true',{},[]]){
    const f=fixture({initialStorage:{themeEnabled:malformed}});await f.flush();
    assert.equal(f.elements.get('themeEnabled').checked,false);
    assert.equal(f.elements.get('themeState').textContent,'Выключено');
    f.setPreference('themeEnabled',undefined);
    assert.equal(f.elements.get('themeEnabled').checked,true);
  }
});

test('native player status is shown in the existing caption without opening an overlay',async()=>{
  for(const [response,expected] of [
    [{ok:true,fullscreen:true,wave:false,cover:true,theme:true,backdrop:false},'Обложка на фоне'],
    [{ok:true,fullscreen:true,wave:false,cover:false,theme:true,backdrop:false},'Обложку не удалось определить'],
    [{ok:true,fullscreen:false,wave:false,cover:false,theme:true,backdrop:false},'Обложку не удалось определить'],
    [undefined,'Обнови вкладку Яндекс Музыки'],
    [{ok:true,fullscreen:'true',wave:false,cover:false,theme:true,backdrop:false},'Обнови вкладку Яндекс Музыки']
  ]){
    const f=fixture({query:musicTab,sendTab:async()=>response});await f.flush();
    assert.deepEqual(f.messages,[{id:11,msg:{type:'native-theme-status'}}]);
    assert.equal(f.elements.get('themeCaption').textContent,expected);
    assert.equal(f.elements.get('stageCapture').disabled,false);
  }
  const rejected=fixture({query:musicTab,sendTab:async()=>{throw Error('Missing receiver')}});await rejected.flush();
  assert.equal(rejected.elements.get('themeCaption').textContent,'Обнови вкладку Яндекс Музыки');
  assert.equal(rejected.elements.get('stageCapture').disabled,false);
});
test('native player status is available even when capture status fails',async()=>{
  const f=fixture({query:musicTab,
    runtime:(msg,data)=>msg.type==='stage-capture-status'?Promise.reject(Error('Нет доступа')):{...data},
    sendTab:async()=>({ok:true,fullscreen:true,wave:false,cover:true,theme:true,backdrop:false})});
  await f.flush();
  assert.equal(f.elements.get('themeCaption').textContent,'Обложка на фоне');
  assert.equal(f.elements.get('stageError').textContent,'Нет доступа');
});

test('My Wave status distinguishes active, neutral, disabled and unrecognized backdrop',async()=>{
  for(const [fields,expected] of [
    [{},'Обложка на фоне'],
    [{cover:false},'Нейтральный фон · обложка не найдена'],
    [{theme:false},'Тема пока не применена'],
    [{backdrop:false},'Моя волна: фон не распознан']
  ]){
    const f=fixture({query:musicTab,sendTab:async()=>({ok:true,fullscreen:false,wave:true,cover:true,theme:true,backdrop:true,...fields})});
    await f.flush();
    assert.equal(f.elements.get('themeCaption').textContent,expected);
  }
  const optout=fixture({query:musicTab,initialStorage:{themeEnabled:false},sendTab:async()=>({ok:true,fullscreen:false,wave:true,cover:true,theme:true,backdrop:true})});
  await optout.flush();
  assert.equal(optout.elements.get('themeCaption').textContent,'Тема выключена');
});
test('diagnostics only copy requested local report and do not involve worker',async()=>{
  const f=fixture({query:musicTab});await f.flush();
  assert.equal(f.elements.get('waveDiagnostics').disabled,false);
  await f.fire('waveDiagnostics','click');
  assert.deepEqual(f.messages.at(-1),{id:11,msg:{type:'native-wave-diagnostics'}});
  assert.deepEqual(f.clipboard,['wave: yes']);
  assert.equal(f.elements.get('diagnosticReport').hidden,true);
  assert.equal(f.elements.get('diagnosticsState').textContent,'Скопировано');
  assert.deepEqual(f.calls,[{type:'status'},{type:'stage-capture-status',tabId:11}]);
});
test('diagnostics have selectable fallback for clipboard refusal and reject invalid reports',async()=>{
  const denied=fixture({query:musicTab,copy:async()=>{throw Error('Denied')}});await denied.flush();
  await denied.fire('waveDiagnostics','click');
  assert.equal(denied.elements.get('diagnosticReport').hidden,false);
  assert.equal(denied.elements.get('diagnosticReport').value,'wave: yes');
  assert.equal(denied.elements.get('diagnosticReport').selected,true);
  assert.equal(denied.elements.get('diagnosticsState').textContent,'Нажми Ctrl+C');
  assert.equal(denied.elements.get('waveDiagnostics').disabled,false);
  const invalid=fixture({query:musicTab,sendTab:async(id,msg)=>msg.type==='native-wave-diagnostics'?{ok:true,report:'x'.repeat(3501)}:{ok:true,fullscreen:false,wave:true,cover:true,theme:true,backdrop:true}});await invalid.flush();
  await invalid.fire('waveDiagnostics','click');
  assert.deepEqual(invalid.clipboard,[]);
  assert.equal(invalid.elements.get('diagnosticReport').hidden,true);
});
test('diagnostics are disabled and send nothing on non-Yandex tabs',async()=>{
  const f=fixture();await f.flush();
  assert.equal(f.elements.get('waveDiagnostics').disabled,true);
  await f.fire('waveDiagnostics','click');
  assert.deepEqual(f.messages,[]);
  assert.deepEqual(f.clipboard,[]);
});

test('general page status reports actual cover separately from neutral or missing',async()=>{
  const ready=fixture({query:musicTab,sendTab:async()=>({ok:true,fullscreen:false,wave:false,cover:true,theme:true,backdrop:false})});
  await ready.flush();
  assert.equal(ready.elements.get('themeCaption').textContent,'Обложка на фоне');
  assert.equal(ready.elements.get('waveDiagnostics').dataset.attention,'false');
  const missing=fixture({query:musicTab});await missing.flush();
  assert.equal(missing.elements.get('themeCaption').textContent,'Обложку не удалось определить');
  assert.equal(missing.elements.get('waveDiagnostics').dataset.attention,'true');
});
test('visible popup refreshes status after a track change and preset selection',async()=>{
  let cover=false;
  const f=fixture({query:musicTab,visible:true,sendTab:async()=>({ok:true,fullscreen:false,wave:true,cover,theme:true,backdrop:true})});
  await f.flush();
  assert.equal(f.elements.get('themeCaption').textContent,'Нейтральный фон · обложка не найдена');
  cover=true;await f.tickPoll();await f.flush();
  assert.equal(f.elements.get('themeCaption').textContent,'Обложка на фоне');
  cover=false;
  await f.fire('modePulse','click');await f.flush();
  assert.equal(f.elements.get('themeCaption').textContent,'Нейтральный фон · обложка не найдена');
  assert.equal(f.stored.stageMode,'pulse');
});
