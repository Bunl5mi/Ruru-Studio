(() => {
'use strict';
const plan=$('plan');
const panel=$('repairPanel');
const input=$('repairInput');
const prefix='ruru_encrypted_plan_v1_';
let errorIndex=-1;
let context=null;
let history=[];
let timer=0;
let revision=0;
let savedRaw='';
let lastProject='';
const own=(obj,key)=>Object.prototype.hasOwnProperty.call(obj,key);
const isObject=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const projectId=()=>state.repo.toLowerCase()+'@'+state.branch;
const draftKey=()=>prefix+projectId();
const vaultSalt=()=>readStore(STORE.vault,null)?.salt||'';
const active=()=>!state.locked&&!!state.repo&&!!state.sha;
const available=()=>active()&&!!draftCryptoKey&&!!window.crypto?.subtle&&!!vaultSalt();
const shapes={replace:['find','replace'],insertBefore:['find','content'],insertAfter:['find','content'],replaceBetween:['start','end','content'],deleteBetween:['start','end'],create:['content'],overwrite:['content'],rename:['to'],deleteFile:[]};
const operations=['set','replace','before','after','remove'];
function clearRepair(){
 context=null;panel.hidden=true;input.value='';
 $('repairInfo').textContent='';$('repairSchema').textContent='';
 $('repairPreview').textContent='';$('repairPreview').hidden=true;
 $('repairError').textContent='';$('repairError').hidden=true;
}
function updateButtons(){
 $('undoRepair').disabled=!history.length||state.busy||!active();
 $('openRepair').disabled=state.busy||!active()||!plan.value.trim()||projectProtected();
 $('repairCurrent').disabled=state.busy||!active()||projectProtected();
 $('repairPanel').inert=state.busy;
 $('draftTools').inert=state.busy;
}
function showDraft(message){
 let item=null;
 if(active())item=readStore(draftKey(),null);
 $('restoreDraft').disabled=!item||!available()||item.salt!==vaultSalt();
 $('removeDraft').disabled=!item||!active();
 if(message){$('draftInfo').textContent=message;return;}
 if(!active()){$('draftInfo').textContent='连接项目后可使用加密草稿。';return;}
 if(!available()){$('draftInfo').textContent='启用并解锁本机保险箱后，可自动加密暂存方案。';return;}
 if(item&&item.salt!==vaultSalt()){$('draftInfo').textContent='此草稿使用旧保险箱加密，当前无法读取。';return;}
 $('draftInfo').textContent=item?'已加密暂存 · '+new Date(item.time).toLocaleString('zh-CN')+(item.sha!==state.sha?' · 旧版本草稿':''):'自动加密暂存已开启 · 当前项目暂无草稿';
}
function scheduleDraft(){
 clearTimeout(timer);revision++;
 if(!plan.value.trim()||!available()){showDraft();return;}
 if(plan.value===savedRaw){showDraft();return;}
 $('draftInfo').textContent='等待加密暂存…';
 timer=setTimeout(()=>{void saveDraft();},650);
}
async function saveDraft(){
 clearTimeout(timer);
 if(!available()||!plan.value.trim()||plan.value===savedRaw)return;
 const raw=plan.value,key=draftCryptoKey,id=draftKey(),sha=state.sha,salt=vaultSalt(),rev=revision;
 try{
  if(encoder.encode(raw).length>5000000)throw new Error('方案超过 5MB，未暂存');
  if(containsCredential(raw))throw new Error('方案可能含有密钥，已停止暂存');
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const additionalData=encoder.encode(JSON.stringify([id,sha,salt]));
  const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData},key,encoder.encode(raw));
  if(rev!==revision||!available()||key!==draftCryptoKey||id!==draftKey()||sha!==state.sha||raw!==plan.value||salt!==vaultSalt())return;
  writeStore(id,{version:1,sha,salt,time:Date.now(),iv:bytesToBase64(iv),data:bytesToBase64(new Uint8Array(data))});
  savedRaw=raw;showDraft();
 }catch(error){
  if(rev===revision&&active())showDraft('暂存失败：'+(error.name==='QuotaExceededError'?'本机空间不足，请先导出或复制方案。':error.message));
 }
}
function clearDraft(){
 clearTimeout(timer);revision++;savedRaw='';
 if(active())localStorage.removeItem(draftKey());
 showDraft();
}
function reset(){
 clearTimeout(timer);revision++;history=[];savedRaw='';errorIndex=-1;
 $('repairCurrent').hidden=true;clearRepair();updateButtons();
}
function parseJSON(raw){
 try{return JSON.parse(raw.trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,''));}
 catch{throw new Error('修复指令不是完整 JSON，请检查复制内容');}
}
async function fingerprint(raw){
 if(!crypto.subtle)throw new Error('当前环境不支持方案指纹，请使用 HTTPS');
 const data=await crypto.subtle.digest('SHA-256',encoder.encode(raw));
 return Array.from(new Uint8Array(data),v=>v.toString(16).padStart(2,'0')).join('');
}
async function snapshot(){
 requireRepo();requireEditableProject();
 const raw=plan.value;const epoch=state.projectEpoch;
 const parsed=parsePlan(raw);
 const id=await fingerprint(raw);
 if(!active()||epoch!==state.projectEpoch||raw!==plan.value)throw new Error('原方案或项目已变化，请重新打开局部修复');
 return {raw,parsed,id,epoch,repo:state.repo,branch:state.branch,sha:state.sha};
}
function verify(ctx){
 if(!ctx||!active()||ctx.raw!==plan.value||ctx.epoch!==state.projectEpoch||ctx.repo!==state.repo||ctx.branch!==state.branch||ctx.sha!==state.sha)throw new Error('项目或原方案已变化，请重新打开局部修复');
 requireEditableProject();
}
function sample(ctx,index){
 const item=ctx.parsed.changes[index];
 return {project:ctx.repo,branch:ctx.branch,planId:ctx.id,fixes:[{index:index+1,file:item.file,op:'set',fields:{[own(item,'find')?'find':own(item,'start')?'start':own(item,'content')?'content':'file']:'填写修正后的内容'}}]};
}
function info(ctx,index){
 const lines=['仓库：'+ctx.repo,'分支：'+ctx.branch,'提交：'+ctx.sha,'原方案指纹：'+ctx.id,'修改项总数：'+ctx.parsed.changes.length];
 const item=ctx.parsed.changes[index];
 if(item){
  lines.push('目标序号：'+(index+1),'目标文件：'+item.file,'原操作：'+item.action);
  for(const key of ['find','start','end'])if(typeof item[key]==='string')lines.push(key+'：'+JSON.stringify(item[key].slice(0,2000))+(item[key].length>2000?'（已截断）':''));
 }
 lines.push('修复格式：project、branch、planId、fixes。每项包含 index、file、op。set 使用 fields，replace/before/after 使用 change，remove 无其他字段。序号按原方案计算。');
 return lines.join('\n');
}
async function annotate(){
 if(errorIndex<0||!state.error||state.error.includes('敏感内容'))return;
 const ctx=await snapshot();
 if(!ctx.parsed.changes[errorIndex])return;
 const text=state.error+'\n\n—— 局部修复资料 ——\n'+info(ctx,errorIndex);
 if(containsCredential(text))return;
 state.error=text;$('errorText').textContent=text;
 $('repairCurrent').hidden=false;
}
async function open(index){
 const ctx=await snapshot();
 if(!ctx.parsed.changes[index])index=0;
 clearRepair();context=ctx;context.index=index;
 $('repairInfo').textContent=ctx.repo+' · '+ctx.branch+'\n共 '+ctx.parsed.changes.length+' 项 · 指纹 '+ctx.id.slice(0,16)+'\n当前第 '+(index+1)+' 项：'+ctx.parsed.changes[index].file;
 $('repairSchema').textContent=JSON.stringify(sample(ctx,index),null,2);
 panel.hidden=false;panel.scrollIntoView({behavior:'smooth',block:'start'});
}
function keysOnly(value,allowed){
 const extra=Object.keys(value).filter(key=>!allowed.includes(key));
 if(extra.length)throw new Error('不支持的字段：'+extra.join('、'));
}
function validateChange(item){
 if(!isObject(item)||typeof item.action!=='string'||!own(shapes,item.action))throw new Error('修改项的操作类型无效');
 validatePath(item.file);
 const fields=shapes[item.action];
 keysOnly(item,['file','action',...fields]);
 for(const key of fields){
  if(typeof item[key]!=='string')throw new Error('缺少文本字段：'+key);
  if(['find','start','end','to'].includes(key)&&!item[key])throw new Error(key+' 不能为空');
 }
 if(item.action==='rename')validatePath(item.to);
 return item;
}
function build(ctx,command){
 verify(ctx);
 if(!isObject(command))throw new Error('请粘贴局部修复 JSON');
 keysOnly(command,['project','branch','planId','fixes']);
 if(command.project!==ctx.repo||command.branch!==ctx.branch)throw new Error('修复指令与当前仓库或分支不一致');
 if(command.planId!==ctx.id)throw new Error('原方案指纹不一致，请重新复制错误报告');
 if(!Array.isArray(command.fixes)||!command.fixes.length||command.fixes.length>300)throw new Error('一次可提供 1 至 300 条修复指令');
 const changes=ctx.parsed.changes;const map=new Map();const report=[];let sensitive=false;
 for(const fix of command.fixes){
  if(!isObject(fix)||!Number.isInteger(fix.index)||fix.index<1||fix.index>changes.length)throw new Error('修复序号超出原方案范围');
  const i=fix.index-1;const original=changes[i];
  if(map.has(i))throw new Error('第 '+fix.index+' 项重复，请合并后再修复');
  if(!isObject(original)||typeof original.file!=='string'||fix.file!==original.file)throw new Error('第 '+fix.index+' 项目标文件不一致');
  validatePath(fix.file);
  const op=fix.op||'set';
  if(!operations.includes(op))throw new Error('不支持的修复方式：'+op);
  let result=[];let label='';
  if(op==='set'){
   const flat=['find','replace','start','end','content','to'];
   keysOnly(fix,['index','file','op','fields',...flat]);
   const direct=Object.fromEntries(flat.filter(k=>own(fix,k)).map(k=>[k,fix[k]]));
   if(own(fix,'fields')&&Object.keys(direct).length)throw new Error('fields 与直接字段不能混用');
   const fields=own(fix,'fields')?fix.fields:direct;
   if(!isObject(fields)||!Object.keys(fields).length)throw new Error('请提供需要修复的字段');
   if(!own(shapes,original.action))throw new Error('原操作类型无效，请使用整项替换');
   keysOnly(fields,shapes[original.action]);
   result=[validateChange({...original,...fields})];
   label='修改字段 '+Object.keys(fields).join('、');
  }else if(op==='remove'){
   keysOnly(fix,['index','file','op']);label='移除操作';sensitive=true;
  }else{
   keysOnly(fix,['index','file','op','change']);
   const change=validateChange(fix.change);
   if(op==='replace'){result=[change];label='整项替换';}
   if(op==='before'){result=[change,original];label='前方插入';}
   if(op==='after'){result=[original,change];label='后方插入';}
   label+=' → '+change.action+' '+change.file;
   if(change.file!==original.file)sensitive=true;
  }
  if(result.some(item=>['deleteFile','overwrite','rename'].includes(item.action)))sensitive=true;
  map.set(i,result);report.push('第 '+fix.index+' 项 · '+original.file+'\n'+label);
 }
 const next=changes.flatMap((item,i)=>map.has(i)?map.get(i):[item]);
 if(!next.length||next.length>300)throw new Error('修复后需要保留 1 至 300 项操作');
 if(JSON.stringify(next)===JSON.stringify(changes))throw new Error('修复指令没有产生实际变化');
 const raw=JSON.stringify({...ctx.parsed,changes:next},null,2);
 if(encoder.encode(raw).length>5000000)throw new Error('修复后的方案超过 5MB');
 if(containsCredential(raw))throw new Error('修复后的方案可能含有密钥，已停止');
 parsePlan(raw);
 return {raw,report:report.join('\n\n')+'\n\n原方案 '+changes.length+' 项 → 修复后 '+next.length+' 项',sensitive};
}
function setPlan(raw){
 plan.value=raw;invalidate();$('errorBox').hidden=true;
 state.error='';state.errorFile='';errorIndex=-1;
 $('repairCurrent').hidden=true;clearRepair();scheduleDraft();updateButtons();
}
bind('openRepair',()=>open(errorIndex>=0?errorIndex:0));
bind('repairCurrent',()=>open(errorIndex));
$('closeRepair').onclick=()=>{if(!state.busy)clearRepair();};
$('clearRepair').onclick=()=>{if(state.busy)return;input.value='';$('repairError').hidden=true;$('repairPreview').hidden=true;};
input.oninput=()=>{$('repairPreview').hidden=true;$('repairError').hidden=true;};
$('pasteRepair').onclick=async()=>{
 if(state.busy||state.locked||!context)return;
 const ctx=context;const old=input.value;
 try{
  const text=await navigator.clipboard.readText();
  if(state.busy||state.locked||ctx!==context||input.value!==old)return;
  verify(ctx);
  if(text.length>5000000||containsCredential(text)){toast('指令过长或可能包含密钥');return;}
  input.value=text;input.dispatchEvent(new Event('input'));toast('已粘贴修复指令');
 }catch{if(ctx===context&&!state.locked){input.focus();toast('请长按输入框粘贴');}}
};
bind('copyRepairInfo',async()=>{
 verify(context);const text=info(context,context.index);
 if(containsCredential(text))throw new Error('资料可能包含敏感内容');
 await copy(text);
});
bind('applyRepair',async()=>{
 const ctx=context;let result;
 try{
  verify(ctx);
  if(input.value.length>5000000||containsCredential(input.value))throw new Error('指令过长或含有敏感内容');
  result=build(ctx,parseJSON(input.value));
  $('repairPreview').textContent=result.report;$('repairPreview').hidden=false;
  $('repairError').hidden=true;
 }catch(error){$('repairError').textContent=error.message;$('repairError').hidden=false;throw error;}
 const ok=await dialog('确认局部修复',result.report+(result.sensitive?'\n\n包含移除、跨文件或敏感操作，请仔细核对。':'')+'\n\n应用后将重新检查全部操作，不会直接提交。','应用修复');
 if(!ok)return;verify(ctx);
 history.push({raw:ctx.raw,after:result.raw,epoch:state.projectEpoch});
 if(history.length>5)history.shift();
 setPlan(result.raw);
 await saveDraft();
 await checkPlan();toast('局部修复完成，完整检查已通过');
});
bind('undoRepair',async()=>{
 requireRepo();requireEditableProject();
 const item=history[history.length-1];
 if(!item||item.epoch!==state.projectEpoch||plan.value!==item.after)throw new Error('当前方案已变化，无法撤销本次修复');
 const ok=await dialog('撤销局部修复','将恢复到上一次修复之前的完整方案，并重新检查。','恢复');
 if(!ok||item.epoch!==state.projectEpoch||plan.value!==item.after)return;
 history.pop();setPlan(item.raw);await saveDraft();await checkPlan();
});
bind('restoreDraft',async()=>{
 requireRepo();requireEditableProject();
 if(!available())throw new Error('请先解锁本机保险箱');
 const key=draftCryptoKey,id=draftKey(),item=readStore(id,null),epoch=state.projectEpoch;
 if(!item||item.version!==1||item.salt!==vaultSalt())throw new Error('草稿不存在或与当前保险箱不匹配');
 if(item.sha!==state.sha)throw new Error('仓库版本已经变化，已阻止恢复旧版本方案');
 let raw;
 try{
  const additionalData=encoder.encode(JSON.stringify([id,item.sha,item.salt]));
  const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:base64ToBytes(item.iv),additionalData},key,base64ToBytes(item.data));
  raw=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
 }catch{throw new Error('草稿无法解密，原方案未改变');}
 if(!available()||key!==draftCryptoKey||epoch!==state.projectEpoch||id!==draftKey())throw new Error('项目已变化');
 if(containsCredential(raw))throw new Error('草稿可能包含敏感内容');
 const ok=await dialog('恢复加密草稿',state.repo+' · '+state.branch+'\n'+new Date(item.time).toLocaleString('zh-CN')+'\n'+fmt(raw.length)+' 字符'+(plan.value.trim()?'\n\n将替换当前输入框中的内容。':''),'恢复草稿');
 if(!ok||epoch!==state.projectEpoch||id!==draftKey())return;
 history=[];savedRaw=raw;setPlan(raw);showDraft();
 plan.scrollIntoView({behavior:'smooth',block:'start'});toast('草稿已恢复，请重新检查更新');
});
bind('removeDraft',async()=>{
 requireRepo();const id=draftKey();
 const ok=await dialog('删除本机草稿','仅删除当前仓库及分支的加密草稿，保留输入框里的内容。','删除');
 if(!ok||id!==draftKey())return;
 clearDraft();toast('已删除本机草稿');
});
plan.addEventListener('input',()=>{
 history=[];errorIndex=-1;$('repairCurrent').hidden=true;clearRepair();
 scheduleDraft();updateButtons();
});
window.addEventListener('ruru-plan-error',event=>{
 const i=event.detail?.index;errorIndex=Number.isInteger(i)?i:-1;
 $('repairCurrent').hidden=true;
});
window.addEventListener('ruru-plan-check',()=>{
 errorIndex=-1;$('repairCurrent').hidden=true;
 if(history.length&&history[history.length-1].after!==plan.value)history=[];
 if(context&&context.raw!==plan.value)clearRepair();
 scheduleDraft();updateButtons();
});
window.addEventListener('ruru-plan-committed',()=>{reset();clearDraft();});
window.addEventListener('ruru-project-ready',()=>{
 const current=projectId()+'@'+state.sha;
 reset();
 if(lastProject&&lastProject!==current&&plan.value.trim())$('draftInfo').textContent='项目版本已变化，请重新确认方案。';
 else showDraft();
 lastProject=current;
});
window.addEventListener('ruru-session-clear',()=>{
 reset();lastProject='';$('draftInfo').textContent='';
 $('restoreDraft').disabled=true;$('removeDraft').disabled=true;
});
window.addEventListener('ruru-vault-ready',()=>{savedRaw='';revision++;showDraft();scheduleDraft();});
document.addEventListener('visibilitychange',()=>{if(document.hidden)void saveDraft();});
window.addEventListener('pagehide',()=>{void saveDraft();});
new MutationObserver(updateButtons).observe($('checkPlan'),{attributes:true,attributeFilter:['disabled']});
window.RuruRepair=Object.freeze({annotate});
showDraft();updateButtons();
})();
