// SPDX-License-Identifier: GPL-3.0-or-later
// macOS: find Yomitan in Chromium-based browsers. Their Yomitan has the same extension ID as YomiDesktop's engine,
// so its dictionary database and settings folders can be used as they are (see docs/macos/plan-4-browser-import.md).
'use strict';
const fs=require('node:fs');const path=require('node:path');

const YOMITAN_ID='likgccmbimhjbgkjambclfkhldnlhbnn';
const BROWSERS=[
  ['Google Chrome','Google/Chrome'],['Google Chrome Beta','Google/Chrome Beta'],['Google Chrome Canary','Google/Chrome Canary'],
  ['Chromium','Chromium'],['Brave','BraveSoftware/Brave-Browser'],['Microsoft Edge','Microsoft Edge'],['Vivaldi','Vivaldi'],['Arc','Arc/User Data'],
];
// Folders, relative to a browser profile (and to YomiDesktop's own profile), that hold Yomitan's data.
const DATA_DIRS=[
  `IndexedDB/chrome-extension_${YOMITAN_ID}_0.indexeddb.leveldb`,
  `IndexedDB/chrome-extension_${YOMITAN_ID}_0.indexeddb.blob`,
  `Local Extension Settings/${YOMITAN_ID}`,
];

const isDir=p=>{try{return fs.statSync(p).isDirectory();}catch{return false;}};
function folderBytes(dir){
  let total=0;
  for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
    const full=path.join(dir,entry.name);
    if(entry.isDirectory())total+=folderBytes(full);else if(entry.isFile())total+=fs.statSync(full).size;
  }
  return total;
}
function profileNames(browserDir){
  try{return JSON.parse(fs.readFileSync(path.join(browserDir,'Local State'),'utf8'))?.profile?.info_cache||{};}catch{return {};}
}

/** @param {string} appSupport ~/Library/Application Support */
function findYomitanProfiles(appSupport){
  const found=[];
  for(const [browser,rel] of BROWSERS){
    const browserDir=path.join(appSupport,rel);if(!isDir(browserDir))continue;
    const names=profileNames(browserDir);
    const profiles=fs.readdirSync(browserDir).filter(n=>n==='Default'||/^Profile \d+$/.test(n)).sort();
    for(const profile of profiles){
      const dir=path.join(browserDir,profile);const db=path.join(dir,DATA_DIRS[0]);
      if(!isDir(db))continue;
      found.push({id:`${rel}/${profile}`,browser,profile:String(names[profile]?.name||profile),path:dir,
        bytes:folderBytes(db),hasSettings:isDir(path.join(dir,DATA_DIRS[2]))});
    }
  }
  return found;
}

module.exports={YOMITAN_ID,DATA_DIRS,findYomitanProfiles};

// ---- Copy: stage while the app runs, apply at the next start (before anything opens the database) ----
// Journal steps in <importRoot>/pending.json: 0 staged, 1 current data moved to backup.new, 2 staged data moved in,
// 3 verifying (backup.new became backup), 'restore' put the backup back. Every step can be repeated after a crash.
const exists=p=>{try{fs.lstatSync(p);return true;}catch{return false;}};
const rm=p=>fs.rmSync(p,{recursive:true,force:true});
function readJson(file){try{return JSON.parse(fs.readFileSync(file,'utf8'));}catch{return null;}}
function writeJson(file,value){const tmp=file+'.tmp';const fd=fs.openSync(tmp,'w');try{fs.writeSync(fd,JSON.stringify(value));fs.fsyncSync(fd);}finally{fs.closeSync(fd);}fs.renameSync(tmp,file);}
function move(from,to){fs.mkdirSync(path.dirname(to),{recursive:true});fs.renameSync(from,to);}

/** A browser that is open keeps writing its database: copying it then can give a broken copy.
 *  Chromium's SingletonLock is a symlink to "<host>-<pid>"; a lock left by a crash (dead pid) does not count. */
