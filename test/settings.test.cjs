const test=require('node:test')
const assert=require('node:assert/strict')
const {loadSettings,testAndSave}=require('../src/settings')
const {randomUUID}=require('node:crypto')
const address='https://gitee.com/test/example.git'
function make(old) {
  const store=new Map()
  const secretStorage={getSecret:id=>store.get(id),setSecret:(id,value)=>store.set(id,value)}
  return {
    settings:loadSettings(old,secretStorage),app:{secretStorage},store,
    token(){return secretStorage.getSecret(this.settings.secret)||''},
    save(settings){this.settings=settings}
  }
}
test('new installations and unconfirmed legacy presets have empty connection fields but keep backup IDs',()=>{
  for (const old of [undefined,{url:address,branch:'old',id:'keep',secret:'old-id',exclude:'local/'}]) {
    const p=make(old)
    assert.equal(p.settings.url,'')
    assert.equal(p.settings.user,'')
    assert.equal(p.settings.connected,false)
    assert.equal(p.settings.branch,'main')
    if(old) {
      assert.equal(p.settings.id,old.id)
      assert.equal(p.settings.exclude,old.exclude)
    }
  }
})
test('Gitee requires all fields, failed test cannot replace the working configuration or the token',async()=>{
  const plugin=make()
  const token=randomUUID()
  const form={url:address,user:'demo',token,branch:'main',exclude:'tmp/'}
  let probes=0
  const probe=async (cfg,value)=>{probes++;assert.equal(value,token);assert.equal(cfg.url,address);return true}
  for (const [field,pattern] of [['url',/地址/],['user',/用户名/],['token',/令牌/],['branch',/分支/]]) {
    await assert.rejects(testAndSave(plugin,{...form,[field]:''},probe),pattern)
  }
  assert.equal(probes,0)
  await testAndSave(plugin,form,probe)
  assert.equal(plugin.token(),token)
  assert.ok(!JSON.stringify(plugin.settings).includes(token))
  assert.deepEqual(loadSettings(plugin.settings,plugin.app.secretStorage),plugin.settings)
  const previous=plugin.settings
  await assert.rejects(testAndSave(plugin,{...form,token:randomUUID()},async()=>{throw Error('offline')}),/offline/)
  assert.equal(plugin.settings,previous)
  assert.equal(plugin.token(),token)
  await testAndSave(plugin,{...form,token:''},probe)
  assert.equal(probes,2)
  await assert.rejects(testAndSave(plugin,{...form,user:'other',token:''},probe),/令牌/)
  await assert.rejects(testAndSave(plugin,{...form,url:'https://gitee.com/test/other.git',token:''},probe),/令牌/)
  assert.equal(probes,2)
  plugin.store.clear()
  assert.equal(loadSettings(plugin.settings,plugin.app.secretStorage).connected,false)
})
test('confirmed legacy settings use the original device key without exposing credentials',()=>{
  const s={url:address,branch:'work',user:'demo',connected:true,id:'backup-id',secret:'old-key'}
  const conf=loadSettings(s,{getSecret:k=>k==='old-key'?'present':''})
  assert.equal(conf.url,address)
  assert.equal(conf.id,'backup-id')
  assert.equal(conf.connected,true)
  assert.equal(conf.secret,'old-key')
  assert.equal(conf.branch,'work')
})
