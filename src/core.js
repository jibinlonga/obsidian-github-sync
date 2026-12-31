const ignore = require('ignore')
const {check,Hint,hash,limit}=require('./remote')
const digest = data => data===null ? null : hash(data)
const fold = path=>path.normalize('NFC').toLowerCase()
const toBuffer = b => new Uint8Array(b).buffer
const text = bytes => new TextDecoder().decode(bytes)
const allowed = path => typeof path==='string' && path.length<=1024 && path.split('/').every(part =>
  part && part===part.trim() && !/[. ]$/.test(part) && !/^[.]|^~\$|[\\:*?"<>|\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(part)
  && !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part)
  && !/^(?:node_modules|__pycache__|thumbs\.db|desktop\.ini|id_rsa|id_ed25519)$/i.test(part) && !/\.(?:key|pfx|p12|pem)$/i.test(part))
const parents = p => p.split('/').slice(0,-1).map((_,i) => p.split('/').slice(0,i+1).join('/'))
function checkFile(path) {check(allowed(path),'这个路径受保护或不兼容手机和电脑，已跳过。')}
function sameContent(path,a,b) {
  if (!a || !b || !/\.(md|txt|canvas|base|csv|json|css|js|ts|py|html|xml|yaml|yml|svg)$/i.test(path)) return false
  try {
    const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true})
    return decoder.decode(a).replace(/\r\n/g,'\n')===decoder.decode(b).replace(/\r\n/g,'\n')
  } catch { return false }
}
function conflict(path,bytes) {
  if (!bytes || !/\.(md|txt|base|canvas|json)$/i.test(path)) return false
  const s=text(bytes)
  return /^<{7} /m.test(s) && /^={7}\r?$/m.test(s) && /^>{7} /m.test(s)
}

class VaultDisk {
  constructor(vault) { this.v=vault }
  list() {return this.v.getFiles().map(f=>f.path)}
  async exists(p) {return this.v.adapter.exists(p)}
  async rule(p) {return await this.exists(p) ? this.v.adapter.read(p) : ''}
  async read(p) {
    checkFile(p)
    const f=this.v.getFileByPath(p)
    if (!f) {
      check(!await this.exists(p),'无法安全读取「'+p+'」，可能有同名目录或文件尚未加载。')
      return null
    }
    check(f.path===p && f.stat.size<=limit, '请检查文件大小或大小写差异「'+p+'」。')
    return new Uint8Array(await this.v.readBinary(f))
  }
  async write(path, bytes) {
    checkFile(path)
    const f=this.v.getFileByPath(path)
    if (bytes===null) {
      if (f) await this.v.trash(f,false)
    } else if (f) await this.v.modifyBinary(f,toBuffer(bytes))
    else {
      for (const dir of parents(path)) {
        if (!await this.exists(dir)) await this.v.createFolder(dir)
      }
      await this.v.createBinary(path,toBuffer(bytes))
    }
  }
}

