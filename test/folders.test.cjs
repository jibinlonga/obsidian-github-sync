const test=require('node:test')
const a=require('node:assert/strict')
const {VaultDisk,plan,apply,undoPlan}=require('../src/core')
const {hash}=require('../src/remote')

function setup(names,paths={}) {
  const dirs=new Set(names), files=new Map(Object.entries(paths))
  const exists=p=>dirs.has(p)||files.has(p)
  const children=(p,list)=>[...list].filter(n=>n.startsWith(p+'/')&&!n.slice(p.length+1).includes('/'))
  const listed=p=>({folders:children(p,dirs),files:children(p,files.keys())})
  const removed=[],store=[]
  const adapter={
    exists,stat:p=>exists(p)?{type:dirs.has(p)?'folder':'file'}:null,
    list:listed,read:p=>files.get(p),
    rmdir:async(p,recursive)=>{
      a.equal(recursive,false)
      const ls=listed(p)
      if(ls.folders.length||ls.files.length)throw Error('not empty')
      a.ok(dirs.delete(p))
      removed.push(p)
    }
  }
  const visible=p=>!p.split('/').some(n=>n.startsWith('.'))
  const objects=new Map()
  const v={
    adapter,
    getAllFolders:()=>[...dirs].filter(visible).map(path=>({path})),
    getFolderByPath:path=>{
      if(!dirs.has(path))return null
      if(!objects.has(path))objects.set(path,{path,isRoot:()=>path==='/',get children(){return [...listed(path).files,...listed(path).folders].filter(visible)}})
      return objects.get(path)
    },
    getFiles:()=>[...files.keys()].filter(visible).map(path=>({path})),
    getFileByPath:path=>files.has(path)?{path,stat:{size:files.get(path).length}}:null,
    readBinary:async f=>Buffer.from(files.get(f.path)),
    trash:async(f,system)=>{a.equal(system,false);a.ok(files.delete(f.path))},
    createFolder:async p=>{a.ok(!exists(p));dirs.add(p)},
    createBinary:async(p,b)=>files.set(p,Buffer.from(b).toString())
  }
  const remote={files:new Map(),folders:new Map([['',[]]]),blocked:new Set(),head:'head',verify:async()=>{},read:async()=>null}
  const ctx={disk:new VaultDisk(v),remote,dir:'pull',backups:{
    add:async r=>store.push(r),finish:async(id,skipped)=>{store[id-1].items=store[id-1].items.filter(item=>!skipped.includes(item.path))}
  }}
  const run=(preview,omit=[])=>apply({...ctx,preview,selected:new Set(preview.rows.map(r=>r.path).filter(p=>!omit.includes(p)))})
  return {ctx,remote,files,dirs,removed,run,store,adapter}
}

test('whole pull removes selected nested folders bottom up and restores empty ones',async()=>{
  const c=setup(['old','old/deep','empty','empty/leaf'],{'old/deep/n.md':'original'})
  const preview=await plan(c.ctx)
  a.equal(preview.rows.length,5)
  a.equal(preview.rows.filter(r=>r.kind!=='delete').length,0)
  await a.rejects(apply({...c.ctx,preview,selected:new Set()}),/请选择/)
  const answer=await c.run(preview)
  a.equal(answer.count,1)
  a.equal(answer.folderCount,4)
  a.equal(c.dirs.size,0)
  a.ok(c.removed.indexOf('old/deep')<c.removed.indexOf('old'))
  const undo=await undoPlan({...c.ctx,remote:null,record:c.store[0]})
  await c.run(undo)
  a.equal(c.files.get('old/deep/n.md'),'original')
  a.ok(c.dirs.has('empty/leaf'))
  a.equal(c.dirs.size,4)
})
test('empty-only pull can be selected separately and undone, push and single pull never prune',async()=>{
  const c=setup(['kept','gone'],{'a.md':'synced'})
  c.remote.files.set('a.md',{oid:await hash(Buffer.from('synced'))})
  a.equal((await plan({...c.ctx,dir:'push'})).rows.length,0)
  a.equal((await plan({...c.ctx,path:'a.md'})).rows.length,0)
  const preview=await plan(c.ctx)
  a.equal(preview.rows.length,2)
  a.equal((await c.run(preview,['kept'])).folderCount,1)
  a.deepEqual(c.removed,['gone'])
  await c.run(await undoPlan({...c.ctx,remote:null,record:c.store[0]}))
  a.ok(c.dirs.has('gone'))
})
test('protect ignored and hidden paths, nested repos, remote trees and unchecked files',async()=>{
  const c=setup(['ignored','keep','keep/child','other','other/project','remote','local','hidden','link','node_modules'],
    {'other/project/.git':'gitdir: elsewhere','local/stay.md':'x','local/gone.md':'y','hidden/.keep':'hidden'})
  c.remote.folders.set('remote/',[])
  c.remote.blocked.add('link')
  const preview=await plan({...c.ctx,exclude:'ignored/\nkeep/child/'})
  a.deepEqual(preview.rows.filter(r=>r.folder).map(r=>r.path),['local'])
  const answer=await c.run(preview,['local/stay.md'])
  a.equal(answer.count,1)
  a.equal(answer.folderCount,0)
  a.deepEqual(answer.skippedFolders,['local'])
  a.equal(c.files.get('hidden/.keep'),'hidden')
  a.equal(c.files.get('local/stay.md'),'x')
  a.equal(c.store[0].items.length,1)
})
test('a new file just before removal, failed listing or changed remote leaves the folder intact',async()=>{
  const c=setup(['late','denied'])
  const preview=await plan(c.ctx)
  c.remote.verify=async()=>{throw Error('stale remote')}
  await a.rejects(c.run(preview),/stale remote/)
  a.equal(c.store.length,0)
  c.remote.verify=async()=>{}
  const list=c.adapter.list
  c.adapter.list=p=>{
    if(p==='denied') throw Error('permission')
    const result=list(p)
    c.files.set('late/new.md','after preview')
    return result
  }
  a.equal((await c.run(preview)).folderCount,0)
  a.equal(c.files.get('late/new.md'),'after preview')
  a.equal(c.dirs.size,2)
})
test('no directory changes before a durable backup or after a changed exclusion',async()=>{
  const c=setup(['old'])
  const preview=await plan(c.ctx)
  c.ctx.backups.add=async()=>{throw Error('quota')}
  await a.rejects(c.run(preview),/quota/)
  c.files.set('.gitignore','old/')
  await a.rejects(c.run(preview),/目录范围/)
  a.ok(c.dirs.has('old'))
})
test('an EISDIR adapter only falls back to trash after checking the folder again',async()=>{
  const c=setup(['safe','changed','denied'])
  const preview=await plan(c.ctx)
  c.adapter.rmdir=async(p,recursive)=>{
    a.equal(recursive,false)
    if(p==='changed') c.files.set('changed/.keep','now protected')
    throw Object.assign(Error('rmdir refused'),{code:p==='denied'?'EACCES':'ERR_FS_EISDIR'})
  }
  const trashed=[]
  c.ctx.disk.v.trash=async(f,system)=>{
    a.equal(system,false)
    trashed.push(f.path)
    c.dirs.delete(f.path)
  }
  const result=await c.run(preview)
  a.deepEqual(trashed,['safe'])
  a.deepEqual(result.skippedFolders.sort(),['changed','denied'])
  a.equal(c.files.get('changed/.keep'),'now protected')
})
