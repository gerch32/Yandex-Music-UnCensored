const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..'),ext=path.join(root,'extension');
const name='Yandex-Music-UnCensored';
const read=f=>fs.readFileSync(path.join(ext,f),'utf8');

test('Chrome, popup and local catalog use the exact public brand',()=>{
 const m=JSON.parse(read('manifest.json'));
 assert.equal(m.name,name);
 assert.equal(m.action.default_title,name);
 assert.equal(m.version,'0.4.8');
 assert.ok(read('popup.html').includes('<title>'+name+'</title>'));
 const h=read('popup.html').match(/<h1\b([^>]*)>([\s\S]*?)<\/h1>/i);
 assert.ok(h);
 const text=h[2].replace(/<[^>]*>/g,'').replace(/\s/g,'');
 assert.ok(text.includes(name) || h[1].includes('aria-label="'+name+'"'), 'full brand shown or accessible');
 assert.ok(!text.includes('FckCensor'));
 assert.ok(read('search.js').includes(name+' · локальный каталог'));
 assert.ok(read('core.js').startsWith('/* '+name+' core'));
});
test('all packaged icon files are valid PNGs at the expected manifest dimensions',()=>{
 const m=JSON.parse(read('manifest.json'));
 for(const [size,file] of Object.entries(m.icons)){
   const b=fs.readFileSync(path.join(ext,file));
   assert.deepEqual([...b.subarray(0,8)],[137,80,78,71,13,10,26,10]);
   assert.equal(b.readUInt32BE(16),Number(size));
   assert.equal(b.readUInt32BE(20),Number(size));
   assert.equal(m.action.default_icon[size],file);
 }
});
test('README uses public name and a valid bundled screenshot',()=>{
 const s=fs.readFileSync(path.join(root,'README.md'),'utf8');
 assert.equal(s.split(/\r?\n/)[0],'# '+name);
 assert.ok(s.includes('(docs/preview.webp)'));
 assert.ok(fs.statSync(path.join(root,'docs/preview.webp')).size>0);
});
