const {Plugin,Modal,Notice,TFile,MarkdownView,PluginSettingTab,setIcon,requestUrl}=require('obsidian')
const {connect,friendly,check}=require('./remote')
const {VaultDisk,plan,apply,undoPlan,scope,text,allowed}=require('./core')
const {History}=require('./history')
const {key,loadSettings,testAndSave,credentials}=require('./settings')
const repoID=s=>s.url+' · '+s.branch
const display=s=>s.url.replace(/^https?:\/\//,'').replace(/\.git$/,'')+' · '+s.branch
const labelDir=d=>d==='pull'?'拉取':'推送'
const itemPath=row=>row.path+(row.folder?'/':'')
function describeFiles(files,folders) {
  return [files?files+' 个文件':'',folders?folders+' 个目录':''].filter(Boolean).join('、')||'0 项'
}
const size=n=>n<1024?n+' B':n<1048576?(n/1024).toFixed(1)+' KB':(n/1048576).toFixed(1)+' MB'
const formatTime=t=>new Date(t).toLocaleString('zh-CN',{hour12:false})
function el(parent,tag,cls='',value='') {
  const node=parent.ownerDocument.createElement(tag)
  if(cls) node.className=cls
  if(value) node.textContent=value
  parent.appendChild(node)
  return node
}
function btn(p,label,fn,cls='',icon='') {
  const b=el(p,'button','qs-btn '+cls)
  b.type='button'
  if (icon) setIcon(el(b,'span','qs-icon'),icon)
  el(b,'span','',label)
  b.onclick=fn
  return b
}
function tick(parent,label,fn,value=false) {
  const row=el(parent,'label','qs-tick')
  const box=el(row,'input')
  box.type='checkbox';box.checked=value
  box.onchange=()=>fn(box.checked)
  el(row,'span','',label)
  return box
}
function field(p,label,value,placeholder,kind='text') {
  const l=el(p,'label','qs-field')
  el(l,'span','',label)
  const i=el(l,kind==='textarea'?'textarea':'input')
  if(kind!=='textarea') i.type=kind
  i.value=value||'';i.placeholder=placeholder;i.autocomplete='off';i.spellcheck=false
  i.setAttribute('autocapitalize','none')
  return i
}
function oldGit(app) {return app.plugins?.enabledPlugins?.has('obsidian-git')}
function connectionForm(plugin,body,footer,success) {
  const s=plugin.settings
  el(body,'div','qs-sub','每台设备单独填写。电脑和手机请使用同一个笔记仓库和分支。')
  const input=field(body,'仓库地址',s.url,'粘贴笔记仓库的 HTTPS 地址','url')
  const branch=field(body,'分支',s.branch,'main')
  const user=field(body,'登录用户名',s.user,'Gitee 或 GitHub 用户名')
  const secret=field(body,'私人令牌','',plugin.token()?'已保存，留空沿用':'粘贴有仓库读写权限的令牌','password')
  const clear=btn(body,'清除此设备的令牌',()=>{
    if(plugin.busy)return
    plugin.app.secretStorage.setSecret(s.secret,'')
    plugin.save({...plugin.settings,connected:false})
    secret.value=''
    clear.remove()
    hint()
    info.className='qs-sub'
    info.textContent='已清除本机令牌。请重新填写并测试连接。'
  },'qs-wide')
  const hint=()=>{
    const same=input.value.trim().replace(/\/+$/,'').replace(/\.git$/,'')===s.url.replace(/\.git$/,'') && user.value.trim()===s.user
    const saved=!!plugin.token()
    clear.hidden=!saved
    clear.style.display=saved?'':'none'
    secret.placeholder=saved && same?'已保存，留空沿用':saved?'仓库或账号已变更，请填写新令牌':'粘贴有仓库读写权限的令牌'
  }
  input.oninput=user.oninput=hint
  hint()
  el(body,'div','qs-sub','Gitee 需要用户名和私人令牌。令牌仅存入此设备的 Obsidian 密钥存储，切换仓库或账号需重新填写。')
  const more=el(body,'details','qs-more')
  el(more,'summary','','同步范围与排除规则')
  el(more,'div','qs-sub','自动跳过隐藏目录、配置、插件、嵌套仓库、临时文件和忽略项。每行一条排除规则，可写 私人目录/ 或 *.zip。')
  const exclude=field(more,'额外排除',s.exclude,'例如 仅在本机/','textarea')
  const info=el(body,'div','qs-sub')
  info.setAttribute('role','status')
  const save=btn(footer,'保存并测试连接',async()=>{
    if(plugin.busy)return
    plugin.busy=true
    const controls=[input,branch,user,secret,clear,exclude,save]
    controls.forEach(c=>c.disabled=true)
    let remote
    try {
      info.className='qs-sub'
      info.textContent='正在检查连接…'
      save.textContent='正在连接…'
      remote=await testAndSave(plugin,{url:input.value,branch:branch.value,user:user.value,token:secret.value,exclude:exclude.value},
        (cfg,token)=>connect(cfg,token,requestUrl,msg=>{info.textContent=msg}))
      secret.value=''
    } catch(e) {
      info.className='qs-alert'
      info.textContent=friendly(e)
      info.scrollIntoView({block:'nearest'})
    } finally {
      plugin.busy=false
      controls.forEach(c=>c.disabled=false)
      save.textContent='保存并测试连接'
    }
    if(remote) await success(remote)
  },'mod-cta')
}
class Dashboard extends Modal {
  constructor(plugin,action) {
    super(plugin.app)
    this.p=plugin;this.action=action
    this.current=action?.path || this.app.workspace.getActiveFile()?.path || ''
    this.disk=new VaultDisk(this.app.vault)
    this.progress=s=>{ if (this.status) this.status.textContent=s }
    this.closed=false
  }
  onOpen() {
    this.modalEl.classList.add('qs-window')
    this.contentEl.classList.add('qs')
    this.p.panel=this
    if(this.action?.setup||!this.p.settings.url||!this.p.settings.connected) return this.setup()
    if(this.action?.dir) return this.prepare(this.action.dir,this.current)
    this.home()
  }
  onClose() {
    this.closed=true
    this.cached=null
    if (this.p.panel===this) this.p.panel=null
    this.contentEl.replaceChildren()
  }
  page(title,sub='',back=true) {
    const root=this.contentEl
    root.replaceChildren()
    this.titleEl.textContent=title
    this.body=el(root,'div','qs-body')
    this.status=null
    if (sub) el(this.body,'div','qs-sub',sub)
    this.footer=el(root,'div','qs-footer')
    if(back) btn(this.footer,'返回',()=>this.home(),'qs-back','arrow-left')
    root.scrollTop=0
  }
  async run(title,work,again) {
    if (this.p.busy || this.closed) return
    this.p.busy=true
    this.page(title,'',false)
    const block=el(this.body,'div','qs-busy')
    el(block,'div','qs-ring')
    this.status=el(block,'div','',title)
    this.status.setAttribute('aria-live','polite')
    el(block,'small','qs-sub','请保持 Obsidian 在前台，完成前先别编辑。')
    try { await work() }
    catch(e) {
      const msg=friendly(e)
      if (this.closed) {new Notice('轻同步 · '+msg,9000);return}
      this.page('操作已暂停')
      el(this.body,'div','qs-alert',msg)
      if (again) btn(this.body,'重新预览',again,'qs-wide','refresh-cw')
      btn(this.body,'检查连接设置',()=>this.setup(),'qs-wide','settings')
      btn(this.body,'查看恢复记录',()=>this.history(),'qs-wide','history')
    } finally {this.p.busy=false}
  }
  home(justConnected=false) {
    this.action=null
    const s=this.p.settings
    const status=s.url?display(s):'尚未连接仓库'
    this.page('轻同步',(justConnected?'连接成功 · ':'')+status,false)
    if (oldGit(this.app)) el(this.body,'div','qs-alert','原来的 Git 插件仍在运行。请先关闭它的自动拉取和推送，避免两边同时改文件。')
    if (!s.url || !s.connected) btn(this.body,'连接仓库',()=>this.setup(),'mod-cta qs-wide','link')
    else {
      const section=(title,path)=>{
        const card=el(this.body,'section','qs-card')
        el(card,'div','qs-heading',title)
        el(card,'div','qs-path',path||'笔记和附件 · 默认保留另一端独有的文件')
        const grid=el(card,'div','qs-pair')
        btn(grid,'拉取到本机',()=>this.prepare('pull',path),'qs-down','cloud-download')
        btn(grid,'推送到云端',()=>this.prepare('push',path),'qs-up','cloud-upload')
      }
      if(this.current && allowed(this.current)) section('当前文件',this.current)
      btn(this.body,'查找单个文件（含云端独有）',()=>this.pick(),'qs-wide','search')
      section('整个笔记库','')
      el(this.body,'div','qs-sub','点选后先预览。确认前不会覆盖任何文件。')
    }
    if(s.last) el(this.body,'div','qs-last',s.last)
    btn(this.footer,'恢复',()=>this.history(),'','history')
    btn(this.footer,'连接设置',()=>this.setup(),'','settings')
  }
  setup() {
    this.cached=null
    this.page('连接设置')
    connectionForm(this.p,this.body,this.footer,async remote=>{
      if(this.closed) {new Notice('连接成功 · '+display(this.p.settings));return}
      this.cached=remote
      if (this.action?.dir) {
        const a=this.action
        this.action=null
        return this.prepare(a.dir,this.current,remote)
      }
      this.home(true)
    })
  }
  async remote() {
    check(this.p.settings.connected,'请先在连接设置中填写信息并测试连接。')
    credentials(this.p.settings,this.p.token())
    if (this.cached && await this.cached.isCurrent()) return this.cached
    this.cached=null
    const remote=await connect(this.p.settings,this.p.token(),requestUrl,this.progress)
    if (!this.closed) this.cached=remote
    return remote
  }
  async flush(path) {
    for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
      const view=leaf.view
      if (view instanceof MarkdownView && (!path||view.file?.path===path)) await view.save()
    }
  }
  pick() {
    return this.run('正在查找单个文件',async()=>{
      const remote=await this.remote()
      if (this.closed)return
      const local=new Set(this.disk.list())
      const files=[...await scope(this.disk,remote,new Set([...local,...remote.files.keys()]),this.p.settings.exclude)].sort((a,b)=>a.localeCompare(b,'zh'))
      this.page('选择单个文件','也可以拉取本机还没有的笔记。')
      const search=field(this.body,'搜索文件名或目录','','输入关键词','search')
      const results=el(this.body,'div','qs-results')
      const show=()=>{
        results.replaceChildren()
        const query=search.value.toLowerCase().trim()
        const matches=files.filter(p=>p.toLowerCase().includes(query))
        el(results,'div','qs-sub',matches.length>50?'先显示前 50 个，请输入关键词缩小范围':'找到 '+matches.length+' 个文件')
        for(const path of matches.slice(0,50)){
          const item=el(results,'div','qs-result')
          el(item,'div','qs-path',path)
          const row=el(item,'div','qs-pair')
          if(remote.files.has(path))btn(row,'拉取',()=>this.prepare('pull',path,remote),'qs-down','download')
          if(local.has(path))btn(row,'推送',()=>this.prepare('push',path,remote),'qs-up','upload')
        }
      }
      search.oninput=show;show()
    },()=>this.pick())
  }
  prepare(dir,path='',reuse=null) {
    return this.run('正在准备'+labelDir(dir),async()=>{
      await this.flush(path)
      const remote=reuse||await this.remote()
      const preview=await plan({remote,disk:this.disk,dir,path,exclude:this.p.settings.exclude,progress:this.progress})
      if(!this.closed) this.preview(preview,remote)
    },()=>this.prepare(dir,path))
  }
  preview(preview,remote) {
    const {rows,dir,undo,path}=preview, pull=dir==='pull',target=pull?'本机':'云端'
    const verb=undo?'恢复'+target:labelDir(dir)
    const title=undo?'恢复到操作前':pull?'以云端为准，写入本机':'以本机为准，写入云端'
    this.page(title,(path?'单个文件':'')+(path?' · ':'')+display(this.p.settings))
    if (!rows.length) {
      el(this.body,'div','qs-ok',undo?'已经是操作前的版本。':'内容已一致，无需'+verb+'。')
      if(path)el(this.body,'div','qs-path',path)
      if(preview.ignored)el(this.body,'div','qs-sub',preview.ignored+' 项已按规则排除。')
      return
    }
    const selected=new Set(rows.filter(r=>!r.blocked && (undo||r.kind!=='delete')).map(r=>r.path))
    const info=el(this.body,'div','qs-summary')
    const deletions=rows.filter(r=>r.kind==='delete'&&!r.blocked)
    const removeCount=deletions.length
    const folderDeletes=deletions.filter(r=>r.folder).length
    const normal=rows.filter(r=>r.kind!=='delete'&&!r.blocked)
    let allDeletes
    if (removeCount && !undo) {
      const danger=el(this.body,'div','qs-danger')
      allDeletes=tick(danger,'同时删除仅在'+target+'的 '+describeFiles(removeCount-folderDeletes,folderDeletes),yes=>{
        for(const r of deletions) yes?selected.add(r.path):selected.delete(r.path)
        list();update()
      })
    }
    if(folderDeletes){
      const empty=deletions.filter(r=>r.folder&&r.empty)
      if(!undo && empty.length && empty.length<rows.length)btn(this.body,'只选已有空目录（'+empty.length+'）',()=>{
        selected.clear()
        for(const r of empty)selected.add(r.path)
        list();update()
      },'qs-wide')
      el(this.body,'div','qs-sub','只删空目录。有隐藏文件、排除项或未勾选内容的目录会保留。')
    }
    if (normal.length>1) btn(this.body,'全选 / 取消选择非删除项',()=>{
      const all=normal.every(r=>selected.has(r.path))
      normal.forEach(r=>all?selected.delete(r.path):selected.add(r.path))
      list();update()
    },'qs-wide')
    const hint=el(this.body,'div','qs-sub')
    const files=el(this.body,'div','qs-files')
    const submit=btn(this.footer,'',()=>this.confirm(preview,remote,selected),'mod-cta')
    const update=()=>{
      const picked=rows.filter(r=>selected.has(r.path))
      const count=k=>picked.filter(r=>r.kind===k).length
      info.textContent='新增 '+count('add')+'　覆盖 '+count('replace')+'　删除 '+count('delete')
      if(allDeletes){
        allDeletes.checked=count('delete')===removeCount
        allDeletes.indeterminate=count('delete')>0&&!allDeletes.checked
      }
      hint.textContent='操作前自动备份。'+(preview.ignored?'已排除 '+preview.ignored+' 项。':'')+(removeCount&&!folderDeletes?'未勾选的项目会保留。':'')
      submit.textContent='确认'+verb+' '+selected.size+' 项'
      submit.disabled=!selected.size
      submit.classList.toggle('mod-warning',!!count('delete'))
    }
    const list=()=>{
      files.replaceChildren()
      for(const r of rows) {
        const item=el(files,'div','qs-item')
        const row=el(item,'label','qs-row')
        const box=el(row,'input')
        box.type='checkbox';box.checked=selected.has(r.path);box.disabled=!!r.blocked
        box.onchange=()=>{box.checked?selected.add(r.path):selected.delete(r.path);update()}
        el(row,'span','qs-kind qs-'+r.kind,r.blocked?'跳过':r.folder?(r.kind==='delete'?'删空目录':'恢复目录'):({add:'新增',replace:'覆盖',delete:'删除'})[r.kind])
        el(row,'span','qs-path',itemPath(r))
        if(r.blocked)el(item,'div','qs-alert',r.blocked)
        else if (r.kind==='replace' && /\.(md|txt|json|canvas|base|csv)$/i.test(r.path)) {
          const details=el(item,'details','qs-compare')
          el(details,'summary','','对照内容　'+size(r.before.length)+' → '+size(r.after.length))
          details.ontoggle=()=>{
            if(!details.open||details.children.length>1)return
            for (const [label,v] of [['当前'+target,r.before],['写入后',r.after]]) {
              el(details,'b','',label)
              el(details,'pre','',text(v.slice(0,4096))+(v.length>4096?'\n…仅显示开头':''))
            }
          }
        }
      }
    }
    list();update()
  }
  confirm(preview,remote,chosen) {
    const selected=new Set(chosen)
    const deletions=preview.rows.filter(r=>selected.has(r.path)&&r.kind==='delete')
    const dirs=deletions.filter(r=>r.folder).length
    const s=this.p.settings, dir=preview.dir
    const execute=()=>this.run('正在保存',async()=>{
      await this.flush(preview.path)
      if (dir==='push') this.cached=null
      const result=await apply({preview,selected,remote,disk:this.disk,backups:this.p.backups,repo:repoID(s),progress:this.progress})
      const summary=describeFiles(result.count,result.folderCount)
      const mixed=result.count&&result.folderCount
      const title=(preview.undo?'恢复':labelDir(dir))+'完成 · '+(mixed?(result.count+result.folderCount)+' 项':summary)
      const skipped=result.skippedFolders
      const status=title+(skipped.length?'，保留 '+skipped.length+' 个目录':'')
      this.p.save({...s,last:formatTime(Date.now())+'　'+status})
      if(this.closed){new Notice(status);return}
      this.page(title)
      const message=dir==='push'?'云端已核对 · '+result.oid.slice(0,8)
        :result.folderCount||result.count?'已核对 '+summary+'。':'没有更改本机内容。'
      el(this.body,'div','qs-ok',message)
      if(skipped.length){
        el(this.body,'div','qs-alert','保留 '+skipped.length+' 个目录，可能仍有文件、子目录或无法安全删除。')
        for(const path of skipped)el(this.body,'div','qs-path',path+'/')
      }
      el(this.body,'div','qs-path',preview.path||display(s))
      if(result.count||result.folderCount)el(this.body,'div','qs-sub','已保存操作前的版本，可在这台设备上恢复。')
      btn(this.footer,'查看恢复记录',()=>this.history(),'','history')
    },preview.undo?()=>this.history():()=>this.prepare(dir,preview.path))
    if (!deletions.length) return execute()
    this.page('确认删除',display(s))
    el(this.body,'div','qs-alert','将从'+(dir==='push'?'云端':'本机')+'删除以下 '+describeFiles(deletions.length-dirs,dirs)+'。'+(dirs?'仅删除空目录，仍有内容的目录会保留。':'')+'其余勾选的变更也会一起执行。')
    for(const r of deletions)el(this.body,'div','qs-path',itemPath(r))
    btn(this.footer,'删除并执行',execute,'mod-warning')
  }
  history() {
    return this.run('正在读取备份',async()=>{
      const records=await this.p.backups.list()
      this.page('恢复','保留这台设备最近 15 次操作前的版本。恢复前可以预览，后来又改过的文件会跳过。')
      if(!records.length) el(this.body,'div','qs-ok','还没有备份。')
      for(const r of records) {
        const box=el(this.body,'div','qs-card')
        el(box,'div','qs-heading',(r.done?'':'待核实 · ')+(r.undo?'恢复':labelDir(r.dir))+' · '+r.count+' 项')
        el(box,'div','qs-sub',formatTime(r.time))
        el(box,'div','qs-path',r.first+(r.count>1?' 等':''))
        if(r.dir==='push' && r.repo!==repoID(this.p.settings))el(box,'div','qs-sub','切回原仓库或分支后可恢复云端。')
        else btn(box,r.dir==='push'?'预览恢复云端':'预览恢复本机',()=>this.restore(r),'qs-wide','undo-2')
      }
    })
  }
  restore(r) {
    return this.run('正在检查恢复范围',async()=>{
      const record=await this.p.backups.get(r.id)
      check(record,'备份已不存在。')
      await this.flush()
      const remote=record.dir==='push'?await this.remote():null
      const preview=await undoPlan({record,remote,disk:this.disk,exclude:this.p.settings.exclude})
      if(!this.closed)this.preview(preview,remote)
    })
  }
}
class SettingsTab extends PluginSettingTab {
  constructor(plugin) {super(plugin.app,plugin);this.p=plugin}
  display(){
    this.containerEl.replaceChildren()
    const box=el(this.containerEl,'div','qs')
    el(box,'h3','','轻同步')
    if(this.p.settings.connected)el(box,'div','qs-ok','已连接 · '+display(this.p.settings))
    connectionForm(this.p,box,box,remote=>{
      this.p.panel?.close()
      this.display()
      new Notice('连接成功 · '+this.p.settings.branch+' · '+remote.head.slice(0,8))
    })
    if(this.p.settings.connected)btn(box,'打开同步面板',()=>this.p.show(),'qs-wide','cloud')
  }
}
module.exports=class QingSync extends Plugin {
  async onload() {
    const loaded=this.app.loadLocalStorage(key)
    this.settings=loadSettings(loaded,this.app.secretStorage)
    this.save(this.settings)
    this.backups=new History(this.settings.id)
    this.addRibbonIcon('cloud','轻同步',()=>this.show())
    this.addCommand({id:'open',name:'打开同步面板',callback:()=>this.show()})
    for (const dir of ['pull','push']) this.addCommand({id:dir+'-file',name:labelDir(dir)+'当前文件',checkCallback:checking=>{
      const path=this.app.workspace.getActiveFile()?.path
      if(!path)return false
      if(!checking)this.show({dir,path})
      return true
    }})
    this.registerEvent(this.app.workspace.on('file-menu',(menu,file)=>{
      if(file instanceof TFile) menu.addItem(item=>item.setSection('pane').setTitle('轻同步 · 拉取或推送此文件').setIcon('cloud').onClick(()=>this.show({path:file.path})))
    }))
    this.addSettingTab(new SettingsTab(this))
  }
  save(s) {this.app.saveLocalStorage(key,s);this.settings=s}
  token() {return this.app.secretStorage?.getSecret(this.settings.secret)||''}
  show(action) {
    if(this.busy) {new Notice('轻同步正在执行，请稍候。');return}
    this.panel?.close()
    new Dashboard(this,action).open()
  }
  onunload(){this.panel?.close();this.backups?.close()}
}
