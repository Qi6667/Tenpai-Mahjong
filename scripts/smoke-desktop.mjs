import { spawn } from 'node:child_process';
import { readFile, mkdir, unlink } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const {version} = JSON.parse(await readFile('package.json','utf8'));
const exe = path.resolve(`release/Tenpai-Mahjong-${version}-win-x64.exe`);
const report = path.resolve('.local/desktop-smoke.json');
await mkdir(path.dirname(report),{recursive:true});
await unlink(report).catch(error=>{if(error.code!=='ENOENT')throw error;});
const env = {...process.env}; delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(exe,['--local','--desktop-smoke-report='+report],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});
let logs='';child.stdout.on('data',data=>{logs=(logs+data).slice(-6000);});child.stderr.on('data',data=>{logs=(logs+data).slice(-6000);});
child.once('error',error=>{console.error(error);process.exit(1);});
const deadline=Date.now()+90000;
const timer=setInterval(async()=>{
  try {
    const data=JSON.parse(await readFile(report,'utf8'));
    clearInterval(timer);assert.equal(data.success,true,JSON.stringify(data));assert.equal(data.packaged,true);assert.equal(data.endpoints.length,4);
    console.log(JSON.stringify({executable:exe,...data},null,2));process.exit(0);
  } catch(error) {
    if(error.code!=='ENOENT' && !(error instanceof SyntaxError)){clearInterval(timer);console.error(error,logs);process.exit(1);}
    if(Date.now()>deadline){clearInterval(timer);child.kill();console.error('Portable EXE startup timed out',logs);process.exit(1);}
  }
},250);
