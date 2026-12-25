// Put one version stamp on every address, so a browser never mixes files from two builds.
import {createHash} from 'node:crypto'
import {readFileSync,readdirSync,writeFileSync} from 'node:fs'
const here=new URL('./',import.meta.url),hash=createHash('sha256').update(readFileSync(new URL('viewer.js',here)))
for(const name of readdirSync(new URL('scene/',here)).filter(n=>!n.startsWith('.')).sort())hash.update(name).update(readFileSync(new URL('scene/'+name,here)))
const v=hash.digest('hex').slice(0,10)
for(const [file,find] of [['index.html',/(src="viewer\.js)(\?v=\w+)?(")/],['../index.html',/(frame\.src='walkthrough\/index\.html)(\?v=\w+)?(')/]]){
  const url=new URL(file,here),text=readFileSync(url,'utf8');if(!find.test(text))throw Error('No place for the version stamp in '+file)
  writeFileSync(url,text.replace(find,`$1?v=${v}$3`))
}
console.log('version',v)
