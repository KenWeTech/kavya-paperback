const { test } = require('node:test');
const assert = require('node:assert/strict');
const { findSeries, filterSeries, parseResponse, pageResults } = require('../src/Kavya/SearchCore.ts');
const series = [{id:1,name:'One',libraryId:1},{id:2,name:'Two',libraryId:1},{id:3,name:'Three',libraryId:2}];
function mock({title = [], persons = [], people = [], genres = [], tags = [], filter = () => series} = {}) {
  const calls = [];
  const request = async (path, body) => {
    calls.push({path,body});
    if(path.startsWith('/Search/search')) return {series:title,persons,genres,tags};
    if(path.startsWith('/Metadata/people')) return people;
    if(path.startsWith('/Series/v2')) return Number(new URL('https://example.com'+path).searchParams.get('PageNumber'))===1 ? filter(body) : [];
    throw Error(path);
  };
  return {calls,request};
}
const tag = (id,label=id)=>({id,label});
test('missing title with selected tags never returns all series',async()=>{
  const m=mock(); assert.deepEqual(await findSeries(m.request,{title:'missing',includedTags:[tag('genres-1')]},false,new Set()),[]); assert.equal(m.calls.length,1);
});
test('tags require all selected values and intersect title hits by series ID',async()=>{
  const m=mock({title:[{seriesId:2,name:'Two',libraryId:1},{seriesId:3,name:'Three',libraryId:2}],filter:()=>series});
  const result=await findSeries(m.request,{title:'T',includedTags:[tag('genres-1'),tag('genres-2'),tag('tags-9')]},false,new Set(['2']));
  assert.deepEqual(result.map(x=>x.seriesId),[2]); assert.match(m.calls[0].path,/includeChapterAndFiles=false/);
  assert.deepEqual(m.calls[1].body.statements,[{field:18,comparison:6,value:'1,2'},{field:6,comparison:6,value:'9'}]); assert.equal(m.calls[1].body.combination,1);
});
test('title matches with no matching tags return nothing',async()=>{
  const m=mock({title:[{seriesId:1,name:'One',libraryId:1}],filter:()=>[series[1]]}); assert.deepEqual(await findSeries(m.request,{title:'One',includedTags:[tag('tags-1')]},false,new Set()),[]);
});
test('roleless people matched by name across every available person field, all people required',async()=>{
  const m=mock({people:[{id:10,name:'Alice'},{id:20,name:'Bob'}],filter:b=>b.statements[0].value==='10'?[series[0],series[1]]:[series[1],series[2]]});
  const result=await findSeries(m.request,{includedTags:[tag('people-undefined.10','Alice'),tag('people-20','Bob')]},false,new Set()); assert.deepEqual(result,[series[1]]);
  const body=m.calls.find(c=>c.body).body; assert.equal(body.combination,0); assert.deepEqual(body.statements.map(s=>s.field),[8,9,10,11,12,13,14,15,16,17,29,30,31]);
});
test('legacy people omit newer person fields',async()=>{
  const m=mock({people:[{id:10,name:'Alice',role:3},{id:11,name:'Alice',role:4}]}); await findSeries(m.request,{includedTags:[tag('people-3.10','Alice')]},false,new Set()); assert.deepEqual(m.calls[1].body.statements.map(s=>s.field),[17,17]);
});
test('recursive lookups skip failures and filter unsupported libraries',async()=>{
  let active=0,peak=0;
  const request=async(path,body)=>{if(path.startsWith('/Search/search')) return {series:[{seriesId:1,name:'One',libraryId:1}],genres:[{id:1},{id:2}],tags:[],persons:[]}; if(!path.includes('PageNumber=1&'))return []; active++;peak=Math.max(peak,active); await new Promise(r=>setTimeout(r,5));active--;if(body.statements[0].value==='1')throw Error('failed');return [series[0],series[1],series[2]];};
  const result=await findSeries(request,{title:'One'},true,new Set(['2'])); assert.deepEqual(result.map(r=>r.seriesId??r.id),[1,2]); assert.equal(peak,2);
});
test('tag HTTP errors are visible, text title errors are safely handled',async()=>{
  assert.throws(()=>parseResponse(404,'','/Series/v2'),/HTTP 404/); assert.equal(parseResponse(200,'bad text','/Search/search'),null); assert.equal(parseResponse(500,'bad text','/Search/search'),null); await assert.rejects(findSeries(async()=>{throw Error('HTTP 404');},{includedTags:[tag('tags-1')]},false,new Set()),/404/);
});
test('filter fetches all pages even when server caps the page size',async()=>{
  let calls=0; const rows=await filterSeries(async()=>++calls===1?series.slice(0,2):calls===2?[series[2]]:[],[]); assert.deepEqual(rows,series); assert.equal(calls,3);
});
test('pagination stops on last page including exact multiples',()=>{
  assert.deepEqual(pageResults([1,2,3,4],0,2),{items:[1,2],metadata:{page:1}}); assert.deepEqual(pageResults([1,2,3,4],1,2),{items:[3,4],metadata:undefined});
});