async function scope(disk,remote,paths,exclude='') {
  const rules=new Map(), nested=new Set(), chosen=new Set(), slots=new Map()
  const ignoreFile=async (prefix)=>{
    if (rules.has(prefix)) return rules.get(prefix)
    const path=prefix+'.gitignore', patterns=ignore()
    const local=await disk.rule(path)
    if (local) patterns.add(local)
    if (remote?.files.has(path)) patterns.add(text(await remote.read(path)))
    if (!prefix) {
      const info=await disk.rule('.git/info/exclude')
      if (info) patterns.add(info)
      if (exclude) patterns.add(exclude)
    } else if (await disk.exists(prefix+'.git')) nested.add(prefix)
    rules.set(prefix,patterns)
    return patterns
  }
  for (const p of paths) {
    if (!allowed(p)) continue
    let ok=true
    for (const prefix of ['',...parents(p).map(x=>x+'/')]) {
      const rule=await ignoreFile(prefix)
      if (nested.has(prefix)||rule.ignores(p.slice(prefix.length))||remote?.blocked.has(prefix.slice(0,-1))) {ok=false;break}
    }
    if (!ok || remote?.blocked.has(p)) continue
    for(const part of [...parents(p),p]) {
      const id=fold(part), prev=slots.get(id)
      check(!prev || prev===part,'发现仅大小写或字符形式不同的路径「'+part+'」。请先统一文件名。')
      slots.set(id,part)
    }
    chosen.add(p)
  }
  return chosen
}
function entry(path,before,after,mode) {
  return {path,before,after,mode,kind:after===null?'delete':before===null?'add':'replace'}
}
async function plan({remote,disk,dir,path='',exclude='',progress=()=>{}}) {
  check(dir==='pull'||dir==='push','请选择方向。')
  if(path) checkFile(path)
  const local=new Set(disk.list())
  const names=new Set([...local,...remote.files.keys()])
  if(path) {
    const related=new Set([path,...parents(path)].map(fold))
    for (const other of [...names]) {
      if (other!==path && ![...parents(other),other].some(p=>related.has(fold(p)) && ![...parents(path),path].includes(p))) names.delete(other)
    }
    names.add(path)
  }
  const selected=await scope(disk,remote,names,exclude)
  if (path) {
    check(selected.has(path),'这个文件被忽略或位于独立仓库中。请检查排除规则。')
    check(dir==='pull'?remote.files.has(path):local.has(path), dir==='pull'?'云端还没有这篇笔记。可改用「推送」上传。':'本机没有这篇笔记。可改用「拉取」下载。')
  }
  const rows=[]
  let bytes=0,index=0,unchanged=0
  const files=path?[path]:[...selected].sort((a,b)=>a.localeCompare(b,'zh'))
  for (const file of files) {
    if (index++%20===0) progress('正在对比 '+index+' / '+files.length+' …')
    const here=await disk.read(file)
    check((here!==null)===local.has(file),'文件列表发生变化，请重新预览。')
    if (await digest(here)===(remote.files.get(file)?.oid??null)) {unchanged++;continue}
    const there=await remote.read(file)
    if (sameContent(file,here,there)) {unchanged++;continue}
    bytes+=(here?.length||0)+(there?.length||0)
    check(bytes<=limit,'本次变化超过 64 MB，请先分批同步单个文件。')
    const row=dir==='pull'?entry(file,here,there):entry(file,there,here,remote.files.get(file)?.mode)
    if (conflict(file,row.after)) row.blocked='内容中有未解决的合并标记，已跳过'
    rows.push(row)
  }
  return {dir,rows,path,exclude,head:remote.head,unchanged,ignored:path?0:names.size-selected.size}
}
async function undoPlan({record,remote,disk,exclude=''}) {
  const dir=record.dir, rows=[]
  check(dir==='pull'||dir==='push','备份类型不正确。')
  const names=new Set(record.items.map(i=>i.path))
  const safe=await scope(disk,remote,names,exclude)
  let unchanged=0
  for (const item of record.items) {
    check(safe.has(item.path),'恢复范围包含当前已排除的路径，请先查看排除规则。')
    const now=await (dir==='pull'?disk:remote).read(item.path)
    const id=await digest(now)
    if (id===await digest(item.before)) {unchanged++;continue}
    const row=entry(item.path,now,item.before,item.mode)
    if (id!==item.expected) row.blocked='此后又有修改，已保护'
    rows.push(row)
  }
  return {dir,rows,exclude,undo:true,head:remote?.head,ignored:0,unchanged}
}

const stale='预览后本机文件有变化，已暂停。请重新预览。'
async function apply({preview,selected,disk,remote,backups,repo,progress=()=>{}}) {
  const {dir,undo}=preview, pull=dir==='pull'
  const rows=preview.rows.filter(r=>selected.has(r.path) && !r.blocked)
  check(rows.length>0,'请选择需要同步的文件。')
  if (pull && undo) remote=null
  if (remote) check(preview.head===remote.head,'云端已变化，请重新预览。')
  const safe=await scope(disk,remote,rows.map(r=>r.path),preview.exclude)
  const items=[]
  for (const row of rows) {
    check(safe.has(row.path),'排除规则发生变化，请重新预览。')
    if (pull || !undo) {
      check(await digest(await disk.read(row.path))===await digest(pull?row.before:row.after),stale)
    }
    items.push({path:row.path,before:row.before,mode:row.mode,expected:await digest(row.after)})
  }
  if (remote) await remote.verify()
  progress('正在保存覆盖前的版本…')
  const id=await backups.add({dir,repo,items,undo:!!undo,time:Date.now(),head:preview.head})
  let oid
  if (!pull) {
    progress('正在推送并核对云端…')
    oid=await remote.publish(rows,'轻同步 · '+(undo?'恢复':'更新')+' '+rows.length+' 个文件')
  } else {
    let done=0
    try {
      for(const row of rows) {
        progress('正在写入本机 '+(done+1)+' / '+rows.length+' …')
        check(await digest(await disk.read(row.path))===await digest(row.before),stale)
        await disk.write(row.path,row.after)
        check(await digest(await disk.read(row.path))===items[done].expected,'写入校验失败。')
        done++
      }
    } catch (err) {throw new Hint((err instanceof Hint?err.message:'本机写入中断。')+' 已核对 '+done+' 个文件。可重新预览，或从「恢复」撤回已写入的部分。')}
  }
  try {await backups.finish(id)} catch { /* The durable pending copy is still recoverable. */ }
  return {count:rows.length,oid}
}
module.exports={VaultDisk,allowed,plan,apply,undoPlan,scope,text,conflict}
