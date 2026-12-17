(() => {
'use strict';
const MAX_OUTPUT=500000;
const MAX_FILES=20;
const MAX_SOURCE=8000000;
const MAX_RULES=100;
const MAX_HITS=2000;
function integer(value,fallback,min,max){
 if(value===undefined)return fallback;
 if(!Number.isInteger(value)||value<min||value>max)throw new Error('数字必须是 '+min+' 至 '+max+' 的整数');
 return value;
}
function words(value){
 if(!Array.isArray(value)||value.length>50||value.some(v=>typeof v!=='string'||!v.trim()||v.length>500))throw new Error('关键词请使用不超过 50 项的非空文本数组');
 return [...new Set(value)];
}
function simpleRules(){
 const files=[...state.selected];
 if(!files.length)throw new Error('请先勾选需要提取的文件');
 const raw=$('extractInput').value.trim();
 if($('extractMode').value==='index'){
  const keywords=raw.split(/[\n,，]+/).map(v=>v.trim()).filter(Boolean);
  return files.map(file=>({file,type:'index',keywords}));
 }
 if(!raw)throw new Error('请填写提取内容');
 if($('extractMode').value==='keyword'){
  const keys=raw.split(/[\n,，]+/).map(v=>v.trim()).filter(Boolean);
  return files.map(file=>({file,type:'keyword',keywords:keys,before:Math.floor(number('extractBefore',0,500,5)),after:Math.floor(number('extractAfter',0,500,10)),maxHits:Math.floor(number('extractMaxHits',1,MAX_HITS,300)),caseSensitive:$('extractCase').checked}));
 }
 const ranges=raw.split(/[,，\n]+/).map(v=>v.trim()).filter(Boolean).map(v=>{
  const m=v.match(/^(\d+)\s*(?:[-~～–—]\s*(\d+))?$/);
  if(!m)throw new Error('行号格式示例：10-80，120-150');
  return {start:Number(m[1]),end:Number(m[2]||m[1])};
 });
 return files.flatMap(file=>ranges.map(range=>({file,type:'lines',...range})));
}
function parseRules(){
 if($('extractMode').value!=='rules')return simpleRules();
 const raw=$('extractInput').value.trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,'');
 let plan;
 if(!raw)throw new Error('请粘贴完整的提取规则，或切换到关键词搜索、指定行号');
 try{plan=JSON.parse(raw);}catch{throw new Error('提取规则 JSON 格式不正确。普通关键词请切换至「关键词搜索」，行号请切换至「指定行号」。');}
 if(plan?.changes)throw new Error('这是更新方案，请不要放在源码提取页面');
 if(plan?.project&&plan.project!==state.repo&&plan.project!==state.repo.split('/')[1])throw new Error('提取规则与当前项目不匹配');
 if(plan?.base&&plan.base!==state.sha)throw new Error('版本已变化，请重新确认提取规则');
 return plan?.rules;
}
function mergeRanges(ranges){
 const sorted=ranges.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
 const output=[];
 for(const range of sorted){
  const last=output[output.length-1];
  if(last&&range[0]<=last[1]+1)last[1]=Math.max(last[1],range[1]);
  else output.push(range.slice());
 }
 return output;
}
function indexLines(lines,keywords=[]){
 const filter=keywords.map(k=>k.toLowerCase());
 const result=[];
 let total=0;
 for(let i=0;i<lines.length;i++){
  const line=lines[i].trim();
  if(!line)continue;
  if(filter.length&&!filter.some(k=>line.toLowerCase().includes(k)))continue;
  let type='',value='';
  let m=line.match(/^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([\w$]+)\s*\(/);
  if(m){type='函数';value=m[1]+'()';}
  else if((m=line.match(/^(?:export\s+)?(?:const|let|var)\s+([\w$]+)\s*=\s*(?:async\s*)?(?:function\b|\([^)]*\)\s*=>|[\w$]+\s*=>)/))){type='函数';value=m[1]+'()';}
  else if((m=line.match(/^(?:export\s+)?(?:default\s+)?class\s+([\w$]+)/))){type='类';value=m[1];}
  else if((m=line.match(/^(?:export\s+)?(?:const|let|var)\s+([\w$]+)\s*=\s*[\[{]/))){type='数据';value=m[1];}
  else if((m=line.match(/^import\s+.{1,200}?\s+from\s+['"]([^'"]+)['"]/))){type='导入';value=m[1];}
  else if((m=line.match(/^<([a-z][\w-]*)\b[^>]*?\bid\s*=\s*['"]([^'"]+)['"]/i))){type='HTML';value=m[1]+'#'+m[2];}
  else if((m=line.match(/^<([a-z][\w-]*)\b[^>]*?\bclass\s*=\s*['"]([^'"]+)['"]/i))){type='HTML';value=m[1]+'.'+m[2].trim().replace(/\s+/g,'.');}
  else if((m=line.match(/^([.#][^{};]{1,170})\s*\{/))){type='CSS';value=m[1].trim();}
  else if((m=line.match(/^(@media|@font-face|@keyframes|@supports)\b[^{]*/))){type='CSS';value=m[0];}
  else if((m=line.match(/^<\/?(style|script|body|head|main|section|template)\b/i))){type='结构';value=m[0]+'>';}
  else if((m=line.match(/^(?:\/\*+|\/\/|<!--)\s*(.{2,100}?)(?:\*\/|-->)?$/))){type='注释';value=m[1];}
  else if((m=line.match(/^(?:async\s+)?(?:bind|\$)\(\s*['"]([^'"]+)['"]\s*[,)]/))){type='绑定';value=m[1];}
  if(!type)continue;
  const info='L'+(i+1)+' ['+type+'] '+value.slice(0,160);
  total+=info.length+1;
  if(total>MAX_OUTPUT)throw new Error('索引过大，请使用关键词筛选索引');
  result.push(info);
 }
 return result;
}
async function extract(rules){
 requireRepo();
 if(!window.RuruLight)throw new Error('轻量导出模块尚未加载，请刷新工作室');
 window.RuruLight.clear();
 if(!Array.isArray(rules)||!rules.length||rules.length>MAX_RULES)throw new Error('每次需要 1 至 100 条有效提取规则');
 const grouped=new Map();
 for(const rule of rules){
  if(!rule||typeof rule!=='object')throw new Error('有一条提取规则格式不正确');
  const path=validatePath(rule.file);
  if(!state.files.has(path))throw new Error('文件不存在或不可读取：'+path);
  if(!['keyword','lines','between','index','file','ranges'].includes(rule.type))throw new Error('不支持的提取类型：'+rule.type);
  if(!grouped.has(path))grouped.set(path,[]);
  grouped.get(path).push(rule);
 }
 if(grouped.size>MAX_FILES)throw new Error('单次最多提取 20 个文件');
 const bytes=[...grouped.keys()].reduce((sum,path)=>sum+(state.files.get(path).size||0),0);
 if(bytes>MAX_SOURCE)throw new Error('原始文件超过 8MB，请减少文件数量');
 const epoch=state.projectEpoch;
 const chunks=['Ruru Studio · 只读源码提取',window.RuruLight.header(),'片段标题与行号不是原始代码。结构索引为启发式扫描，可能遗漏或误识别。'];
 let total=chunks.join('\n').length,original=0,hits=0,blocks=0,indexCount=0;
 const warnings=[];
 function append(value){
  total+=value.length+1;
  if(total>MAX_OUTPUT)throw new Error('提取结果超过 50 万字符，请减少关键词或缩小范围');
  chunks.push(value);
 }
 for(const [path,fileRules] of grouped){
  log('本地分析：'+path);
  const source=await readFile(path);
  if(epoch!==state.projectEpoch||state.locked)throw new Error('项目已变化，请重新提取');
  if(containsCredential(source))throw new Error(path+' 可能含密钥，已停止提取');
  const text=source.replace(/\r\n?/g,'\n');
  const lines=text.split('\n');
  original+=source.length;
  const ranges=[];
  const indexSet=new Set();
  const fullFile=fileRules.some(rule=>rule.type==='file');
  if(fullFile){
   append('\n========== FILE: '+path+' ==========');
   append('\n'+source);
   blocks++;hits++;
   if(fileRules.length>1)warnings.push(path+'：已经提取完整文件，已省略该文件的其他重复规则。');
   continue;
  }
  for(const rule of fileRules){
   if(rule.type==='index'){
    const items=indexLines(lines,words(rule.keywords||[]));
    items.forEach(item=>indexSet.add(item));
    if(!items.length)warnings.push(path+'：没有找到符合条件的索引');
    continue;
   }
   if(rule.type==='ranges'){
    if(typeof rule.ranges!=='string'||!rule.ranges.trim()||rule.ranges.length>8000)throw new Error(path+'：请提供逗号分隔的行号范围');
    const parts=rule.ranges.split(/[,，\n]+/).map(item=>item.trim()).filter(Boolean);
    if(!parts.length||parts.length>100)throw new Error(path+'：一次最多使用 100 个行号范围');
    for(const part of parts){
     const match=part.match(/^(\d+)\s*(?:[-~～–—]\s*(\d+))?$/);
     if(!match)throw new Error(path+'：行号格式错误，示例 10-80,120-150');
     const from=Number(match[1]);const to=Number(match[2]||match[1]);
     if(!Number.isSafeInteger(from)||!Number.isSafeInteger(to)||from<1||to<from||to>lines.length)throw new Error(path+'：范围 '+part+' 无效，共 '+lines.length+' 行');
     ranges.push([from-1,to-1]);hits++;
    }
    continue;
   }
   if(rule.type==='lines'){
    const start=integer(rule.start,null,1,lines.length);
    const end=integer(rule.end,null,1,lines.length);
    if(start===null||end===null||end<start)throw new Error(path+'：行号范围无效，共 '+lines.length+' 行');
    ranges.push([start-1,end-1]);hits++;continue;
   }
   if(rule.type==='between'){
    if(typeof rule.start!=='string'||typeof rule.end!=='string'||!rule.start||!rule.end)throw new Error('请提供完整的起止定位文本');
    const start=locate(text,rule.start);
    const end=locate(text,rule.end);
    if(end.start<start.end)throw new Error(path+'：结束位置不能早于开始位置');
    const first=text.slice(0,start.start).split('\n').length-1;
    const last=text.slice(0,Math.max(0,end.end-1)).split('\n').length-1;
    ranges.push([first,last]);hits++;continue;
   }
   const keys=words(rule.keywords);
   if(!keys.length)throw new Error('请提供关键词');
   const before=integer(rule.before,5,0,500);
   const after=integer(rule.after,10,0,500);
   const max=integer(rule.maxHits,300,1,MAX_HITS);
   const exact=rule.caseSensitive===true;
   const lookup=keys.map(k=>exact?k:k.toLowerCase());
   const found=new Set();
   let count=0;
   for(let i=0;i<lines.length;i++){
    const current=exact?lines[i]:lines[i].toLowerCase();
    let match=false;
    for(let k=0;k<lookup.length;k++){
     if(current.includes(lookup[k])){found.add(keys[k]);match=true;}
    }
    if(!match)continue;
    count++;
    if(count<=max){ranges.push([Math.max(0,i-before),Math.min(lines.length-1,i+after)]);hits++;}
   }
   if(count>max)warnings.push(path+'：命中 '+count+' 行，仅提取前 '+max+' 行附近内容');
   const missed=keys.filter(k=>!found.has(k));
   if(missed.length)warnings.push(path+'：未匹配 '+missed.join('、'));
  }
  append('\n========== FILE: '+path+' · 共 '+lines.length+' 行 ==========');
  if(indexSet.size){
   const index=[...indexSet].sort((a,b)=>parseInt(a.slice(1))-parseInt(b.slice(1)));
   indexCount+=index.length;
   append('\n--- 结构索引 ---\n'+index.join('\n'));
  }
  for(const [start,end] of mergeRanges(ranges)){
   const body=lines.slice(start,end+1).join('\n');
   append('\n--- L'+(start+1)+'-L'+(end+1)+' ---\n'+body);blocks++;
  }
 }
 if(warnings.length)append('\n--- 提取提示 ---\n'+warnings.join('\n'));
 if(!blocks&&!indexCount)throw new Error(warnings.join('\n')||'没有匹配到代码，请更换关键词');
 const output=chunks.join('\n');
 const reduction=original?Math.max(0,(1-output.length/original)*100).toFixed(1):'0';
 const stats=['涉及 '+grouped.size+' 个文件 · '+blocks+' 个片段 · '+indexCount+' 条索引','原始 '+fmt(original)+' 字符 · 输出 '+fmt(output.length)+' 字符','减少约 '+reduction+'% · 粗估 '+fmt(Math.ceil(output.length/3))+' Tokens（非实际计费）'+(warnings.length?'\n注意：有 '+warnings.length+' 条提取提示，请查看结果末尾。':'')].join('\n');
 const onlyIndex=!blocks&&indexCount>0;
 window.RuruLight.show(onlyIndex?'代码索引':'提取完成',output,stats,onlyIndex?'index':'extract');
 log('提取完成，未调用模型，未修改仓库。');
}
function mode(){
 const selected=$('extractMode').value;
 $('extractContext').hidden=selected!=='keyword';
 $('extractKeywordOptions').hidden=selected!=='keyword';
 $('extractRuleHelp').hidden=selected!=='rules';
 const help={
  keyword:'先勾选目标文件。多个关键词可用换行或逗号分隔，重叠的源码片段会自动合并。',
  lines:'先勾选目标文件。支持多个行号范围，用逗号分隔，包含起止行。',
  index:'先勾选目标文件。只输出函数、类、样式和结构位置，不导出完整源码。留空生成全部索引。',
  rules:'粘贴只读提取 JSON，无需提前勾选。支持完整文件 file、多段行号 ranges、单段 lines、关键词 keyword、定位区间 between、结构索引 index，可混合使用。'
 };
 const hints={keyword:'例如：douban\ngetDoubanPalette',lines:'例如：100-200,350-380,500',index:'例如：Douban\n留空查看全部结构',rules:'粘贴完整的源码提取规则 JSON'};
 $('extractHelp').textContent=help[selected];
 $('extractInput').placeholder=hints[selected];
 if(selected==='rules')showRuleExample();
}
function ruleExample(){
 const selected=[...state.selected].slice(0,20);
 const files=selected.length?selected:['index.html'];
 return JSON.stringify({title:'提取相关源码',...(state.repo?{project:state.repo}:{}),rules:files.map(file=>({file,type:'keyword',keywords:['关键词'],before:5,after:10,maxHits:300}))},null,2);
}
function showRuleExample(){
 $('extractExample').textContent=ruleExample();
}
$('extractRuleHelp').addEventListener('toggle',()=>{if($('extractRuleHelp').open)showRuleExample();});
$('copyRuleExample').onclick=()=>{if(state.locked||state.busy)return;showRuleExample();void copy($('extractExample').textContent);};
window.addEventListener('ruru-selection-change',()=>{if($('extractMode').value==='rules')showRuleExample();});
window.addEventListener('ruru-session-clear',()=>{$('extractExample').textContent='';$('extractRuleHelp').open=false;});
window.addEventListener('ruru-project-ready',()=>{$('extractExample').textContent='';$('extractRuleHelp').open=false;});
$('extractMode').onchange=()=>{
 $('extractInput').value='';mode();
};
$('openExtract').onclick=()=>{
 mode();
 $('extractPanel').hidden=false;
 $('extractPanel').scrollIntoView({behavior:'smooth',block:'start'});
};
$('closeExtract').onclick=()=>{$('extractPanel').hidden=true;};
$('clearExtract').onclick=()=>{
 $('extractInput').value='';window.RuruLight?.clear();
};
$('pasteExtract').onclick=async()=>{
 if(state.busy||state.locked)return;
 const epoch=state.projectEpoch;
 try{
  const value=await navigator.clipboard.readText();
  if(state.busy||state.locked||epoch!==state.projectEpoch)return;
  $('extractInput').value=value;toast('已粘贴');
 }catch{$('extractInput').focus();toast('请长按输入框粘贴');}
};
bind('indexSource',async()=>{
 requireRepo();
 const paths=[...state.selected];
 if(!paths.length)throw new Error('请先勾选需要生成索引的文件');
 await extract(paths.map(file=>({file,type:'index'})));
});
bind('runExtract',async()=>{
 await extract(parseRules());
});
mode();
})();
