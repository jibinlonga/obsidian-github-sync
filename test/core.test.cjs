const test=require('node:test'),a=require('node:assert/strict')
const {fixture}=require('./fixture.cjs')
const {connect,config}=require('../src/remote')
const {plan,apply,undoPlan,allowed}=require('../src/core')
const B=s=>Buffer.from(s)
const note='日记/晨间.md'
async function setup(){
  const f=fixture()
  const map=new Map([[note,B('手机稿')],['另一篇.md',B('本机尚未提交')],['仅在本机.md',B('草稿')],['.obsidian/private.json',B('private')],['ignored/test.md',B('skip')],['子库/abc.md',B('nested')]])
  const store=[]
  const ctx={f,map,store,disk:{list:()=>[...map.keys()],exists:async p=>p==='子库/.git'||map.has(p),rule:async()=>'',read:async p=>map.get(p)??null,
    write:async (p,b)=>b===null?map.delete(p):map.set(p,b)},backups:{add:async r=>store.push(r),finish:async()=>{}},repo:'test'}
  ctx.refresh=async()=>{ctx.remote=await connect(f.settings,'',f.request)}
  ctx.previewFor=async(dir,path)=>{ctx.preview=await plan({...ctx,dir,path})}
  ctx.run=async(del=false)=>apply({...ctx,selected:new Set(ctx.preview.rows.filter(x=>del||x.kind!=='delete').map(x=>x.path))})
  await ctx.refresh()
  return ctx
}
test('single pull, missing remote, restore, later edits protected',async()=>{
  const c=await setup(), before=c.f.git('rev-parse','main')
  await a.rejects(c.previewFor('pull','仅在本机.md'),/云端还没有/)
  await c.previewFor('pull',note)
  a.equal(c.preview.rows.length,1)
  await c.run()
  a.equal(B(c.map.get(note)).toString(),'云端的笔记\n')
  a.equal(c.map.get('另一篇.md').toString(),'本机尚未提交')
  const revert=()=>undoPlan({...c,record:c.store[0],remote:null})
  c.preview=await revert()
  await c.run(true)
  a.equal(c.map.get(note).toString(),'手机稿')
  c.map.set(note,B('刚写的新内容'))
  a.ok((await revert()).rows[0].blocked)
  a.equal(c.f.git('rev-parse','main'),before)
})
test('batch push retains target-only by default, respects exclusions, mirror+undo is one commit each',async()=>{
  const c=await setup(), {f}=c
  const original=f.git('rev-parse','main^{tree}')
  await c.previewFor('push')
  a.equal(c.preview.rows.length,5)
  await c.run()
  a.equal(f.git('show','main:云端独有.md'),'仅在云端')
  a.equal(f.git('show','main:.obsidian/private.json'),'{}')
  a.equal(f.git('show','main:仅在本机.md'),'草稿')
  a.equal(f.git('ls-tree','main','子库','ignored'),'')
  await c.refresh()
  await c.previewFor('push')
  await c.run(true)
  a.equal(f.git('ls-tree','main','云端独有.md','图片'),'')
  for(const record of [...c.store].reverse()) {
    await c.refresh()
    c.preview=await undoPlan({...c,record})
    await c.run(true)
  }
  a.equal(f.git('rev-parse','main^{tree}'),original)
  f.git('fsck','--full')
})
test('local or remote change after preview cancels submission',async()=>{
  const c=await setup()
  await c.previewFor('push',note)
  c.map.set(note,B('newer'))
  await a.rejects(c.run(),/本机文件有变化/)
  await c.previewFor('push',note)
  const second=await connect(c.f.settings,'',c.f.request)
  await second.publish([{path:note,after:B('另一台手机')}],'peer')
  await a.rejects(c.run(),/另一台设备/)
  a.equal(c.f.git('show','main:'+note),'另一台手机')
  a.equal(c.store.length,0)
})
test('failed backup leaves vault alone, interrupted pull can restore exactly written files',async()=>{
  const c=await setup(), original=structuredClone(c.map)
  await c.previewFor('pull')
  const add=c.backups.add
  c.backups.add=async()=>{throw Error('no space')}
  await a.rejects(c.run(),/no space/)
  a.deepEqual(structuredClone(c.map),original)
  c.backups.add=add
  let n=0
  const write=c.disk.write
  c.disk.write=async(p,b)=>{if(++n===2)throw Error('interrupted'); await write(p,b)}
  await a.rejects(c.run(true),/已核对 1 个文件/)
  c.preview=await undoPlan({...c,record:c.store[0],remote:null})
  a.equal(c.preview.rows.length,1)
  await c.run(true)
  a.deepEqual(structuredClone(c.map),original)
  await c.previewFor('pull')
  await c.run(true)
  a.ok(!c.map.has('仅在本机.md'))
  a.deepEqual([...c.map.get('图片/图.png')],[0,1,2,254,255])
})
test('protect sensitive or unsafe paths, ignore line ending only, block merge markers and filename collisions',async()=>{
  for(const p of ['.git/index','a/.obsidian/data.json','../x','aa/../x','AUX.md','a\\b','/etc','a//b','~$word.docx','private.key','a:bc.md']) a.equal(allowed(p),false,p)
  a.throws(()=>config({url:'https://secret@gitee.com/abc/repo',branch:'main'}))
  const c=await setup()
  c.map.set(note,B('云端的笔记\r\n'))
  await c.previewFor('push',note)
  a.equal(c.preview.rows.length,0)
  c.map.set(note,B('<<<<<<< HEAD\nA\n=======\nB\n>>>>>>> main'))
  await c.previewFor('push',note)
  a.ok(c.preview.rows[0].blocked)
  await a.rejects(c.run(),/请选择/)
  c.map.set('另一篇.MD',B('test'))
  await a.rejects(c.previewFor('push'),/大小写/)
})
