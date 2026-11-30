// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
const test=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs');const os=require('node:os');const path=require('node:path');
const {YOMITAN_ID,findYomitanProfiles}=require('../browser-import.cjs');

function tree(){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'yomi-detect-'));
  const put=(file,content='x')=>{fs.mkdirSync(path.dirname(path.join(root,file)),{recursive:true});fs.writeFileSync(path.join(root,file),content);};
  const db=`IndexedDB/chrome-extension_${YOMITAN_ID}_0.indexeddb.leveldb`;
  put('Google/Chrome/Local State',JSON.stringify({profile:{info_cache:{'Profile 1':{name:'Work'},'Default':{name:'Person 1'}}}}));
  put(`Google/Chrome/Profile 1/${db}/CURRENT`,'MANIFEST-000001\n');put(`Google/Chrome/Profile 1/${db}/000001.ldb`,'a'.repeat(1000));
  put(`Google/Chrome/Profile 1/Local Extension Settings/${YOMITAN_ID}/CURRENT`);
  put('Google/Chrome/Default/Preferences','{}');  // a profile without Yomitan
  put(`BraveSoftware/Brave-Browser/Default/${db}/CURRENT`);  // no Local State, no settings
  return root;
}

test('finds Yomitan in Chromium browser profiles, with names, sizes and settings',async()=>{
  const found=findYomitanProfiles(tree());
  assert.deepEqual(found.map(f=>[f.browser,f.profile,f.hasSettings]),[['Google Chrome','Work',true],['Brave','Default',false]]);
  assert(found[0].bytes>=1000);
  assert.equal(found[0].id,'Google/Chrome/Profile 1');
});

test('an empty or missing Application Support folder finds nothing',async()=>{
  assert.deepEqual(findYomitanProfiles(path.join(os.tmpdir(),'does-not-exist-'+Date.now())),[]);
});

const {DATA_DIRS,stage,applyPending,commit,markRestore}=require('../browser-import.cjs');
function world(){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'yomi-apply-'));
  const put=(file,content)=>{fs.mkdirSync(path.dirname(path.join(root,file)),{recursive:true});fs.writeFileSync(path.join(root,file),content);};
  for(const d of DATA_DIRS)put(`browser/Profile 1/${d}/data.ldb`,'browser '+d);
  put(`browser/Profile 1/${DATA_DIRS[0]}/CURRENT`,'MANIFEST-1');put(`browser/Profile 1/${DATA_DIRS[0]}/MANIFEST-1`,'m');
  put(`browser/Profile 1/${DATA_DIRS[0]}/LOCK`,'');
  for(const d of [DATA_DIRS[0],DATA_DIRS[2]])put(`app/profile/${d}/data.ldb`,'mine '+d);  // YomiDesktop has no blob folder
  put('app/profile/Service Worker/keep','sw');
  const read=f=>{try{return fs.readFileSync(path.join(root,f),'utf8');}catch{return null;}};
  const candidate={browser:'Google Chrome',profile:'Raymond',path:path.join(root,'browser/Profile 1'),hasSettings:true};
  return {root,read,candidate,profile:path.join(root,'app/profile'),importRoot:path.join(root,'app/browser-import')};
}
const isBrowserData=(w)=>DATA_DIRS.every(d=>w.read(`app/profile/${d}/data.ldb`)==='browser '+d);
const isMine=(w)=>w.read(`app/profile/${DATA_DIRS[0]}/data.ldb`)==='mine '+DATA_DIRS[0]&&w.read(`app/profile/${DATA_DIRS[2]}/data.ldb`)==='mine '+DATA_DIRS[2]&&w.read(`app/profile/${DATA_DIRS[1]}/data.ldb`)===null;

