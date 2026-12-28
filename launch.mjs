import { execFileSync } from 'node:child_process'
import { readFileSync, copyFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('.', import.meta.url)))
const output = execFileSync(process.execPath,
  ['node_modules/typescript/bin/tsc','-p','tsconfig.app.json','--listEmittedFiles'],
  { encoding:'utf8', stdio:['ignore','pipe','inherit'] })
const files = new Map()
for (const line of output.split(/\r?\n/)) {
  if (!line.startsWith('TSFILE: ')) continue
  const path = relative('dist', line.slice(8)).split(sep).join('/')
  if (!/^(src|app)\/[a-z-]+\.js$/.test(path)) throw Error('Unexpected build output')
  files.set('/'+path, ['text/javascript',readFileSync('dist/'+path)])
}
for (const name of ['index.html','workspace.css']) {
  copyFileSync('app/'+name, 'dist/'+name)
  files.set('/'+name,[name.endsWith('css')?'text/css':'text/html',readFileSync('dist/'+name)])
}
files.set('/',files.get('/index.html'))
if (process.argv.includes('--build')) process.exit(0)
const host = '127.0.0.1:4173'
createServer((req,res) => {
  const asset = files.get(req.url)
  if (!asset || req.headers.host !== host || !['GET','HEAD'].includes(req.method)) {
    res.writeHead(404).end()
    return
  }
  res.writeHead(200, {
    'Content-Type':asset[0]+'; charset=utf-8',
    'Cache-Control':'no-store',
    'X-Content-Type-Options':'nosniff',
    'Cross-Origin-Resource-Policy':'same-origin',
    'Content-Security-Policy':"default-src 'none'; script-src 'self'; worker-src 'self'; style-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
  }).end(asset[1])
}).listen(4173,'127.0.0.1',()=>console.log('RouteLab ready at http://'+host+'/'))
