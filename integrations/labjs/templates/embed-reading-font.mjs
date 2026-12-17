// Build-time embedding only: no external font request from exported Pages study.
// Pin and verify the Fontsource WOFF2 blob, and carry the OFL in the CSS.
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';

const directory=process.argv[2];
if(!directory) throw new Error('Usage: node embed-reading-font.mjs TEMPLATE_DIRECTORY');
const name='cascadia-mono-latin-400-normal.woff2';
const bytes=readFileSync(join(directory,'fonts',name));
const blobHash=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
if(blobHash!=='6a399b01917b85822fa52ef45679e00352e9a455'||bytes.subarray(0,4).toString()!=='wOF2') throw new Error('Pinned webfont verification failed');
const licence=readFileSync(join(directory,'fonts','OFL.txt'),'utf8');
if(!licence.includes('SIL OPEN FONT LICENSE')||licence.includes('*/')) throw new Error('Invalid font licence');
for(const filename of ['provo-large-print-reading.study.json','provo-full-reading-pilot.study.json','provo-eyelink-filter-timing.study.json']){
  const studyPath=join(directory,filename);
  const study=JSON.parse(readFileSync(studyPath,'utf8'));
  const cssFile=study.files.files['style.css'];
  const prefix='data:text/css,';
  if(!cssFile.content.startsWith(prefix))throw new Error('Unexpected style.css encoding');
  let css=decodeURIComponent(cssFile.content.slice(prefix.length));
  const hosted='https://martin-vasilev.github.io/OpenEyeTrack/integrations/labjs/templates/fonts/'+name;
  if(!css.includes(hosted))throw new Error('Expected pinned font URL is missing');
  css='/* Bundled Cascadia Mono (Fontsource static Latin 400).\nCopyright (c) 2019 - Present, Microsoft Corporation, with Reserved Font Name Cascadia Code.\n'+licence+'\n*/\n'+css.replace(hosted,'data:font/woff2;base64,'+bytes.toString('base64'));
  cssFile.content=prefix+encodeURIComponent(css);
  writeFileSync(studyPath,JSON.stringify(study,null,2)+'\n');
  console.log('Verified pinned webfont and embedded it with its OFL licence in '+filename);
}