test('a copy works while the browser is open when its files do not change',async()=>{
  const w=world();fs.writeFileSync(path.join(w.root,'browser/SingletonLock'),'');
  await stage(w.candidate,w.importRoot);assert.equal(applyPending(w.profile,w.importRoot).state,'verifying');assert(isBrowserData(w));
});
test('a browser write during the copy discards it and copies again',async()=>{
  const w=world();const file=path.join(w.candidate.path,DATA_DIRS[0],'000003.log');
  await stage(w.candidate,w.importRoot,{hooks:{copied:a=>{if(a===1)fs.writeFileSync(file,'written during copy');}}});
  assert.equal(w.read(`app/browser-import/staging/${DATA_DIRS[0]}/000003.log`),'written during copy');
});
test('a browser that keeps writing gives up after the attempts, leaving nothing staged',async()=>{
  const w=world();const file=path.join(w.candidate.path,DATA_DIRS[0],'000003.log');let n=0;
  await assert.rejects(stage(w.candidate,w.importRoot,{attempts:2,hooks:{copied:()=>fs.writeFileSync(file,'write '+(++n))}}),{code:'changed'});
  assert(!fs.existsSync(path.join(w.importRoot,'staging')));assert(!fs.existsSync(path.join(w.importRoot,'pending.json')));
});
test('stage copies only the three folders (no LOCK) and apply swaps them in, keeping a backup',async()=>{
  const w=world();await stage(w.candidate,w.importRoot);
  assert.equal(w.read(`app/browser-import/staging/${DATA_DIRS[0]}/LOCK`),null);
  assert(isMine(w));  // nothing changes before the next start
  assert.equal(applyPending(w.profile,w.importRoot).state,'verifying');
  assert(isBrowserData(w));assert.equal(w.read('app/profile/Service Worker/keep'),'sw');
  assert.equal(w.read(`app/browser-import/backup/${DATA_DIRS[0]}/data.ldb`),'mine '+DATA_DIRS[0]);
  commit(w.importRoot,{dictionaries:12});assert.equal(applyPending(w.profile,w.importRoot),null);assert(isBrowserData(w));
});
for(const crashAfter of [1,2,3]){
  test(`a crash after step ${crashAfter} resumes and never loses YomiDesktop's own data`,async()=>{
    const w=world();await stage(w.candidate,w.importRoot);
    assert.throws(()=>applyPending(w.profile,w.importRoot,{after:s=>{if(s===crashAfter)throw new Error('crash');}}));
    if(crashAfter<3){
      assert.equal(applyPending(w.profile,w.importRoot).state,'verifying');
      assert(isBrowserData(w));
      markRestore(w.importRoot,'test');
    }
    // A crash after step 3 means the check never ran: the next start restores.
    assert.equal(applyPending(w.profile,w.importRoot).state,'restored');
    assert(isMine(w));
  });
}
test('a failed check puts YomiDesktop data back, also when the restore itself was interrupted',async()=>{
  const w=world();await stage(w.candidate,w.importRoot);applyPending(w.profile,w.importRoot);markRestore(w.importRoot,'no terms');
  // interrupted restore: the first folder is already gone from the profile
  fs.rmSync(path.join(w.profile,DATA_DIRS[0]),{recursive:true});
  assert.equal(applyPending(w.profile,w.importRoot).state,'restored');assert(isMine(w));
  assert.equal(applyPending(w.profile,w.importRoot),null);
});

const {browserRunning}=require('../browser-import.cjs');
test('browser lock: a live process counts as running, a stale lock from a crash does not',async()=>{
  const w=world();const lock=path.join(w.root,'browser/SingletonLock');
  fs.symlinkSync(`host-${process.pid}`,lock);assert.equal(browserRunning(w.candidate.path),true);
  fs.unlinkSync(lock);fs.symlinkSync('host-999999',lock);assert.equal(browserRunning(w.candidate.path),false);
});
test('an unreadable journal never deletes the data set aside: YomiDesktop data comes back',async()=>{
  const w=world();await stage(w.candidate,w.importRoot);
  assert.throws(()=>applyPending(w.profile,w.importRoot,{after:s=>{if(s===1)throw new Error('crash');}}));
  fs.writeFileSync(path.join(w.importRoot,'pending.json'),'{broken');
  assert.equal(applyPending(w.profile,w.importRoot).state,'restored');assert(isMine(w));
});
test('data set aside without any journal is put back, not deleted',async()=>{
  const w=world();await stage(w.candidate,w.importRoot);
  assert.throws(()=>applyPending(w.profile,w.importRoot,{after:s=>{if(s===1)throw new Error('crash');}}));
  fs.rmSync(path.join(w.importRoot,'pending.json'));
  assert.equal(applyPending(w.profile,w.importRoot).state,'restored');assert(isMine(w));
});
test('a start that keeps failing at verification restores on the next start',async()=>{
  const w=world();await stage(w.candidate,w.importRoot);
  assert.equal(applyPending(w.profile,w.importRoot).state,'verifying');      // attempt 1: app hangs / is force-quit
  assert.equal(applyPending(w.profile,w.importRoot).state,'restored');       // attempt 2: give up, data back
  assert(isMine(w));
});

