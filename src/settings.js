const {config,check}=require('./remote')
const identity=()=>Array.from(crypto.getRandomValues(new Uint8Array(12)),b=>b.toString(16).padStart(2,'0')).join('')
const key='qing-sync-settings-v1'
const isGitee=url=>/^https:\/\/gitee\.com\//i.test(url)

// v1.0.0 could cache an auto-detected address without any user interaction.
// Only a saved connection (or an explicitly entered account) is a user choice.
function loadSettings(previous,storage) {
  const old=previous||{}
  const keep=old.manual===true || old.connected===true || !!old.user
  const s={
    manual:true,id:old.id||identity(),secret:old.secret||'qing-sync-'+identity(),
    url:keep?old.url||'':'',branch:keep?old.branch||'main':'main',user:keep?old.user||'':'',
    exclude:old.exclude||'',last:keep?old.last||'':'',connected:false
  }
  if(s.url && old.connected && (!isGitee(s.url) || (s.user && storage?.getSecret(s.secret)))) s.connected=true
  return s
}
function credentials(cfg,token) {
  if (isGitee(cfg.url)) {
    check(cfg.user,'请填写 Gitee 登录用户名。')
    check(token,'请填写 Gitee 私人令牌。')
  }
  check(!token || (cfg.user && cfg.url.startsWith('https://')),'请填写登录用户名并使用 HTTPS 仓库。')
}
async function testAndSave(plugin,values,probe) {
  const s=plugin.settings
  check(values.url.trim(),'请填写笔记仓库的 HTTPS 地址。')
  const cfg=config(values)
  const same=cfg.url===s.url && cfg.user===s.user
  const provided=values.token.trim()
  const token=provided || (same ? plugin.token() : '')
  credentials(cfg,token)
  const next={...s,...cfg,manual:true,connected:true,exclude:values.exclude.trim(),
    last:cfg.url===s.url && cfg.branch===s.branch?s.last:''}
  if(!same) next.secret='qing-sync-'+identity()
  const remote=await probe(cfg,token)
  check(plugin.settings===s,'设置已改变，请重新打开连接设置。')
  if(provided) {
    check(plugin.app.secretStorage,'当前 Obsidian 无法保存私人令牌，请先更新应用。')
    plugin.app.secretStorage.setSecret(next.secret,provided)
  }
  plugin.save(next)
  return remote
}
module.exports={key,loadSettings,testAndSave,credentials}
