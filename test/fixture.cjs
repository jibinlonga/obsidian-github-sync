const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process')
const {Buffer}=require('node:buffer')
function fixture(){
  fs.mkdirSync(path.resolve(__dirname,'..','qa'),{recursive:true})
  const cwd=fs.mkdtempSync(path.join(path.resolve(__dirname,'..','qa'),'qing-sync-'))
  const run=(args,input)=>cp.execFileSync('git',args,{cwd,input,maxBuffer:64000000,windowsHide:true,stdio:['pipe','pipe','pipe']})
  const cmd=(...args)=>run(args).toString().trim()
  cmd('init','-q','-b','main')
  cmd('config','user.name','QingTest')
  cmd('config','user.email','test@localhost')
  cmd('config','core.autocrlf','false')
  const put=(name,data)=>{const file=path.join(cwd,name);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,data)}
  put('日记/晨间.md','云端的笔记\n')
  put('云端独有.md','仅在云端')
  put('另一篇.md','还没修改')
  put('.obsidian/private.json','{}')
  put('图片/图.png',Buffer.from([0,1,2,254,255]))
  put('.gitignore','ignored/\n')
  cmd('add','.')
  cmd('commit','-qm','first')
  put('另一篇.md','同事已改')
  cmd('commit','-qam','second')
  cmd('clone','-q','--bare','.', 'remote.git')
  const git=(...args)=>cmd('--git-dir=remote.git',...args)
  function respond(url,body){
    const service=url.includes('git-upload-pack')?'git-upload-pack':'git-receive-pack'
    const ad=url.includes('info/refs')
    const data=run([service.slice(4),'--stateless-rpc',...(ad?['--advertise-refs']:[]),'remote.git'],body?Buffer.from(body):undefined)
    const header='# service='+service+'\n'
    return {type:'application/x-'+service+(ad?'-advertisement':'-result'),
      data:ad?Buffer.concat([Buffer.from((4+header.length).toString(16).padStart(4,'0')+header+'0000'),data]):data}
  }
  async function request({url,body}){
    const {type,data}=respond(url,body)
    return {status:200,headers:{'content-type':type},arrayBuffer:new Uint8Array(data).buffer}
  }
  const settings={url:'http://127.0.0.1:5555/qing',branch:'main',user:''}
  return {cwd,cmd,put,git,respond,request,settings}
}
module.exports={fixture}