// Exhaustive: crash at every single file operation (moves and deletes), then keep starting the app.
function countOps(run){let n=0;run({op:()=>{n++;}});return n;}
async function crashWorld(){const w=world();await stage(w.candidate,w.importRoot);return w;}
test('a crash at any file operation during a failed copy never loses YomiDesktop data',async()=>{
  const failedCopy=(w,hooks)=>{let r=applyPending(w.profile,w.importRoot,hooks);if(r?.state==='verifying'){markRestore(w.importRoot,'check failed');r=applyPending(w.profile,w.importRoot,hooks);}return r;};
  const w0=await crashWorld();const total=countOps(h=>failedCopy(w0,h));
  assert(total>=8,'ops counted: '+total);
  for(let k=1;k<=total;k++){
    const w=await crashWorld();let n=0;
    assert.throws(()=>failedCopy(w,{op:()=>{if(++n===k)throw new Error('crash at op '+k);}}));
    for(let i=0;i<4;i++){const r=applyPending(w.profile,w.importRoot);if(!r)break;if(r.state==='verifying')markRestore(w.importRoot,'check failed');}
    assert(isMine(w),'data lost after crash at op '+k);
    assert(!fs.existsSync(path.join(w.importRoot,'pending.json')),'journal left after crash at op '+k);
  }
});
test('a crash at any file operation during a good copy ends with the copy and a full backup',async()=>{
  const w0=await crashWorld();const total=countOps(h=>applyPending(w0.profile,w0.importRoot,h));
  assert(total>=6,'ops counted: '+total);
  for(let k=1;k<=total;k++){
    const w=await crashWorld();let n=0;
    assert.throws(()=>applyPending(w.profile,w.importRoot,{op:()=>{if(++n===k)throw new Error('crash');}}));
    const r=applyPending(w.profile,w.importRoot);
    if(r.state==='verifying'){commit(w.importRoot,{});assert(isBrowserData(w),'op '+k);assert.equal(w.read(`app/browser-import/backup/${DATA_DIRS[0]}/data.ldb`),'mine '+DATA_DIRS[0],'backup lost at op '+k);}
    else assert(isMine(w),'op '+k);  // crashed after the check point: rolled back safely
  }
});
test('staging is refused while data set aside is waiting to be put back',async()=>{
  const w=world();fs.mkdirSync(path.join(w.importRoot,'backup.new',DATA_DIRS[0]),{recursive:true});
  await assert.rejects(stage(w.candidate,w.importRoot),{code:'pending'});
});

