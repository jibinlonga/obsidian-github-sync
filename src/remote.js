const git = require('isomorphic-git')
const { Buffer } = require('buffer')

class Hint extends Error {}
function check(ok, msg) { if (!ok) throw new Hint(msg) }
const moved = '另一台设备更新了云端。请重新预览，再决定用哪一版。'
const MiB = 1024 * 1024
const limit = 64 * MiB
const hash = async b => (await git.hashBlob({ object: b })).oid
function config(input) {
  const url = String(input.url || '').trim().replace(/\/+$/, '').replace(/\.git$/, '')
  check(/^https:\/\/(?:gitee\.com|github\.com)\/[\w.-]+\/[\w.-]+$/i.test(url) || /^http:\/\/127\.0\.0\.1:\d{1,5}\/[\w-]+$/.test(url),
    '请粘贴 Gitee 或 GitHub 仓库的 HTTPS 地址，不要在地址里放账号或令牌。')
  check(!url.split('/').some(x => x === '.' || x === '..'), '仓库地址不正确。')
  const branch = String(input.branch || '').trim()
  check(/^[\w\u4e00-\u9fff][\w\u4e00-\u9fff./-]*$/.test(branch) && !/(\.\.|\/\.|\/\/|[./]$|\.lock($|\/))/.test(branch), '请检查分支名，通常是 main 或 master。')
  const user = String(input.user || '').trim()
  check(!/[:\s<>\x00-\x1f]/.test(user), '请填写登录用户名，不含空格和冒号。')
  return { url: url + '.git', branch, user }
}

// In-memory, per-preview git object database. Never read or modify a vault's native index.
function memoryFS() {
  const records = new Map([['/', null]])
  const fail = code => { throw Object.assign(new Error(code), {code}) }
  const get = path => records.has(path) ? records.get(path) : fail('ENOENT')
  async function stat(path) {
    const data = get(path), dir = data === null
    return { isFile: () => !dir, isDirectory: () => dir, isSymbolicLink: () => false,
      mode: dir ? 0o40755 : 0o100644, size: data?.length || 0, mtimeMs: 1, ctimeMs: 1 }
  }
  return { promises: {
    stat, lstat: stat,
    async readFile(path, options) {
      const data = get(path)
      const enc = typeof options === 'string' ? options : options?.encoding
      return enc ? data.toString(enc) : data
    },
    async writeFile(path, data) { records.set(path, Buffer.from(data)) },
    async mkdir(path) { if (records.has(path)) fail('EEXIST'); records.set(path, null) },
    async readdir(path) {
      get(path)
      const prefix = path.replace(/\/$/, '') + '/'
      return [...new Set([...records.keys()].filter(p => p !== path && p.startsWith(prefix)).map(p => p.slice(prefix.length).split('/')[0]))]
    },
    async unlink(path) { if (!records.delete(path)) fail('ENOENT') },
    async rmdir(path) { records.delete(path) },
    async readlink() { fail('EINVAL') }, async symlink() { fail('EPERM') }
  }}
}
function httpClient(requestUrl, settings, token) {
  return { async request({url, method = 'GET', headers = {}, body}) {
    const remote = new URL(settings.url)
    check(new URL(url).origin === remote.origin && url.startsWith(settings.url+'/'), '请求地址与所选仓库不匹配。')
    const parts = []
    if (body) for await (const b of body) parts.push(Buffer.from(b))
    const data = parts.length ? Buffer.concat(parts) : null
    const h = Object.fromEntries(Object.entries(headers).filter(([k]) => !/^(content-length|host|user-agent|authorization)$/i.test(k)))
    if (token) {
      check(remote.protocol === 'https:' && settings.user, '使用令牌需要 HTTPS 仓库地址和登录用户名。')
      h.Authorization = 'Basic ' + Buffer.from(settings.user + ':' + token).toString('base64')
    }
    const sent = method === 'POST' && url.endsWith('/git-receive-pack')
    let timer, resp
    try {
      resp = await Promise.race([
        requestUrl({url, method, headers:h, throw:false, body:data ? new Uint8Array(data).buffer : undefined}),
        new Promise((_,reject) => { timer = setTimeout(() => reject(Error('timeout')), 90000) })
      ])
    } catch {
      throw new Hint(sent ? '上传时连接中断，结果待确认。请重新预览，先核对云端再操作。' : '连不上仓库。请检查网络和地址，然后重试。')
    } finally { clearTimeout(timer) }
    if ([401,403,404].includes(resp.status)) throw new Hint('无法访问仓库（'+resp.status+'）。请检查仓库地址、登录名、私人令牌及读写权限。')
    check(resp.status === 200, '仓库返回 '+resp.status+'。请稍后重新预览。')
    const content = new Uint8Array(resp.arrayBuffer)
    check(content.length <= limit, '本次仓库数据包超过 64 MB。请将大附件移出同步仓库后重试。')
    check(content.length && content[0] !== 60, '未收到 Git 数据。请检查登录权限和 HTTPS 地址。')
    return {url, method, headers:Object.fromEntries(Object.entries(resp.headers || {}).map(([k,v])=>[k.toLowerCase(),v])),
      statusCode:resp.status, statusMessage:'OK', body:[content]}
  }}
}
function friendly(e) {
  if (e instanceof Hint) return e.message
  if (/NotFound|NoRef|InvalidRef/.test(e?.code)) return '找不到这个分支。请确认分支名，并确保仓库已有一次提交。'
  if (/PushRejected|MissingCommit|UserCanceled/.test(e?.code)) return moved
  if (e?.name === 'QuotaExceededError') return '设备空间不够，无法备份。请先腾出空间。'
  return '操作未能完成。请检查网络、分支名和设备空间，重新预览。若有部分文件已变化，可在「恢复」里查看。'
}

