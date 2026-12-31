const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const root=path.resolve(__dirname,'..')
const read=file=>fs.readFileSync(path.join(root,file),'utf8').replace(/\r\n/g,'\n')
test('the directory listing uses a Basic Latin name and a stable plugin ID',()=>{
  const m=JSON.parse(read('manifest.json'))
  assert.match(m.name,/^[A-Za-z0-9][A-Za-z0-9 ()+-]*$/)
  assert.doesNotMatch(m.name,/obsidian|obsi-|sidian|\bplugin\b/i)
  assert.equal(m.id,'qing-sync')
  assert.match(m.version,/^\d+\.\d+\.\d+$/)
  assert.equal(m.version,JSON.parse(read('package.json')).version)
  assert.equal(m.isDesktopOnly,false)
  assert.ok(m.description.length<=250 && m.description.endsWith('.'))
  assert.ok(read('LICENSE').startsWith('MIT License'))
})
test('the release matches the root metadata, stylesheet and license',()=>{
  for (const f of ['manifest.json','styles.css']) assert.equal(read('release/qing-sync/'+f),read(f))
  assert.ok(read('release/qing-sync/main.js').includes(read('LICENSE').trim()))
})

test('clean builds produce the same entry point and release files byte for byte',()=>{
  for (const f of ['main.js','manifest.json','styles.css']) {
    assert.deepEqual(fs.readFileSync(path.join(root,f)),fs.readFileSync(path.join(root,'release/qing-sync',f)))
  }
  const lock=JSON.parse(read('package-lock.json'))
  assert.equal(lock.packages[''].version,JSON.parse(read('manifest.json')).version)
})
test('desktop and mobile dialog height each have a separate dynamic viewport rule',()=>{
  const css=read('styles.css')
  for (const [,block] of css.matchAll(/\{([^{}]*)\}/g)) {
    assert.ok((block.match(/\bmax-height\s*:/g)||[]).length<=1,block)
  }
  assert.match(css,/@supports\s*\(height:\s*1dvh\)/)
  for (const height of ['90vh','90dvh','88vh','88dvh']) assert.ok(css.includes(height))
})
