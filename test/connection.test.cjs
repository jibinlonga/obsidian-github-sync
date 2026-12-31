const test=require('node:test'),assert=require('node:assert/strict')
const {connect,config,friendly}=require('../src/remote')
test('private credentials are confined to the Authorization header, and errors hide them',async()=>{
  const password=require('node:crypto').randomUUID()
  const settings={url:'https://gitee.com/test/example',branch:'main',user:'demo'}
  let calls=0
  await assert.rejects(connect(settings,password,async req=>{
    calls++
    assert.ok(!req.url.includes(password))
    assert.equal(req.headers.Authorization,'Basic '+Buffer.from('demo:'+password).toString('base64'))
    return {status:403}
  }),err=>friendly(err).includes('403')&&!friendly(err).includes(password))
  assert.equal(calls,1)
  await assert.rejects(connect({...settings,url:'http://127.0.0.1:2345/test'},password,async()=>{calls++}),/HTTPS/)
  assert.equal(calls,1)
  assert.throws(()=>config({...settings,url:settings.url+'?token='+password}))
  assert.throws(()=>config({...settings,branch:'../other'}))
})
