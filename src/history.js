// Backups are local IndexedDB records, never located under a synchronized vault.
class History {
  constructor(id) { this.name='qing-sync-'+id }
  async open() {
    if (!this.db) this.db=await new Promise((resolve,reject)=>{
      const r=indexedDB.open(this.name,1)
      r.onupgradeneeded=()=>{
        r.result.createObjectStore('data',{autoIncrement:true})
        r.result.createObjectStore('index')
      }
      r.onsuccess=()=>resolve(r.result)
      r.onerror=()=>reject(r.error)
    })
    return this.db
  }
  async run(job,write=false) {
    const db=await this.open()
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(['data','index'],write?'readwrite':'readonly')
      const op=job(tx.objectStore('data'),tx.objectStore('index'))
      tx.oncomplete=()=>resolve(op?.result)
      tx.onabort=()=>reject(tx.error||new Error('Storage unavailable'))
      tx.onerror=()=>reject(tx.error)
    })
  }
  async add(record) {
    return this.run((data,index)=>{
      const op=data.add(record)
      op.onsuccess=()=>{
        const {dir,repo,undo,time,items}=record
        index.put({id:op.result,dir,repo,undo,time,count:items.length,first:items[0].path},op.result)
        const keys=index.getAllKeys()
        keys.onsuccess=()=>{for (const k of keys.result.slice(0,-15)) {data.delete(k);index.delete(k)}}
      }
      return op
    },true)
  }
  async finish(id) {
    return this.run((data,index)=>{
      const get=index.get(id)
      get.onsuccess=()=>{if(get.result) index.put({...get.result,done:true},id)}
    },true)
  }
  async list() {return (await this.run((d,i)=>i.getAll())).reverse()}
  async get(id) {return this.run(d=>d.get(id))}
  close(){this.db?.close();this.db=null}
}
module.exports={History}
