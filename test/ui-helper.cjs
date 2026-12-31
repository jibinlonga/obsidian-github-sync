const {fixture}=require('./fixture.cjs')
const path=require('node:path'), fs=require('node:fs'), http=require('node:http')
const {chromium}=require('playwright')
async function env() {
  const f=fixture()
  let downloads=0
  const server=http.createServer((req,res)=>{
    const chunks=[]
    req.on('data',chunk=>chunks.push(chunk))
    req.on('end',()=>{
      try{
        const parsed=new URL(req.url,'http://127.0.0.1')
        if (!['/qing.git/git-upload-pack','/qing.git/git-receive-pack','/qing.git/info/refs'].includes(parsed.pathname)) {res.writeHead(404);res.end();return}
        if(parsed.pathname.endsWith('/git-upload-pack')) downloads++
        const {type,data}=f.respond(req.url,Buffer.concat(chunks))
        res.writeHead(200,{'Content-Type':type,'Content-Length':data.length,'Access-Control-Allow-Origin':'*','Cache-Control':'no-cache'})
        res.end(data)
      }catch(e){console.error('backend',e.message);res.writeHead(500);res.end()}
    })
  })
  await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
  const address='http://127.0.0.1:'+server.address().port+'/qing'
  return {f,server,address,downloads:()=>downloads}
}
module.exports={env,chromium,path,fs}
