import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';

test('basement renders unknown slots until all groups finish, including localized rounds',async()=>{
 const dir=fileURLToPath(new URL('../app/bracket/',import.meta.url));
 const source=await readFile(`${dir}page.tsx`,'utf8');
 const built=await build({stdin:{contents:source+'\nexport { BasementKing, MatchDetails };',resolveDir:dir,loader:'tsx'},bundle:true,write:false,loader:{'.css':'empty'},platform:'node',format:'cjs',packages:'external',jsx:'automatic',plugins:[{name:'mock',setup(b){
  b.onResolve({filter:/^(next\/navigation|@\/lib\/supabase)$/},a=>({path:a.path,namespace:'mock'}));
  b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:a.path==='next/navigation'?'export const usePathname=()=>"/bracket/";':'export const supabase={};'}));
 }}]});
 const m={exports:{}};new Function('require','module','exports',built.outputFiles[0].text)(createRequire(import.meta.url),m,m.exports);
 for(const status of ['scheduled','live','completed']){
   const card=renderToStaticMarkup(createElement(m.exports.MatchDetails,{match:{status,scheduled_at:'2026-12-12T14:30:00Z',court:'C1'},language:'uk'}));
   assert.equal(card.includes('15:30'),false); // exact start times are hidden on the public page
   assert.match(card,/C1/);
   assert.doesNotMatch(card,/2026|гру/);
 }
 const props={language:'uk',groups:[{id:'g',code:'A',qualify_count:1}],members:[{group_id:'g',pair_id:'a'},{group_id:'g',pair_id:'b'},{group_id:'g',pair_id:'c'}],matches:[{group_id:'g',status:'scheduled'}],games:[{id:'final',round:1,position:1,pair_one_id:'a',pair_two_id:'b',pair_one_sets:[],pair_two_sets:[],status:'scheduled'}],pairMap:new Map([['a',{name:'Known Pair A'}],['b',{name:'Known Pair B'}]])};
 const pending=renderToStaticMarkup(createElement(m.exports.BasementKing,props));
 assert.match(pending,/public-knockout/);assert.match(pending,/knockout-round is-active/);assert.match(pending,/Фінал/);assert.match(pending,/bracket-pair is-pending/);assert.doesNotMatch(pending,/Known Pair/);
 const complete=renderToStaticMarkup(createElement(m.exports.BasementKing,{...props,matches:[{group_id:'g',status:'completed'}]}));
 assert.match(complete,/Known Pair A/);assert.match(complete,/Known Pair B/);
});
