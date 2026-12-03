const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const ext=path.join(__dirname,'../extension');
const read=f=>fs.readFileSync(path.join(ext,f),'utf8');
test('manifest loads native-only theme, no separate stage or lyrics replica',()=>{
 const m=JSON.parse(read('manifest.json'));
 assert.equal(m.version,'0.4.8');
 assert.deepEqual(m.permissions,['storage','activeTab']);
 assert.deepEqual(m.background.scripts,['core.js','supplemental.js','capture-worker.js','worker.js']);
 assert.equal(m.background.service_worker,'worker.js');
 assert.equal(m.browser_specific_settings.gecko.strict_min_version,'128.0');
 assert.deepEqual(m.host_permissions,['https://raw.githubusercontent.com/*']);
 const isolated=m.content_scripts.find(s=>s.world==='ISOLATED');
 assert.deepEqual(isolated.js,['bridge.js','search.js','theme.js','wave-decoration.js','stage-visual.js','native-visual.js','audio-router.js']);
 for(const f of [...isolated.js,...isolated.css])assert.ok(fs.existsSync(path.join(ext,f)),f);
 for(const f of ['stage.js','lyrics.js'])assert.ok(!fs.existsSync(path.join(ext,f)),f);
});
test('native theme modules do not open dialogs or duplicate lyrics UI; visual layer is not fixed',()=>{
 for(const f of ['theme.js','native-visual.js','audio-router.js']){
  const s=read(f);
  assert.doesNotMatch(s,/showModal\s*\(|createElement\s*\(\s*['"]dialog['"]|attachShadow\s*\(/,f);
 }
 assert.doesNotMatch(read('popup.js'),/['"]stage-open['"]/);
 assert.doesNotMatch(read('popup.html'),/id=['"]stageOpen['"]/);
 assert.doesNotMatch(read('native-visual.css'),/position\s*:\s*fixed/i);
});
