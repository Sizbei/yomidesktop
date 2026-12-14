// Usage: electron main.cjs [port] [contextsJSON]  -> prints the sweep JSON on stdout and exits.
const {app,BrowserWindow}=require('electron');
const port=process.argv[2]||'8741';const contexts=process.argv[3]||'undefined';
app.whenReady().then(async()=>{
  const w=new BrowserWindow({show:false,width:1000,height:1000,webPreferences:{backgroundThrottling:false}});
  try{
    await w.loadURL(`http://127.0.0.1:${port}/ui/index.html?state=ready&mac=1`);
    await new Promise(r=>setTimeout(r,500));
    const results=await w.webContents.executeJavaScript(`window.__sweep(${contexts})`);
    process.stdout.write(JSON.stringify(results)+'\n');
  }catch(e){console.error('sweep failed',e);process.exitCode=1;}
  app.quit();
});
