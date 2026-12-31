const fs = require('node:fs')
const esbuild = require('esbuild')
const dir = 'release/qing-sync'
fs.mkdirSync(dir, { recursive: true })
for (const file of ['manifest.json', 'styles.css']) {
  const content = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n')
  fs.writeFileSync(dir + '/' + file, content)
}
const result = esbuild.buildSync({
  entryPoints: ['src/main.js'], bundle: true, format: 'cjs', platform: 'browser',
  target: ['chrome100', 'safari15.4'], minify: true, metafile: true, external: ['obsidian'],
  inject: ['./src/buffer.js'], outfile: dir + '/main.js', legalComments:'inline'
})
for (const item of Object.values(result.metafile.outputs)) {
  if (item.imports.some(x => x.path !== 'obsidian')) throw Error('Unexpected dependency')
}
const licenses = new Map()
for (const name of Object.keys(result.metafile.inputs)) {
  if (!name.includes('node_modules/')) continue
  let folder = require('node:path').dirname(name)
  while (!fs.existsSync(folder + '/package.json') && folder !== '.') folder = require('node:path').dirname(folder)
  const p = JSON.parse(fs.readFileSync(folder + '/package.json','utf8'))
  const license = fs.readdirSync(folder).find(f => /^licen[cs]e([.-].+)?$/i.test(f))
  if (license) licenses.set(p.name+' '+p.version, fs.readFileSync(folder + '/' + license,'utf8'))
}
const thirdParty = [...licenses.keys()].sort()
  .map(key => key + '\n' + licenses.get(key).replace(/\r\n/g, '\n'))
fs.writeFileSync(dir + '/NOTICE.txt', thirdParty.join('\n\n'))
// The community installer only downloads main.js, styles.css and manifest.json.
const notice = [fs.readFileSync('LICENSE','utf8'),fs.readFileSync(dir+'/NOTICE.txt','utf8')].join('\n\n')
  .replace(/\r\n/g,'\n').replace(/\*\//g,'* /')
fs.appendFileSync(dir+'/main.js', '/*!\n'+notice+'\n*/\n')
// Obsidian's build verifier expects the plugin entry point at the project root.
fs.copyFileSync(dir + '/main.js', 'main.js')
console.log('Built', dir, fs.statSync(dir+'/main.js').size, 'bytes')