function browserRunning(profilePath){
  const lock=path.join(path.dirname(profilePath),'SingletonLock');
  let stat;try{stat=fs.lstatSync(lock);}catch{return false;}
  if(!stat.isSymbolicLink())return true;  // unknown format: be safe
  const pid=Number(/-(\d+)$/.exec(fs.readlinkSync(lock))?.[1]);
  if(!pid)return true;
  try{process.kill(pid,0);return true;}catch(e){return e.code==='EPERM';}
}

function listFiles(dir,base=dir,out={}){
  if(!isDir(dir))return out;
  for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
    const full=path.join(dir,entry.name);
    if(entry.isDirectory())listFiles(full,base,out);else if(entry.isFile()&&entry.name!=='LOCK'){const st=fs.statSync(full);out[path.relative(base,full)]=`${st.size}:${st.mtimeMs}`;}
  }
  return out;
}
async function copyTree(from,to){
  await fs.promises.mkdir(to,{recursive:true});
  for(const entry of await fs.promises.readdir(from,{withFileTypes:true})){
    if(entry.name==='LOCK')continue;
    const a=path.join(from,entry.name),b=path.join(to,entry.name);
    if(entry.isDirectory())await copyTree(a,b);else if(entry.isFile())await fs.promises.copyFile(a,b);
  }
}

/**
 * Copies the browser's Yomitan folders into <importRoot>/staging and records the journal (step 0).
 * @returns {{dictionariesBytes:number}}
 */
async function stage(candidate,importRoot,{freeBytes,from='main',attempts=3,hooks={}}={}){
  const needed=folderBytes(path.join(candidate.path,DATA_DIRS[0]))*1.2;
  if(freeBytes!==undefined&&freeBytes<needed)throw Object.assign(new Error('no-space'),{code:'no-space'});
  if(exists(path.join(importRoot,'pending.json')))throw Object.assign(new Error('pending'),{code:'pending'});
  // Data set aside by an earlier copy that was not put back yet must never be deleted here.
  if(exists(path.join(importRoot,'backup.new')))throw Object.assign(new Error('pending'),{code:'pending'});
  const staging=path.join(importRoot,'staging');
  // The browser may stay open: its Yomitan writes these files only while installing dictionaries or saving
  // settings. A copy counts only if no source file changed (name, size, time) while it was taken; otherwise it is
  // thrown away and taken again. The check after the next start (and its rollback) remains the last guard.
  for(let attempt=1;;attempt++){
    rm(staging);
    const before=Object.fromEntries(DATA_DIRS.map(d=>[d,listFiles(path.join(candidate.path,d))]));
    try{
      for(const d of DATA_DIRS)if(isDir(path.join(candidate.path,d)))await copyTree(path.join(candidate.path,d),path.join(staging,d));
      await hooks.copied?.(attempt);
      for(const d of DATA_DIRS){
        const after=listFiles(path.join(candidate.path,d)),copy=listFiles(path.join(staging,d));
        const sizes=o=>JSON.stringify(Object.fromEntries(Object.entries(o).map(([k,v])=>[k,v.split(':')[0]])));
        if(JSON.stringify(after)!==JSON.stringify(before[d])||sizes(copy)!==sizes(after))throw Object.assign(new Error('changed'),{code:'changed'});
      }
      const db=path.join(staging,DATA_DIRS[0]);
      if(!exists(path.join(db,'CURRENT'))||!fs.readdirSync(db).some(n=>n.startsWith('MANIFEST-')))throw Object.assign(new Error('incomplete'),{code:'incomplete'});
      break;
    }catch(e){rm(staging);if(e.code!=='changed'||attempt>=attempts)throw e;await new Promise(r=>setTimeout(r,1500));}
  }
  writeJson(path.join(importRoot,'pending.json'),{step:0,from,browser:candidate.browser,profile:candidate.profile,hasSettings:candidate.hasSettings,stagedAt:new Date().toISOString()});
  return {dictionariesBytes:folderBytes(path.join(staging,DATA_DIRS[0]))};
}

/**
 * Runs at startup in the process holding the single-instance lock, before the extension or any storage opens.
 * Resumes the journal; `hooks.after(step)` lets tests stop between steps.
 * @returns {null|{state:'verifying'|'restored',browser?:string,profile?:string,hasSettings?:boolean}}
 */
