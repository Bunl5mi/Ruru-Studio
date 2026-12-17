(() => {
'use strict';
const root=$('deployment');
const interval=20000;
const maximum=12;
let sequence=0;
let timer=0;
let watching=false;
let checking=false;
let checks=0;
let started=0;
let target='';
let site='';
let metadata=null;
let projectEpoch=-1;
let report='';
let lastStatus='idle';
let targetRepo='';
let targetBranch='';
let checkedTime='';
const validSha=value=>typeof value==='string'&&/^[0-9a-f]{40}$/i.test(value);
const short=value=>validSha(value)?value.slice(0,7):'—';
function current(id){
 return id===sequence&&!state.locked&&!!state.repo&&projectEpoch===state.projectEpoch&&targetRepo===state.repo&&targetBranch===state.branch;
}
function clearTimer(){clearTimeout(timer);timer=0;}
function expand(value){
 $('deployBody').hidden=!value;
 $('deployToggle').setAttribute('aria-expanded',String(value));
}
function repoLink(suffix){return 'https://github.com/'+state.repo+suffix;}
function links(){
 $('deployActions').href=repoLink('/actions');
 $('deployRecord').href=repoLink('/deployments');
 const workflow='.github/workflows/sync-assets.yml';
 const available=state.allPaths.get(workflow)?.type==='blob';
 $('deployAssets').hidden=!available;
 if(available)$('deployAssets').href=repoLink('/actions/workflows/sync-assets.yml');
 else $('deployAssets').removeAttribute('href');
}
function webAddress(value){
 try{
  const url=new URL(value);
  if(url.protocol!=='https:'||url.username||url.password||url.port)return '';
  url.search='';url.hash='';
  return url.href;
 }catch{return '';}
}
function defaultSite(){
 const [owner,name]=state.repo.split('/');
 if(!owner||!name)return '';
 const host=owner.toLowerCase()+'.github.io';
 return 'https://'+host+'/'+(name.toLowerCase()===host?'':encodeURIComponent(name)+'/');
}
function freshAddress(){
 if(!site)return '';
 const url=new URL(site);
 url.searchParams.set('ruru_rev',short(target));
 url.searchParams.set('ruru_t',String(Date.now()));
 return url.href;
}
function setSite(value){
 site=webAddress(value);
 const normal=$('deployNormal'),fresh=$('deployFresh');
 normal.hidden=fresh.hidden=!site;
 if(site){
  normal.href=site;fresh.href=freshAddress();
  normal.title=site;fresh.title=site;
 }else{
  normal.removeAttribute('href');fresh.removeAttribute('href');
 }
}
$('deployFresh').addEventListener('click',event=>{
 if(!site||!current(sequence)){event.preventDefault();return;}
 $('deployFresh').href=freshAddress();
});
function paint(status,title,message,brief){
 lastStatus=status;
 root.dataset.status=status;
 $('deployBrief').textContent=brief||title;
 $('deployState').textContent=title;
 $('deployMessage').textContent=message;
 $('deployProgress').hidden=!checking&&!(watching&&['running','waiting'].includes(status));
 $('deployFresh').textContent=status==='success'?'打开最新网页 ↗':'尝试刷新网页 ↗';
}
function controls(){
 $('deployCheck').disabled=checking;
 $('deployCheck').textContent=checking?'检查中…':'立即检查';
 $('deployWatch').textContent=watching?'停止监控':'自动监控';
 $('deployProgress').hidden=!checking&&!(watching&&['running','waiting'].includes(lastStatus));
 const parts=[];
 if(checkedTime)parts.push(checkedTime+' 已检查');
 if(watching){
  parts.push('第 '+checks+' / '+maximum+' 次');
  parts.push(document.hidden?'后台暂停':'已等待 '+Math.max(0,Math.floor((Date.now()-started)/1000))+' 秒');
 }else if(checks>=maximum&&lastStatus!=='success'&&lastStatus!=='failure')parts.push('自动监控结束');
 $('deployTime').textContent=parts.join(' · ');
}
function stop(){
 watching=false;clearTimer();controls();
}
function reset(){
 sequence++;clearTimer();watching=false;checking=false;checks=0;started=0;
 target='';site='';metadata=null;projectEpoch=-1;report='';targetRepo='';targetBranch='';checkedTime='';
 root.hidden=true;expand(false);setSite('');
 $('deployDetails').hidden=true;$('deployDetails').open=false;
 $('deployDiagnostics').textContent='';$('deployRepo').textContent='';
 $('deployTarget').textContent='—';$('deployVersion').textContent='—';
 for(const id of ['deployActions','deployRecord','deployAssets'])$(id).removeAttribute('href');
 paint('idle','尚未检查','','点击检查');controls();
}
function setup(sha){
 reset();
 if(state.locked||!state.repo||!validSha(sha))return;
 projectEpoch=state.projectEpoch;targetRepo=state.repo;targetBranch=state.branch;target=sha;
 root.hidden=false;
 $('deployRepo').textContent=state.repo+' · '+state.branch;
 $('deployTarget').textContent=short(target);
 $('deployTarget').title=target;
 $('deployVersion').title='';
 links();
 paint('idle','尚未检查','查询当前提交对应的 GitHub Pages 部署状态。','点击检查');
 controls();
}
function schedule(){
 clearTimer();
 if(!watching||document.hidden||checking)return;
 if(checks>=maximum){
  stop();
  if(!['success','failure'].includes(lastStatus))$('deployMessage').textContent+='\n已达到本轮检查上限，可稍后手动继续。';
  return;
 }
 timer=setTimeout(()=>{void inspect();},interval);
}
async function query(path,project){
 const controller=new AbortController();
 const timeout=setTimeout(()=>controller.abort(),15000);
 const headers={Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'};
 if(project.token)headers.Authorization='Bearer '+project.token;
 try{
  const response=await fetch('https://api.github.com/repos/'+project.repo+path,{headers,signal:controller.signal,credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',cache:'no-store'});
  const remain=response.headers.get('x-ratelimit-remaining');
  if(!response.ok)return {ok:false,status:response.status,limited:response.status===429||remain==='0'};
  const data=await response.json();
  return {ok:true,data,status:response.status,limited:remain==='0'};
 }catch(error){return {ok:false,status:error.name==='AbortError'?'请求超时':'网络异常'};}
 finally{clearTimeout(timeout);}
}
function pagesRun(run){
 const path=String(run.path||'').toLowerCase();
 const name=String(run.name||'').toLowerCase();
 return path==='dynamic/pages/pages-build-deployment'||path.endsWith('/pages-build-deployment')||name==='pages build and deployment'||name==='pages-build-deployment';
}
function timeValue(value){return Date.parse(value)||0;}
async function inspect(){
 if(checking||!current(sequence)||!validSha(target))return;
 clearTimer();
 const id=sequence;
 const sha=target;
 const project={repo:state.repo,branch:state.branch,token:state.token};
 checking=true;
 if(watching)checks++;
 controls();
 const lines=['Ruru Studio · 网页部署检测','仓库：'+project.repo,'分支：'+project.branch,'目标：'+sha,'检查时间：'+new Date().toLocaleString('zh-CN')];
 let limited=false;
 const get=async(label,path)=>{
  if(!current(id)||limited)return {ok:false,status:'跳过'};
  const response=await query(path,project);
  if(response.limited)limited=true;
  lines.push(label+'：'+(response.ok?'可读取':String(response.status)));
  return response;
 };
 try{
  $('deployBrief').textContent='正在检查…';
  if(!metadata){
   const meta=await get('Pages 配置','/pages');
   if(!current(id))return;
   if(meta.ok){
    metadata=meta.data;
    const address=webAddress(metadata.html_url);
    if(address)setSite(address);
    lines.push('Pages 类型：'+String(metadata.build_type||'未知'));
    if(metadata.source?.branch)lines.push('Pages 来源分支：'+metadata.source.branch);
   }
  }else lines.push('Pages 配置：使用当前会话已读取信息');
  if(!current(id))return;
  const deployments=await get('Pages 部署列表','/deployments?environment=github-pages&per_page=20');
  if(!current(id))return;
  const list=deployments.ok&&Array.isArray(deployments.data)?deployments.data.filter(d=>d.environment==='github-pages'&&validSha(d.sha)).sort((a,b)=>timeValue(b.created_at)-timeValue(a.created_at)||b.id-a.id):[];
  const newest=list[0];
  const matched=list.find(d=>d.sha===sha);
  let shownVersion=newest?.sha||'';
  let status='';let title='';let message='';let brief='';
  let exactSuccess=false;
  if(newest)lines.push('最新 Pages 部署提交：'+newest.sha);
  if(matched){
   lines.push('目标部署编号：'+matched.id);
   const statuses=await get('目标部署详情','/deployments/'+matched.id+'/statuses?per_page=5');
   if(!current(id))return;
   const detail=statuses.ok&&Array.isArray(statuses.data)?statuses.data[0]:null;
   if(detail){
    const value=detail.state;
    shownVersion=matched.sha;
    lines.push('目标部署状态：'+value);
    if(value==='success'){
     exactSuccess=true;
     status='success';title='✓ 目标版本部署成功';brief='已部署 · '+short(sha);
     message='GitHub Pages 已确认目标提交部署成功。';
     if(newest&&newest.sha!==sha){
      status='unknown';title='目标版本曾部署成功';brief='已有后续部署';
      message='检测到更新的部署记录，请同步项目后确认最新版本。';
     }
    }else if(['error','failure'].includes(value)){
     status='failure';title='部署失败';brief='部署失败';message='目标提交的部署未成功，请打开部署记录查看报错。';
    }else if(['queued','pending','in_progress'].includes(value)){
     status='running';title='正在部署网页';brief='部署中';message='GitHub Pages 正在处理目标提交，请等待完成。';
    }else if(value==='inactive'){
     status='unknown';title='该部署已不再活动';brief='已有后续部署';message='请同步仓库，重新检查最新提交。';
    }
   }
  }
  if(!status){
   const actions=await get('Pages 工作流','/actions/runs?head_sha='+encodeURIComponent(sha)+'&per_page=50');
   if(!current(id))return;
   const runs=actions.ok&&Array.isArray(actions.data.workflow_runs)?actions.data.workflow_runs.filter(run=>run.head_sha===sha&&pagesRun(run)).sort((a,b)=>timeValue(b.created_at)-timeValue(a.created_at)):[];
   const run=runs[0];
   if(run){
    lines.push('Pages 工作流：'+run.status+' / '+(run.conclusion||'尚未完成'));
    if(Number.isSafeInteger(run.id))$('deployRecord').href=repoLink('/actions/runs/'+run.id);
    if(run.status!=='completed'){
     status='running';title='正在构建网页';brief='构建中';message='目标提交的 Pages 工作流正在排队或运行。';
    }else if(['failure','timed_out','action_required','startup_failure'].includes(run.conclusion)){
     status='failure';title='网页构建失败';brief='构建失败';message='请打开部署记录，查看这个版本的工作流报错。';
    }else if(['cancelled','skipped'].includes(run.conclusion)){
     status='unknown';title='本次构建已取消或跳过';brief='未完成部署';message='可能已有较新的提交，请先同步项目。';
    }else if(run.conclusion==='success'){
     status='waiting';title='Pages 工作流已成功';brief='等待部署确认';message='构建任务已成功，尚未取得相同提交的最终部署成功记录。';
    }
   }
   if(!status||status==='waiting'){
    const build=await get('Pages 最近构建','/pages/builds/latest');
    if(!current(id))return;
    if(build.ok&&build.data){
     const value=build.data;
     lines.push('最近构建：'+String(value.status||'未知')+' / '+short(value.commit));
     if(!shownVersion&&validSha(value.commit))shownVersion=value.commit;
     if(value.commit===sha){
      if(value.status==='built'&&(!newest||newest.sha===sha)){
       status='success';title='✓ 目标版本构建完成';brief='构建完成 · '+short(sha);
       message='Pages 最新构建记录与目标提交一致。浏览器和 CDN 缓存可能仍需刷新。';
       shownVersion=sha;
      }else if(value.status==='errored'){
       status='failure';title='网页构建失败';brief='构建失败';message='GitHub Pages 报告目标版本构建错误。';
      }else if(['queued','building'].includes(value.status)){
       status='running';title='正在构建网页';brief='构建中';message='目标提交已进入 GitHub Pages 构建队列。';
      }
     }
    }
    if(!status&&!metadata&&!deployments.ok&&!actions.ok&&!build.ok){
     status='unknown';title='暂时无法读取部署状态';brief='无法确认';message='可能没有 Pages 读取权限、未启用 GitHub Pages，或当前网络不可用。请查看检查记录。';
    }
   }
  }
  if(!current(id))return;
  if(!site&&(metadata||list.length||exactSuccess)){
   if(!metadata?.cname){setSite(defaultSite());lines.push('网页地址：根据仓库名称推测，未确认自定义域名');}
  }
  if(!status){
   if(metadata?.build_type==='legacy'&&metadata.source?.branch&&metadata.source.branch!==project.branch){
    status='unknown';title='当前分支不是 Pages 来源';brief='部署分支不同';message='网页部署来源为 '+metadata.source.branch+'，当前正在查看 '+project.branch+'。';
   }else if(!metadata&&!list.length&&!matched){
    status='waiting';title='尚未找到 Pages 部署记录';brief='尚未确认';message='可能仍在排队，也可能未启用 GitHub Pages、使用其他部署平台，或当前令牌读取权限不足。';
   }else{
    status='waiting';title='等待目标版本部署';brief='等待部署';message=shownVersion?'当前找到的部署版本与目标提交不同，请等待新记录。':'还没有找到目标提交的部署成功记录。';
   }
  }
  if(limited&&status!=='success'&&status!=='failure'){
   status='unknown';title='GitHub API 请求额度不足';brief='请求受限';message='自动监控已暂停，请稍后再检查。';
  }
  $('deployVersion').textContent=short(shownVersion);
  $('deployVersion').title=shownVersion;
  if(site)lines.push('网页入口：'+site);
  lines.push('判断结果：'+title);
  lines.push('说明：'+message);
  report=lines.join('\n');
  $('deployDiagnostics').textContent=report;
  $('deployDetails').hidden=false;
  checkedTime=new Date().toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',second:'2-digit'});
  paint(status,title,message,brief);
  if(status==='success'||status==='failure'||status==='unknown'||limited){
   const notify=watching;
   stop();
   if(notify&&status==='success')toast('✓ 网页目标版本已构建或部署完成');
   if(notify&&status==='failure')toast('网页部署失败，请查看部署记录');
  }
 }catch(error){
  if(!current(id))return;
  paint('unknown','检查暂时失败','请检查网络，稍后重新查询。','检查失败');
  report=lines.concat('检测异常：'+String(error.message||error)).join('\n');
  $('deployDiagnostics').textContent=report;$('deployDetails').hidden=false;
  stop();
 }finally{
  if(current(id)){
   checking=false;controls();schedule();
  }
 }
}
function watch(){
 if(!current(sequence))return;
 clearTimer();watching=true;checks=0;started=Date.now();controls();
 if(!document.hidden&&!checking)void inspect();
}
$('deployToggle').onclick=()=>{
 if(!current(sequence))return;
 const show=$('deployBody').hidden;
 expand(show);
 if(show&&lastStatus==='idle'&&!checking)void inspect();
};
$('deployCheck').onclick=()=>{if(current(sequence))void inspect();};
$('deployWatch').onclick=()=>{
 if(!current(sequence))return;
 if(watching){stop();toast('已停止自动监控');}
 else watch();
};
$('copyDeployDiagnostics').onclick=()=>{
 if(!report||!current(sequence))return;
 if(containsCredential(report)){toast('报告可能包含敏感信息，已停止复制');return;}
 void copy(report);
};
window.addEventListener('ruru-project-ready',()=>setup(state.sha));
window.addEventListener('ruru-session-clear',reset);
window.addEventListener('ruru-deployment-target',event=>{
 const detail=event.detail;
 if(state.locked||!detail||detail.repo!==state.repo||detail.branch!==state.branch||!validSha(detail.sha))return;
 setup(detail.sha);expand(true);
 paint('waiting','代码已提交，正在检查部署','正在查找与本次提交相同的 GitHub Pages 部署记录。','等待部署');
 watch();
 root.scrollIntoView({behavior:'smooth',block:'start'});
});
document.addEventListener('visibilitychange',()=>{
 if(document.hidden){clearTimer();controls();return;}
 if(watching&&current(sequence)&&!checking)void inspect();
});
if(state.repo&&state.sha&&!state.locked)setup(state.sha);
})();