const { coverUrl, savedSections, savedSectionPage } = require('../src/Kavya/SearchCore.ts');
const enabled = {showSmartFilters:true,showCollections:true};
const savedRows = [{id:1,name:'Saved',filter:'encoded',entityType:0},{id:2,name:'People',filter:'person',entityType:1}];
test('saved sections are optional and preserve collection/filter names with independent IDs',async()=>{
  const calls=[]; const request=async path=>{calls.push(path); return path.startsWith('/Collection')?[{id:1,title:'Collection'},{id:1,title:'Collection'}]:savedRows;};
  assert.deepEqual(await savedSections(request,{showCollections:false,showSmartFilters:false}),[]); assert.equal(calls.length,0);
  assert.deepEqual(await savedSections(request,enabled),[{id:'collection-1',title:'Collection'},{id:'smart-1',title:'Saved'}]);
  assert.deepEqual(await savedSections(request,{showCollections:false,showSmartFilters:true}),[{id:'smart-1',title:'Saved'}]);
});
test('older Kavita missing saved-section endpoints is supported without hiding permission errors',async()=>{
  assert.deepEqual(await savedSections(async path=>{throw Error('Kavita returned HTTP 404 for '+path.split('?')[0]+'.');},enabled),[]);
  await assert.rejects(savedSections(async()=>{throw Error('Kavita returned HTTP 403 for /Collection.');},enabled),/403/);
});
test('collection pages skip excluded libraries and preserve pagination',async()=>{
  const calls=[]; const request=async(path,body)=>{calls.push({path,body}); return path.includes('PageNumber=1&')?[{id:3,libraryId:2},{id:4,libraryId:2}]:path.includes('PageNumber=2&')?[{id:1,libraryId:1},{id:2,libraryId:1}]:[{id:5,libraryId:1}];};
  const result=await savedSectionPage(request,'collection-4',0,2,new Set(['2']),enabled);
  assert.deepEqual(result.items.map(r=>r.id),[1,2]); assert.deepEqual(result.metadata,{page:2});
  assert.deepEqual(calls[0].body.statements,[{field:7,comparison:5,value:'4'}]);
  assert.deepEqual(await savedSectionPage(request,'collection-4',result.metadata.page,2,new Set(['2']),enabled),{items:[{id:5,libraryId:1}],metadata:undefined});
});
test('smart filters preserve decoded rules, sort and limit',async()=>{
  const body={statements:[{field:18,comparison:5,value:'9'}],combination:0,sortOptions:{sortField:3,isAscending:false},limitTo:3,entityType:0};
  const request=async(path,payload)=>{if(path==='/Filter')return savedRows;if(path==='/Filter/decode'){assert.deepEqual(payload,{encodedFilter:'encoded'});return body;} assert.equal(payload,body);return [{id:1,libraryId:1},{id:2,libraryId:1}];};
  const first=await savedSectionPage(request,'smart-1',0,2,new Set(),enabled);assert.deepEqual(first.metadata,{page:1});
  const last=await savedSectionPage(request,'smart-1',1,2,new Set(),enabled);assert.equal(last.items.length,1);assert.equal(last.metadata,undefined);
});
test('disabled or missing saved sections do not request series',async()=>{
  const request=async path=>{assert.equal(path,'/Filter');return savedRows;};
  assert.deepEqual((await savedSectionPage(request,'collection-1',0,2,new Set(),{...enabled,showCollections:false})).items,[]);
  assert.deepEqual((await savedSectionPage(request,'smart-99',0,2,new Set(),enabled)).items,[]);
});
test('repeated excluded results do not loop indefinitely',async()=>{
  await assert.rejects(savedSectionPage(async()=>[{id:1,libraryId:2}], 'collection-1',0,1,new Set(['2']),enabled),/repeated/);
});
test('cover URL revision is stable for the same UTC day and changes the next day',()=>{
  const api={url:'https://example.com/kavita/api',key:'A+B & C'};
  const now=Date.UTC(2026,11,28);const url=coverUrl(api,'42',now);
  assert.equal(url,coverUrl(api,'42',now+86399999));assert.notEqual(url,coverUrl(api,'42',now+86400000));
  const parsed=new URL(url);assert.equal(parsed.pathname,'/kavita/api/Image/series-cover');assert.equal(parsed.searchParams.get('seriesId'),'42');assert.equal(parsed.searchParams.get('apiKey'),api.key);
  const list=new URL(coverUrl(api,'rl-42',now));assert.equal(list.pathname,'/kavita/api/Image/readinglist-cover');assert.equal(list.searchParams.get('readingListId'),'42');
});