// ---- Plan 5 (A1-A4, A7) ----
const {recover,countsMatch}=require('../browser-import.cjs');
// An older copy's backup in <importRoot>/backup that must never come back into the profile.
async function olderWorld(noSettings){
  const w=world();
  if(noSettings){fs.rmSync(path.join(w.candidate.path,DATA_DIRS[2]),{recursive:true});w.candidate.hasSettings=false;}
  await stage(w.candidate,w.importRoot);
  for(const d of [DATA_DIRS[0],DATA_DIRS[2]]){const f=path.join(w.importRoot,'backup',d,'data.ldb');fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,'older '+d);}
  return w;
}
// backup: still the older one, this copy's (swap done), or gone (the swap deletes the older one first).
const backupOk=w=>['older '+DATA_DIRS[0],'mine '+DATA_DIRS[0],null].includes(w.read(`app/browser-import/backup/${DATA_DIRS[0]}/data.ldb`));
const ended=w=>!fs.existsSync(path.join(w.importRoot,'pending.json'));
test('A1: a failed swap at any operation is put back by recover, the older backup unused',async()=>{
  for(const noSettings of [false,true]){
  const w0=await olderWorld(noSettings);const total=countOps(h=>applyPending(w0.profile,w0.importRoot,h));
  for(let k=1;k<=total;k++){
    const w=await olderWorld(noSettings);let n=0;
    const r=recover(w.profile,w.importRoot,{op:()=>{if(++n===k)throw new Error('crash at op '+k);}});
    assert.equal(r.state,'restored','op '+k);assert(isMine(w),'op '+k);assert(backupOk(w),'op '+k);assert(ended(w),'op '+k);
  }
  }
});
test('A2: a crash at backup.new or at the setAside write never brings back an older backup',async()=>{
  for(const [at,noSettings] of [['mkdir',false],['write',false],['mkdir',true],['write',true]]){
    const w=await olderWorld(noSettings);let thrown=false;
    const r=recover(w.profile,w.importRoot,{op:kind=>{if(kind===at&&!thrown){thrown=true;throw new Error('crash at '+at);}}});
    assert.equal(r.state,'restored',at);assert(isMine(w),at);assert.equal(w.read(`app/browser-import/backup/${DATA_DIRS[0]}/data.ldb`),'older '+DATA_DIRS[0],at);assert(ended(w),at);
  }
});
test('A2: a restore interrupted at any operation resumes with the same decision',async()=>{
  for(const noSettings of [false,true]){
  const w0=await olderWorld(noSettings);const forward=countOps(h=>applyPending(w0.profile,w0.importRoot,h));
  for(let j=1;j<=forward;j++){
    const wc=await olderWorld(noSettings);let c=0;recover(wc.profile,wc.importRoot,{op:()=>{if(++c===j)throw new Error('crash');}});const restoreOps=c-j;
    for(let k=1;k<=restoreOps;k++){
      const w=await olderWorld(noSettings);let n=0;
      assert.throws(()=>recover(w.profile,w.importRoot,{op:()=>{n++;if(n===j||n===j+k)throw new Error('crash');}}));
      assert.equal(recover(w.profile,w.importRoot).state,'restored',`ops ${j}/${k}`);
      assert(isMine(w),`ops ${j}/${k}`);assert(backupOk(w),`ops ${j}/${k}`);assert(ended(w),`ops ${j}/${k}`);
    }
  }
  }
});
test('A2: a journal from the old code (no setAside, no failedStep) after the swap restores from backup',async()=>{
  const w=await olderWorld();assert.equal(applyPending(w.profile,w.importRoot).state,'verifying');
  const file=path.join(w.importRoot,'pending.json');const {setAside,...old}=JSON.parse(fs.readFileSync(file,'utf8'));
  fs.writeFileSync(file,JSON.stringify({...old,step:'restore'}));
  assert.equal(applyPending(w.profile,w.importRoot).state,'restored');assert(isMine(w));assert(ended(w));
});
test('A3: a browser profile without settings keeps YomiDesktop settings, also after a restore',async()=>{
  for(const fail of [false,true]){
    const w=world();fs.rmSync(path.join(w.candidate.path,DATA_DIRS[2]),{recursive:true});w.candidate.hasSettings=false;
    await stage(w.candidate,w.importRoot);assert.equal(applyPending(w.profile,w.importRoot).state,'verifying');
    assert.equal(w.read(`app/profile/${DATA_DIRS[0]}/data.ldb`),'browser '+DATA_DIRS[0]);
    assert.equal(w.read(`app/profile/${DATA_DIRS[2]}/data.ldb`),'mine '+DATA_DIRS[2]);
    if(fail){markRestore(w.importRoot,'test');assert.equal(applyPending(w.profile,w.importRoot).state,'restored');assert(isMine(w));}
  }
});
test('A4: countsMatch compares stored and live counts the way Yomitan does',()=>{
  const dict=(title,counts,extra={})=>({title,counts,...extra});
  const c=(terms,media)=>({terms:{total:terms},media:{total:media}});
  const live=(terms,media)=>({terms,termMeta:0,kanji:0,kanjiMeta:0,tagMeta:0,media});
  assert.equal(countsMatch([dict('A',c(10,2))],[live(10,2)]).ok,true);
  const bad=countsMatch([dict('A',c(10,2)),dict('B',c(5,0))],[live(10,2),live(4,0)]);
  assert.deepEqual(bad,{ok:false,title:'B',field:'terms',stored:5,live:4});
  assert.equal(countsMatch([dict('A',{terms:{total:3}})],[live(3,99)]).ok,true);  // media not stored: skipped
  assert.equal(countsMatch([dict('A',c(3,0),{importSuccess:false})],[live(0,0)]).ok,true);
  assert.equal(countsMatch([dict('A',c(3,0)),dict('A',c(3,0))],[live(6,0),live(6,0)]).ok,true);  // duplicate title
  assert.equal(countsMatch([dict('A',undefined)],[live(0,0)]).ok,true);
});
test('A7: a profile that cannot be read is skipped, the others are still listed',{skip:process.getuid?.()===0},()=>{
  const root=tree();const db=path.join(root,'BraveSoftware/Brave-Browser/Default',`IndexedDB/chrome-extension_${YOMITAN_ID}_0.indexeddb.leveldb`);
  fs.chmodSync(db,0o000);
  try{assert.deepEqual(findYomitanProfiles(root).map(f=>f.browser),['Google Chrome']);}finally{fs.chmodSync(db,0o755);}
});