async function connect(settings, token, requestUrl, progress=()=>{}) {
  const cfg = config(settings)
  const refs = 'refs/heads/'+cfg.branch
  const local = {dir:'/work',fs:memoryFS(),cache:{}}
  const net = {...local,http:httpClient(requestUrl,cfg,token),url:cfg.url}
  async function latest() {
    const list = await git.listServerRefs({...net, prefix:refs})
    const oid = list.find(r=>r.ref===refs)?.oid
    check(oid,'未找到分支 '+cfg.branch+'。请核对分支名，空仓库请先在网页创建一个文件。')
    return oid
  }
  progress('正在读取云端的最新版本…')
  await git.clone({...net,ref:cfg.branch,depth:1,singleBranch:true,noTags:true,noCheckout:true,noHooks:true})
  const head = await git.resolveRef({...local,ref:refs})
  const {commit} = await git.readCommit({...local,oid:head})
  const files = new Map(), folders = new Map(), blocked = new Set()
  async function walk(oid, parent='', depth=0) {
    check(depth<70 && folders.size<12000, '目录过深或数量过多。')
    const {tree} = await git.readTree({...local,oid})
    folders.set(parent,tree)
    for (const e of tree) {
      check(e.path && e.path!=='.' && e.path!=='..' && !/[\\/\0]/.test(e.path), '云端目录名不安全，已停止。')
      const path=parent+e.path
      if (e.type==='tree') await walk(e.oid,path+'/',depth+1)
      else if (e.type==='blob' && /^100(644|755)$/.test(e.mode)) files.set(path,e)
      else blocked.add(path)
    }
  }
  await walk(commit.tree)
  async function read(path) {
    if (!files.has(path)) return null
    const {blob} = await git.readBlob({...local,oid:files.get(path).oid})
    check(await hash(blob)===files.get(path).oid, '云端内容校验失败，请重新预览。')
    return new Uint8Array(blob)
  }
  async function verify() { check(await latest()===head,moved) }
  async function publish(changes, title) {
    // Rebuild only affected subtrees, retaining unknown entries, modes and excluded data.
    const edits = new Map()
    for (const {path,after,mode} of changes) {
      const parts=path.split('/')
      let branch=edits, parent=''
      for (const part of parts.slice(0,-1)) {
        check(!files.has(parent+part) && !blocked.has(parent+part),'云端有同名文件，无法创建目录。')
        if (!branch.has(part)) branch.set(part,new Map())
        branch = branch.get(part)
        parent += part+'/'
      }
      check(!folders.has(path+'/') && !blocked.has(path),'云端有同名目录或链接，已停止。')
      const name=parts.at(-1)
      branch.set(name, after===null ? null : {
        path:name,mode:mode || files.get(path)?.mode || '100644',type:'blob',
        oid:await git.writeBlob({...local,blob:after})
      })
    }
    async function rebuild(folder,patch) {
      const entries = new Map((folders.get(folder)||[]).map(e=>[e.path,e]))
      for (const [name,value] of patch) {
        if (value instanceof Map) {
          const oid = await rebuild(folder+name+'/',value)
          if (oid) entries.set(name,{path:name,mode:'040000',type:'tree',oid})
          else entries.delete(name)
        } else if (value) entries.set(name,value)
        else entries.delete(name)
      }
      return entries.size || !folder ? git.writeTree({...local,tree:[...entries.values()]}) : null
    }
    const tree=await rebuild('',edits)
    const author={name:cfg.user||'Qing Sync',email:'qing-sync@users.noreply.local',timestamp:Math.floor(Date.now()/1000),timezoneOffset:new Date().getTimezoneOffset()}
    const oid=await git.writeCommit({...local,commit:{tree,parent:[head],author,committer:author,message:title+'\n'}})
    await git.writeRef({...local,ref:refs,value:oid,force:true}) // temporary memory only
    await verify()
    let result
    try {
      result=await git.push({...net,ref:refs,remoteRef:refs,force:false,onPrePush:({remoteRef})=>{
        check(remoteRef.ref===refs && remoteRef.oid===head,moved)
        return true
      }})
    } catch(e) {
      if (e instanceof Hint) throw e
      throw new Hint('未能确认推送。请检查写入权限，并重新预览云端版本。')
    }
    check(result.ok && result.refs?.[refs]?.ok,'云端拒绝了推送。可能有新版本或分支受保护，请重新预览。')
    let current
    try { current=await latest() } catch { throw new Hint('云端已接收，回读未完成。请先重新预览核对。') }
    check(current===oid,'推送后云端又有变化，请重新预览。')
    return oid
  }
  return {head,files,folders,blocked,read,verify,publish,isCurrent:async()=>await latest()===head}
}
module.exports={config,connect,Hint,check,hash,limit,friendly}