function applyPending(profileDir,importRoot,hooks={}){
  const journalFile=path.join(importRoot,'pending.json');
  const staging=path.join(importRoot,'staging'),backupNew=path.join(importRoot,'backup.new'),backup=path.join(importRoot,'backup');
  // Every move and delete reports to hooks.op, so tests can stop the process at each single operation.
  const mv=(a,b)=>{move(a,b);hooks.op?.('move');},del=p=>{if(exists(p)){rm(p);hooks.op?.('rm');}};
  let journal=readJson(journalFile);
  if(!journal&&exists(journalFile))journal={step:'restore',reason:'unreadable journal'};
  if(!journal&&exists(backupNew))journal={step:'restore',reason:'data set aside without a journal'};
  if(!journal){rm(staging);return null;}  // only a copy of browser data can be left over: safe to delete
  // Reaching an earlier start's check again means that start failed or hung before it could finish: put data back.
  if(journal.step===3)journal={...journal,step:'restore',reason:'previous start did not finish the check'};
  const save=step=>{journal.step=step;writeJson(journalFile,journal);hooks.after?.(step);};
  const had=Array.isArray(journal.had)?journal.had:null;  // folders YomiDesktop had before the copy (null: unknown)
  if(journal.step==='restore'){
    // Decided per folder from what is on disk, so a restore interrupted at any operation resumes:
    // - in backup.new: the original was set aside and the profile holds a copied folder (or nothing);
    // - still in staging: never moved in, the profile still holds the original;
    // - backup.new still exists (swap not done): backup is an older copy's backup and must not be used;
    // - otherwise backup holds the original. A folder found nowhere was either restored already (had) or never
    //   existed (not had: the copied one goes). With `had` unknown nothing is deleted without a replacement.
    const swapped=!exists(backupNew);
    for(const d of DATA_DIRS){
      if(exists(path.join(backupNew,d))){del(path.join(profileDir,d));mv(path.join(backupNew,d),path.join(profileDir,d));}
      else if(exists(path.join(staging,d)))continue;
      else if(swapped&&exists(path.join(backup,d))){del(path.join(profileDir,d));mv(path.join(backup,d),path.join(profileDir,d));}
      else if(had&&!had.includes(d))del(path.join(profileDir,d));
    }
    rm(staging);rm(backupNew);fs.rmSync(journalFile,{force:true});
    return {state:'restored',browser:journal.browser,profile:journal.profile,reason:journal.reason};
  }
  if(journal.step===0){
    // Record what YomiDesktop has before touching anything; backup.new always exists from here until the swap.
    if(!had){journal.had=DATA_DIRS.filter(d=>exists(path.join(profileDir,d)));writeJson(journalFile,journal);}
    fs.mkdirSync(backupNew,{recursive:true});
    for(const d of DATA_DIRS)if(exists(path.join(profileDir,d))&&!exists(path.join(backupNew,d)))mv(path.join(profileDir,d),path.join(backupNew,d));
    save(1);
  }
  if(journal.step===1){
    for(const d of DATA_DIRS)if(exists(path.join(staging,d))){del(path.join(profileDir,d));mv(path.join(staging,d),path.join(profileDir,d));}
    save(2);
  }
  if(journal.step===2){
    // Swap only while backup.new exists: after a crash past the swap, backup already is this copy's backup.
    if(exists(backupNew)){del(backup);mv(backupNew,backup);}
    rm(staging);save(3);
  }
  return {state:'verifying',browser:journal.browser,profile:journal.profile,hasSettings:journal.hasSettings,from:journal.from};
}
/** Verification passed: keep the backup, end the journal. */
function commit(importRoot,summary){
  writeJson(path.join(importRoot,'last.json'),{...summary,appliedAt:new Date().toISOString()});
  fs.rmSync(path.join(importRoot,'pending.json'),{force:true});
}
/** Verification failed: the next start puts the backup back. */
function markRestore(importRoot,reason){
  const file=path.join(importRoot,'pending.json');const journal=readJson(file);if(!journal)return;
  writeJson(file,{...journal,step:'restore',reason:String(reason).slice(0,200)});
}

Object.assign(module.exports,{browserRunning,stage,applyPending,commit,markRestore});
