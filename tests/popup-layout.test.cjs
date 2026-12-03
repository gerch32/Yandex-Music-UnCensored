// Static layout contract for an intrinsically sized Chrome action popup.
// This complements popup.test.cjs's VM behavior tests; it is not a browser render.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const ext=path.join(__dirname,'../extension');
const css=fs.readFileSync(path.join(ext,'popup.css'),'utf8').replace(/\/\*[\s\S]*?\*\//g,'');
const html=fs.readFileSync(path.join(ext,'popup.html'),'utf8');
const js=fs.readFileSync(path.join(ext,'popup.js'),'utf8');
const manifest=JSON.parse(fs.readFileSync(path.join(ext,'manifest.json'),'utf8'));
const rules=[...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([,selectors,declarations])=>({
  selectors:selectors.trim().split(',').map(s=>s.trim()),
  declarations:Object.fromEntries(declarations.split(';').map(d=>{const i=d.indexOf(':');return i<0?['','']:[d.slice(0,i).trim(),d.slice(i+1).trim().replace(/\s*!important\s*$/,'')]}).filter(([k])=>k))
}));
function declarations(...selectors){
  const out={};
  for(const rule of rules)if(rule.selectors.some(s=>selectors.includes(s)))Object.assign(out,rule.declarations);
  return out;
}
function fixedPx(value){
  if(typeof value!=='string')return NaN;
  const custom=value.match(/^var\((--[\w-]+)\)$/);
  if(custom)value=declarations(':root','html','body')[custom[1]]||'';
  if(!/^\d+(?:\.\d+)?px$/.test(value))return NaN;
  return Number.parseFloat(value);
}
test('popup declares an intrinsic width on both roots, independent of the first narrow viewport',()=>{
  assert.doesNotMatch(css,/(?:max-width|min-width|width)\s*:[^;{}]*\b\d+(?:\.\d+)?(?:d|l|s)?vw\b/i,'viewport width can recreate the self-shrinking Chrome action popup');
  const htmlStyle=declarations(':root','html'),bodyStyle=declarations('body');
  const w=fixedPx(htmlStyle.width);
  assert.ok(w>=320&&w<=380,'html must define a reasonable fixed popup width in px');
  assert.equal(fixedPx(bodyStyle.width),w,'body and html widths must match');
  for(const [name,d] of [['html',htmlStyle],['body',bodyStyle]]){
    assert.equal(fixedPx(d['min-width']),w,`${name} must not shrink below the popup width`);
    if(d['max-width']&&d['max-width']!=='none')assert.equal(fixedPx(d['max-width']),w,`${name} max-width must not constrain the root below its declared width`);
    assert.ok(!d.height||['auto','fit-content','max-content'].includes(d.height),`${name} must size to content, not a fixed height`);
    assert.ok(!d['max-height']||d['max-height']==='none',`${name} must not clip full popup vertically`);
    assert.ok(!d['min-height']||d['min-height']==='0'||d['min-height']==='0px',`${name} must not force empty vertical space`);
  }
  assert.match(bodyStyle.margin||'',/^0(?:px)?$/,'remove implicit body margin to avoid horizontal scrolling');
});
test('compact popup main and action controls stay within the intrinsic width budget',()=>{
  const w=fixedPx(declarations(':root','html').width);
  const main=declarations('main');
  // Layout may evolve, but any explicit main width must fit the declared popup.
  if(main.width&&main.width!=='100%')assert.equal(fixedPx(main.width),w);
  const padding=Number.parseFloat(main.padding);
  assert.ok(padding>=8&&padding<=18,'reasonable main padding keeps layout compact');
  const button=declarations('button');
  const height=fixedPx(button.height||button['min-height']);
  assert.ok(height>=32&&height<=46,'actions must stay comfortable but compact');
  const switchStyle=declarations('.switch');
  assert.ok(fixedPx(switchStyle.height)>=24,'switch should retain a usable click target');
  assert.equal(button['min-width'],'0','button may shrink in the action grid without expanding the document');
});
test('popup retains unique DOM hooks, keyboard-accessible native controls and all action buttons',()=>{
  const ids=[...html.matchAll(/\bid\s*=\s*["']([^"']+)["']/g)].map(m=>m[1]);
  assert.equal(new Set(ids).size,ids.length,'duplicate DOM IDs');
  for(const id of ['enabled','count','restored','updated','state','statusIndicator','open','refresh','error'])assert.ok(ids.includes(id),`missing ${id}`);
  for(const [,id] of js.matchAll(/\$\(\s*["']([^"']+)["']\s*\)/g))assert.ok(ids.includes(id),`popup.js references missing #${id}`);
  const tag=id=>html.match(new RegExp(`<[^>]+\\bid\\s*=\\s*["']${id}["'][^>]*>`))?.[0]||'';
  assert.match(tag('enabled'),/^<input\b/i);
  assert.match(tag('enabled'),/\btype=["']checkbox["']/i);
  assert.match(tag('enabled'),/\baria-label=["'][^"']+["']/i);
  assert.match(tag('enabled'),/\bdisabled\b/i,'switch disabled until status response');
  for(const id of ['open','refresh']){
    assert.match(tag(id),/^<button\b/i);
    assert.match(tag(id),/\btype=["']button["']/i);
    assert.match(tag(id),/\bdisabled\b/i,'buttons disabled until status response');
  }
  assert.match(css,/:focus-visible\b/,'keyboard focus affordance retained');
  assert.match(css,/prefers-reduced-motion\s*:\s*reduce/,'reduced motion preference retained');
  assert.match(html,/<script\s+src=["']popup\.js["']/i);
});
test('Firefox MV3 background and playback injection remain compatible',()=>{
  assert.equal(manifest.manifest_version,3);
  assert.equal(manifest.action.default_popup,'popup.html');
  assert.deepEqual(manifest.permissions,['storage','activeTab']);
  assert.deepEqual(manifest.background.scripts,['core.js','supplemental.js','capture-worker.js','worker.js']);
  assert.equal(manifest.background.service_worker,'worker.js');
  assert.equal(manifest.browser_specific_settings.gecko.strict_min_version,'128.0');
  assert.deepEqual(manifest.host_permissions,['https://raw.githubusercontent.com/*']);
  assert.deepEqual(manifest.optional_permissions||[],[]);
  assert.deepEqual(manifest.optional_host_permissions||[],[]);
  assert.ok(!manifest.externally_connectable);
  assert.ok(!manifest.web_accessible_resources);
  const matches=['ru','com','kz','by','uz'].map(tld=>`https://music.yandex.${tld}/*`);
  const scripts=manifest.content_scripts.map(({matches,js,run_at,world,css})=>({matches,js,run_at,world,...(css?{css}:{})}));
  assert.deepEqual(scripts,[
    {matches,js:['bridge.js','search.js','theme.js','wave-decoration.js','stage-visual.js','native-visual.js','audio-router.js'],run_at:'document_start',world:'ISOLATED',css:['theme.css','wave-decoration.css','native-visual.css']},
    {matches,js:['core.js','player.js'],run_at:'document_start',world:'MAIN'}
  ]);
});
