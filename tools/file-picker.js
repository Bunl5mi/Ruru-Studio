(() => {
'use strict';
const panel=$('filePicker');
const input=$('pickPaths');
let revision=0;
let pickerEpoch=-1;
function active(){return !state.locked&&!!state.sha&&pickerEpoch===state.projectEpoch;}
function setPanel(show){
 panel.hidden=!show;
 $('openFilePicker').setAttribute('aria-expanded',String(show));
 if(show){
  pickerEpoch=state.projectEpoch;
  $('pickProject').textContent=state.repo+' · '+state.branch+' · '+state.sha.slice(0,7);
  refresh();
  panel.scrollIntoView({behavior:'smooth',block:'start'});
 }
}
function reset(){
 revision++;
 pickerEpoch=-1;
 input.value='';
 $('pickKeep').checked=false;
 $('pickSummary').textContent='';
 $('pickIssues').replaceChildren();
 $('pickMatches').textContent='';
 $('pickPreview').hidden=true;
 $('pickPreview').open=false;
 $('pickProject').textContent='';
 $('onlySelected').setAttribute('aria-pressed','false');
 $('onlySelected').textContent='仅看已选';
 $('search').value='';
 setPanel(false);
}
function normalize(value){
 let text=value.trim().replace(/^[-*•+]\s+/,'').replace(/^\d+[.、)]\s+/,'').trim();
 text=text.replace(/^`+|`+$/g,'').trim();
 if(text.length>1&&((text.startsWith('"')&&text.endsWith('"'))||(text.startsWith("'")&&text.endsWith("'"))))text=text.slice(1,-1).trim();
 if(/^https?:\/\//i.test(text)){
  let url;
  try{url=new URL(text);}catch{return null;}
  if(url.protocol!=='https:'||url.hostname!=='github.com'||url.username||url.password||url.port)return null;
  let path;
  try{path=decodeURIComponent(url.pathname);}catch{return null;}
  const prefix='/'+state.repo+'/blob/';
  if(!path.toLowerCase().startsWith(prefix.toLowerCase()))return null;
  path=path.slice(prefix.length);
  const reference=[state.branch,state.sha].find(ref=>path.startsWith(ref+'/'));
  if(!reference)return null;
  text=path.slice(reference.length+1);
 }
 if(text.startsWith('./'))text=text.slice(2);
 return text;
}
function parse(){
 if(!active())throw new Error('项目已变化，请重新打开清单选取');
 const raw=input.value.trim();
 if(raw.length>100000)throw new Error('清单过长，请只粘贴文件路径');
 if(containsCredential(raw))throw new Error('清单可能含有密钥，请勿粘贴敏感内容');
 const parts=raw.split(/\r?\n/).filter(line=>!/^\s*```(?:text|txt|plaintext)?\s*$/i.test(line)).flatMap(line=>line.split(/[,，]/)).map(s=>s.trim()).filter(Boolean);
 if(parts.length>500)throw new Error('一次最多处理 500 条文件路径');
 const chosen=new Set();const issues=[];const seen=new Set();
 let duplicate=0;
 for(const source of parts){
  const path=normalize(source);
  const key=path||source;
  if(seen.has(key)){duplicate++;continue;}
  seen.add(key);
  if(!path){issues.push({source,reason:'链接不属于当前仓库或分支'});continue;}
  if(state.files.has(path)){chosen.add(path);continue;}
  let reason='未找到';
  if(state.allPaths.has(path))reason='不可读取或不是允许的文本文件';
  else{try{validatePath(path);}catch{reason='路径或文件类型不受支持';}}
  issues.push({source,path,reason});
 }
 const matches=chosen.size;
 if($('pickKeep').checked){for(const path of state.selected)if(state.files.has(path))chosen.add(path);}
 const paths=[...chosen];
 const bytes=paths.reduce((sum,path)=>sum+(state.files.get(path)?.size||0),0);
 return {paths,issues,duplicate,matches,bytes,count:parts.length};
}
function candidates(path){
 if(!path)return [];
 const target=path.toLowerCase();const file=target.split('/').pop();
 if(!file)return [];
 const score=p=>{
  const lower=p.toLowerCase();const name=lower.split('/').pop();
  if(lower===target)return 0;
  if(lower.endsWith('/'+target))return 1;
  if(name===file)return 2;
  const a=name.replace(/\.[^.]+$/,'');const b=file.replace(/\.[^.]+$/,'');
  if(Math.min(a.length,b.length)>=3&&(a.includes(b)||b.includes(a)))return 3;
  return 9;
 };
 return [...state.files.keys()].map(path=>({path,score:score(path)})).filter(item=>item.score<9).sort((a,b)=>a.score-b.score||a.path.localeCompare(b.path)).slice(0,3).map(item=>item.path);
}
function revise(source,replacement){
 if(!active()||state.busy)return;
 input.value=input.value.split(/[,，\r\n]+/).map(v=>v.trim()===source?replacement:v.trim()).filter(Boolean).join('\n');
 refresh();
}
function refresh(){
 revision++;
 if(panel.hidden)return;
 const summary=$('pickSummary');const issues=$('pickIssues');
 issues.replaceChildren();
 $('pickMatches').textContent='';
 $('pickPreview').hidden=true;
 for(const id of ['pickCopy','pickApply','pickExport'])$(id).disabled=true;
 let data;
 try{data=parse();}catch(error){summary.textContent=error.message;summary.className='danger';return;}
 if(!data.count){summary.textContent='支持多行路径、逗号、Markdown 清单及当前分支的 GitHub 文件链接。';summary.className='muted';return;}
 summary.className=data.issues.length?'danger':'good';
 summary.textContent='匹配 '+data.matches+' 个 · 未匹配 '+data.issues.length+' 个 · 重复 '+data.duplicate+' 个\n最终选取 '+data.paths.length+' 个文件 · '+(data.bytes/1024).toFixed(1)+' KB';
 $('pickMatches').textContent=data.paths.join('\n');
 $('pickPreview').hidden=!data.paths.length;
 for(const item of data.issues.slice(0,20)){
  const box=node('div','pick-issue');
  box.append(node('div','danger',item.reason+'：'+item.source.slice(0,250)));
  if(item.reason==='未找到'){
   for(const path of candidates(item.path))box.append(button('改选：'+path,()=>revise(item.source,path),'pick-suggestion'));
  }
  box.append(button('从清单移除此项',()=>revise(item.source,''),'link'));
  issues.append(box);
 }
 if(data.issues.length>20)issues.append(node('p','note','为保持流畅，先显示前 20 个未匹配项。'));
 const disabled=!data.matches||data.issues.length>0;
 for(const id of ['pickCopy','pickApply','pickExport'])$(id).disabled=disabled;
}
function verified(){
 requireRepo();
 const result=parse();
 if(result.issues.length||!result.matches)throw new Error('请先处理未匹配项');
 return result.paths;
}
$('openFilePicker').onclick=()=>{
 if(state.busy||state.locked)return;
 if(!state.sha){toast('请先连接 GitHub 项目');return;}
 setPanel(panel.hidden);
};
$('closeFilePicker').onclick=()=>setPanel(false);
$('pickKeep').onchange=refresh;
input.addEventListener('input',refresh);
$('clearPaths').onclick=()=>{input.value='';refresh();};
$('pastePaths').onclick=async()=>{
 if(state.busy||!active())return;
 const before=revision;
 try{
  const text=await navigator.clipboard.readText();
  if(!active()||state.busy||panel.hidden||before!==revision)return;
  if(text.length>100000){toast('请只粘贴文件路径清单');return;}
  if(containsCredential(text)){toast('剪贴板内容可能含有密钥，已停止粘贴');return;}
  input.value=text;refresh();
 }catch{if(active()&&!panel.hidden){input.focus();toast('请长按输入框粘贴文件清单');}}
};
bind('pickExport',async()=>{const paths=verified();await exportTxt(paths);});
bind('pickCopy',async()=>{const paths=verified();const text=await collectFiles(paths);const header=['Ruru Studio','仓库：'+state.repo,'分支：'+state.branch,'提交：'+state.sha].join('\n');await copy(header+'\n'+text);});
bind('pickApply',async()=>{
 const paths=verified();
 const changed=paths.length!==state.selected.size||paths.some(p=>!state.selected.has(p));
 if(changed&&state.chat.length){
  const ok=await dialog('更换 AI 文件范围','应用清单会清空当前内置 AI 对话。只需要导出源码时，可以直接选择导出 TXT。','应用勾选');
  if(!ok||!active())return;
 }
 if(changed){state.selected=new Set(paths);clearChat();}
 $('onlySelected').setAttribute('aria-pressed','true');
 $('onlySelected').textContent='查看全部';
 $('search').value='';
 setPanel(false);renderFiles();
 window.dispatchEvent(new Event('ruru-selection-change'));
 toast('已选取 '+paths.length+' 个文件');
});
$('onlySelected').onclick=()=>{
 if(state.busy||state.locked)return;
 const next=$('onlySelected').getAttribute('aria-pressed')!=='true';
 if(next&&!state.selected.size){toast('还没有勾选文件');return;}
 $('onlySelected').setAttribute('aria-pressed',String(next));
 $('onlySelected').textContent=next?'查看全部':'仅看已选';
 $('search').value='';renderFiles();
};
bind('copySelectedPaths',async()=>{
 if(!state.selected.size)throw new Error('请先勾选文件');
 await copy([...state.selected].sort().join('\n'));
});
window.addEventListener('ruru-selection-change',refresh);
window.addEventListener('ruru-project-ready',reset);
window.addEventListener('ruru-session-clear',reset);
})();
