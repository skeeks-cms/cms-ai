(()=>{
const panel=document.querySelector(".sx-ai-panel");
if(!panel || panel.dataset.ready)return;
panel.dataset.ready="1";

const el=id=>document.getElementById("sx-ai-"+id);
// API v1 of SkeekS AI through the panel endpoint of this site.
const endpoint=(op,params={})=>{
 const url=new URL("/ai-panel/api",location.origin);
 url.searchParams.set("op",op);
 for(const [k,v] of Object.entries(params))if(v!==null && v!==undefined && v!=="")url.searchParams.set(k,v);
 return url;
};
async function call(op,body){
 const r=await fetch(endpoint(op),{method:"POST",headers:{"content-type":"application/json","X-CSRF-Token":yii.getCsrfToken()},body:JSON.stringify(body)});
 const data=await r.json().catch(()=>({}));
 if(!r.ok)throw Error(data.error||data.message||"Запрос не выполнен.");
 return data;
}
let chatId=null,pending=null,run=null,lastEventId=0,pollTimer=null,busy=false,current=null;
const active=r=>r && ["queued","running"].includes(r.status);
// Short value at the right of a side panel row (like the Claude side panel).
const rowValue=(id,...content)=>el(id).querySelector(".sx-ai-row-value").replaceChildren(...content);
function actionButton(label,fn){
 const button=document.createElement("button");
 button.type="button";button.className="sx-button sx-button--secondary";button.textContent=label;button.onclick=fn;
 return button;
}
// «Файлы проекта»: a drawer over the chat with three tabs — the project, the chat's draft and its changes against the
// project. The files live in real folders of the executor; the site checks the rights of every operation and shows
// only paths relative to the project (skeeks/cms-ai-service Workspace).
const folder=el("folder");
const fm={scope:"project",items:[],cwd:"",file:null,box:null,offline:false,canWrite:false,usage:null,draft:true,diff:null,select:null,divergence:null,refreshing:null,
 canAdmin:false,removed:null,trashView:false,trash:null,confirming:false};
const fmSvg=d=>{const s=document.createElementNS("http://www.w3.org/2000/svg","svg");s.setAttribute("viewBox","0 0 24 24");s.setAttribute("aria-hidden","true");
 const p=document.createElementNS("http://www.w3.org/2000/svg","path");p.setAttribute("d",d);s.append(p);return s;};
const fmIcons={dir:"M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",file:"M7 3h7l5 5v13H7zM14 3v5h5",
 image:"M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4",code:"M9 8l-4 4 4 4M15 8l4 4-4 4",up:"M12 19V5M5 12l7-7 7 7",plus:"M12 5v14M5 12h14",close:"M6 6l12 12M18 6L6 18",more:"M5 12h.01M12 12h.01M19 12h.01",
 zip:"M12 3v12M7 10l5 5 5-5M5 21h14",sync:"M4 12a8 8 0 0 1 14-5l2 2M20 12a8 8 0 0 1-14 5l-2-2M20 4v5h-5M4 20v-5h5",send:"M5 12h14M13 6l6 6-6 6",
 trash:"M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",undo:"M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3"};
const fmDay=t=>t?new Date(t*1000).toLocaleDateString("ru-RU",{day:"numeric",month:"long",year:"numeric"}).replace(/\s*г\.$/,""):"";
/** «Files of this chat were removed with the project's files…» — the same words as the service's refusal. */
const removedText=r=>"Файлы этого чата удалены вместе с файлами проекта"+(r?.at?" "+fmDay(r.at):"")+". Переписка сохранена как история работ, новые поручения в этом чате не выполняются — начните новый чат."
 +(r?.until?" Автор проекта или администратор может вернуть файлы из корзины до "+fmDay(r.until)+".":"");
const fmKind=p=>/\.(png|jpe?g|webp|gif|svg)$/i.test(p)?"image":/\.(html?|css|js|json|md|txt|xml|svg|php)$/i.test(p)?"code":"file";
const fmText=p=>/\.(html?|css|js|mjs|json|md|txt|xml|svg|csv|yml|yaml|php|py|sh|sql|ini|conf)$/i.test(p);
const fmImage={png:"image/png",jpg:"image/jpeg",jpeg:"image/jpeg",webp:"image/webp",gif:"image/gif"};
const fmParent=p=>p.includes("/")?p.slice(0,p.lastIndexOf("/")):"";
const fmName=p=>p.slice(p.lastIndexOf("/")+1);
const fmJoin=(dir,name)=>dir?dir+"/"+name:name;
const fmSize=b=>b<1024?b+" Б":b<1048576?(b/1024).toLocaleString("ru-RU",{maximumFractionDigits:1})+" КБ":b<1073741824?(b/1048576).toLocaleString("ru-RU",{maximumFractionDigits:1})+" МБ":(b/1073741824).toLocaleString("ru-RU",{maximumFractionDigits:1})+" ГБ";
const fmDate=t=>t?new Date(t*1000).toLocaleString("ru-RU",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"}):"";
const fmOps={add:"Новый",modify:"Изменён",delete:"Удалён"};
const filesUrl=(op,params={})=>{
 const url=new URL("/ai-panel/files",location.origin);url.searchParams.set("op",op);
 for(const [k,v] of Object.entries(params))if(v!==null && v!==undefined && v!=="")url.searchParams.set(k,v);
 return url;
};
const fmChat=()=>fm.scope==="project"?null:chatId;
// The project of the open chat or page: its files and memory. A chat without a project has none.
const projectId=()=>current?.project?.id??null;
const fmProject=()=>fm.scope==="project"?projectId():null;
async function fmFetch(url,options){
 const r=await fetch(url,options);
 const d=await r.json().catch(()=>({}));
 if(!r.ok)throw Error(d.error||d.message||(r.status===403?"Нет прав на файлы проекта.":"Не удалось выполнить действие."));
 return d;
}
const fmPost=(op,body)=>fmFetch(filesUrl(op),{method:"POST",headers:{"Content-Type":"application/json","X-CSRF-Token":yii.getCsrfToken()},body:JSON.stringify(body)});
function fmFolders(){
 const set=new Set();
 for(const i of fm.items){let p=fmParent(i.path);while(p){set.add(p);p=fmParent(p);}}
 return set;
}
function fmBtn(label,icon,fn,cls=""){
 const b=document.createElement("button");b.type="button";b.className="sx-ai-iconbtn "+cls;
 if(icon)b.append(fmSvg(fmIcons[icon]));
 const t=document.createElement("span");t.textContent=label;b.append(t);b.onclick=fn;return b;
}
function fmStatus(text,error){const s=fm.box?.querySelector(".sx-ai-fm-status");if(!s)return;s.textContent=text||"";s.classList.toggle("is-error",!!error);}
const fmEditable=()=>fm.scope==="draft"?!!chatId && !fm.removed:fm.canWrite;
async function fmLoad(){
 const scope=fm.scope;
 try{
  if(scope==="changes"){fm.diff=chatId?await fmFetch(filesUrl("diff",{chat:chatId})):null;fm.removed=fm.diff?.workspace?.removed||null;}
  else{
   const d=scope==="project" && projectId()===null?{files:[]}:await fmFetch(filesUrl("list",{chat:scope==="draft"?chatId:null,project:fmProject()}));
   if(scope!==fm.scope)return;
   fm.items=d.files||[];fm.draft=d.draft!==false;fm.offline=!!d.offline;fm.removed=scope==="draft"?d.workspace?.removed||null:null;
   if(scope==="project"){fm.canWrite=!!d.canWrite;fm.canAdmin=!!d.canAdmin;fm.usage=d.usage||null;rowValue("folder",String(fm.items.length||""));}
  }
  if(scope!==fm.scope)return;
  if(fm.cwd && fm.scope!=="changes" && !fmFolders().has(fm.cwd))fm.cwd="";
  if(fm.file && !fm.items.some(i=>i.path===fm.file.path))fm.file=null;
  if(fm.box && !fm.box.hidden)fmRender();
 }catch(e){if(scope===fm.scope && fm.box){fm.items=[];fm.diff=null;fmRender();fmStatus(e.message,true);}}
}
async function fmUpload(files){
 if(fm.scope==="changes")return;
 if(!fmEditable()){fmStatus("Нет права загружать файлы в проект.",true);return;}
 let ok=0;
 for(const file of files){
  const path=fmJoin(fm.cwd,file.name),current=fm.items.find(i=>i.path===path);
  const form=new FormData();form.append("file",file);form.append("path",path);form.append("expect",current?.sha||"none");
  if(fmChat())form.append("chat",fmChat());else if(projectId())form.append("project",projectId());
  try{fmStatus("Загружаю "+file.name+"…");await fmFetch(filesUrl("upload"),{method:"POST",headers:{"X-CSRF-Token":yii.getCsrfToken()},body:form});ok++;}
  catch(e){fmStatus(file.name+": "+e.message,true);await fmLoad();return;}
 }
 fmStatus(ok===1?"Файл загружен.":"Загружено файлов: "+ok+".");await fmLoad();
}
async function fmDelete(path){
 try{fmStatus("Удаляю…");await fmPost("delete",{path,chat:fmChat(),project:fmProject()});fm.file=null;fmStatus("Удалено.");await fmLoad();}
 catch(e){fmStatus(e.message,true);}
}
function fmRowMenu(item,row){
 closeMenu();
 menu=document.createElement("div");menu.className="sx-ai-menu";menu.setAttribute("role","menu");menu.owner=row.querySelector(".sx-ai-fm-more");
 const fill=(...items)=>{menu.replaceChildren(...items);menu.querySelector("button")?.focus();};
 const main=()=>fill(
  ...(item.dir?[menuItem("Открыть",()=>{closeMenu();fm.cwd=item.path;fm.file=null;fmRender();}),
   menuItem("Скачать архивом",()=>{closeMenu();location.href=filesUrl("archive",{path:item.path,chat:fmChat(),project:fmProject()});})]
   :[menuItem("Открыть",()=>{closeMenu();fmOpen(item);}),menuItem("Скачать",()=>{closeMenu();location.href=filesUrl("read",{path:item.path,chat:fmChat(),project:fmProject()});})]),
  ...(fmEditable()?[menuItem("Удалить",confirm,true)]:[]));
 const confirm=()=>{
  const text=document.createElement("p");text.textContent=item.dir?"Удалить папку «"+fmName(item.path)+"» со всем содержимым?":"Удалить файл «"+fmName(item.path)+"»?";
  fill(text,menuItem("Удалить",()=>{closeMenu();fmDelete(item.path);},true),menuItem("Отмена",main));
 };
 main();row.append(menu);menu.owner?.setAttribute("aria-expanded","true");
}
function fmCrumbs(){
 const nav=document.createElement("nav");nav.className="sx-ai-fm-crumbs";nav.setAttribute("aria-label","Путь");
 if(fm.scope==="changes"){nav.append(Object.assign(document.createElement("strong"),{textContent:"Изменения черновика против проекта"}));return nav;}
 const parts=fm.cwd?fm.cwd.split("/"):[];
 const go=(path)=>{const b=document.createElement("button");b.type="button";b.textContent=path===""?(projectId()===null?"Файлы чата":fm.scope==="draft"?"Черновик чата":"Проект"):fmName(path);b.onclick=()=>{fm.cwd=path;fm.file=null;fmRender();};return b;};
 nav.append(go(""));
 parts.forEach((_,i)=>{nav.append(Object.assign(document.createElement("span"),{textContent:"/"}),go(parts.slice(0,i+1).join("/")));});
 if(fm.file)nav.append(Object.assign(document.createElement("span"),{textContent:"/"}),Object.assign(document.createElement("strong"),{textContent:fmName(fm.file.path)}));
 return nav;
}
function fmTree(){
 const list=document.createElement("ul");
 if(fm.scope==="changes")return list;
 const folders=[...fmFolders()].sort((a,b)=>a.localeCompare(b,"ru"));
 const item=(path,depth)=>{
  const li=document.createElement("li"),b=document.createElement("button");b.type="button";
  b.style.paddingInlineStart=(.5+depth*.9)+"rem";b.append(fmSvg(fmIcons.dir),document.createTextNode(path===""?(projectId()===null?"Файлы":fm.scope==="draft"?"Черновик":"Проект"):fmName(path)));
  if(path===fm.cwd)b.setAttribute("aria-current","true");
  b.onclick=()=>{fm.cwd=path;fm.file=null;fmRender();};
  li.append(b);return li;
 };
 list.append(item("",0));
 for(const f of folders)list.append(item(f,f.split("/").length));
 return list;
}
/** «Занято 3 МБ из 2 ГБ» with a bar: the project's files, drafts of its chats, attachments and screenshots (quota of the executor). */
function fmUsage(u){
 const share=Math.min(100,Math.max(0,u.used/u.quota*100));
 const box=Object.assign(document.createElement("div"),{className:"sx-ai-fm-usage"+(share>=90?" is-warning":"")});
 box.title="Место проекта у исполнителя: файлы проекта с историей, черновики чатов, вложения и снимки"+(u.stale?". Исполнитель не ответил — показано последнее известное значение":"");
 const bar=Object.assign(document.createElement("span"),{className:"sx-ai-fm-usage-bar"});bar.setAttribute("role","progressbar");
 bar.setAttribute("aria-valuemin","0");bar.setAttribute("aria-valuemax","100");bar.setAttribute("aria-valuenow",String(Math.round(share)));
 bar.append(Object.assign(document.createElement("span"),{style:"width:"+share.toFixed(1)+"%"}));
 box.append(Object.assign(document.createElement("span"),{textContent:"Занято "+fmSize(u.used)+" из "+fmSize(u.quota)+(share>=100?" — место закончилось":share>=90?" — место заканчивается":"")}),bar);
 return box;
}
function fmEmpty(text){return Object.assign(document.createElement("p"),{className:"sx-ai-note sx-ai-fm-empty",textContent:text});}
function fmList(){
 const wrap=document.createElement("div");wrap.className="sx-ai-fm-list";
 if(fm.scope==="draft" && fm.removed){wrap.append(fmEmpty(removedText(fm.removed)));return wrap;}
 if(fm.scope==="draft" && (!chatId || !fm.draft)){wrap.append(fmEmpty(chatId?"Черновик появится после первого поручения в этом чате.":"Откройте чат, чтобы увидеть его черновик."));return wrap;}
 if(fm.scope==="project" && fm.usage?.quota)wrap.append(fmUsage(fm.usage));
 if(fm.offline)wrap.append(Object.assign(document.createElement("p"),{className:"sx-ai-note sx-ai-fm-offline",textContent:"Исполнитель SkeekS AI сейчас недоступен: показан последний известный список, открыть и изменить файлы нельзя."}));
 const folders=[...fmFolders()].filter(f=>fmParent(f)===fm.cwd).sort((a,b)=>a.localeCompare(b,"ru"));
 const files=fm.items.filter(i=>fmParent(i.path)===fm.cwd).sort((a,b)=>a.path.localeCompare(b.path,"ru"));
 if(!folders.length && !files.length){
  wrap.append(fmEmpty(fm.cwd?"Папка пуста.":fm.scope==="draft"?"В черновике пока нет файлов.":fmEditable()?"В проекте пока нет файлов. Перетащите сюда файлы или нажмите «Загрузить».":"В проекте пока нет файлов."));
  return wrap;
 }
 for(const item of [...folders.map(p=>({path:p,dir:true,size:0})),...files]){
  const row=document.createElement("div");row.className="sx-ai-fm-row";
  const open=document.createElement("button");open.type="button";open.className="sx-ai-fm-open";
  open.append(fmSvg(fmIcons[item.dir?"dir":fmKind(item.path)]),Object.assign(document.createElement("span"),{textContent:fmName(item.path)}));
  open.onclick=()=>{if(item.dir){fm.cwd=item.path;fm.file=null;fmRender();}else fmOpen(item);};
  const size=Object.assign(document.createElement("span"),{className:"sx-ai-fm-meta",textContent:item.dir?"":fmSize(item.size)});
  const date=Object.assign(document.createElement("span"),{className:"sx-ai-fm-meta",textContent:item.updated_at?fmDate(item.updated_at):""});
  if(item.user)date.title="Изменил: "+item.user;
  const more=document.createElement("button");more.type="button";more.className="sx-ai-iconbtn sx-ai-fm-more";more.title="Действия";
  more.setAttribute("aria-haspopup","menu");more.setAttribute("aria-expanded","false");more.append(fmSvg(fmIcons.more));
  more.onclick=e=>{e.stopPropagation();if(menu?.owner===more){closeMenu();return;}fmRowMenu(item,row);};
  if(fm.offline)more.hidden=true;
  row.append(open,size,date,more);wrap.append(row);
 }
 return wrap;
}
async function fmOpen(item){
 if(fm.offline)return;
 fm.file=item;fmRender();
 const view=fm.box.querySelector(".sx-ai-fm-main");
 try{
  const r=await fetch(filesUrl("read",{path:item.path,chat:fmChat(),project:fmProject()}));
  if(!r.ok){const d=await r.json().catch(()=>({}));throw Error(d.error||"Не удалось открыть файл.");}
  const sha=r.headers.get("X-Skeeks-AI-Sha")||item.sha;
  const buffer=await r.arrayBuffer();
  if(fm.file!==item)return;
  const body=document.createElement("div");body.className="sx-ai-fm-preview";
  const actions=document.createElement("div");actions.className="sx-ai-fm-actions";
  actions.append(fmBtn("К папке","up",()=>{fm.file=null;fmRender();}),fmBtn("Скачать","",()=>{location.href=filesUrl("read",{path:item.path,chat:fmChat(),project:fmProject()});}));
  const ext=item.path.split(".").pop().toLowerCase();
  if(fmImage[ext]){
   const img=document.createElement("img");img.alt=fmName(item.path);img.src=URL.createObjectURL(new Blob([buffer],{type:fmImage[ext]}));body.append(img);
  }else if(fmText(item.path)){
   const text=new TextDecoder().decode(buffer);
   if(/\.html?$/i.test(item.path)){
    // The page without scripts and without access to the administration: an isolated frame.
    const frame=document.createElement("iframe");frame.setAttribute("sandbox","");frame.title=fmName(item.path);frame.srcdoc=text;
    const code=Object.assign(document.createElement("pre"),{textContent:text});code.hidden=true;
    actions.append(fmBtn("Код","code",e=>{const show=code.hidden;code.hidden=!show;frame.hidden=show;e.currentTarget.querySelector("span").textContent=show?"Страница":"Код";}));
    body.append(frame,code);
   }else body.append(Object.assign(document.createElement("pre"),{textContent:text}));
   if(fmEditable())actions.append(fmBtn("Редактировать","",()=>fmEdit({...item,sha},text)));
  }else body.append(fmEmpty("Просмотр этого типа файлов недоступен, его можно скачать."));
  const info=Object.assign(document.createElement("p"),{className:"sx-ai-note",textContent:[fmSize(buffer.byteLength),item.updated_at?"изменён "+fmDate(item.updated_at):"",item.user?item.user:""].filter(Boolean).join(" · ")});
  view.replaceChildren(actions,info,body);
 }catch(e){fmStatus(e.message,true);}
}
function fmEdit(item,text){
 const view=fm.box.querySelector(".sx-ai-fm-main");
 const field=document.createElement("textarea");field.className="form-control sx-ai-fm-editor";field.value=text;field.spellcheck=false;field.setAttribute("aria-label",item.path);
 const actions=document.createElement("div");actions.className="sx-ai-fm-actions";
 actions.append(fmBtn("Сохранить","",async()=>{
  const form=new FormData();form.append("file",new Blob([field.value],{type:"text/plain"}),fmName(item.path));form.append("path",item.path);form.append("expect",item.sha||"");
  if(fmChat())form.append("chat",fmChat());else if(projectId())form.append("project",projectId());
  try{fmStatus("Сохраняю…");await fmFetch(filesUrl("upload"),{method:"POST",headers:{"X-CSRF-Token":yii.getCsrfToken()},body:form});fmStatus("Сохранено.");
   await fmLoad();const fresh=fm.items.find(i=>i.path===item.path);if(fresh)fmOpen(fresh);}
  catch(e){fmStatus(e.message,true);}
 },"sx-ai-fm-primary"),fmBtn("Отмена","",()=>fmOpen(item)));
 view.replaceChildren(actions,field);field.focus();
}
// «Изменения»: what the draft changed against the project, «Перенести в проект» with a choice of files and of the
// version of every diverged file, «Обновить из проекта».
function fmWho(f){
 return "Изменён в проекте"+(f.user?": "+f.user:"")+(f.at?", "+fmDate(f.at):"")+(f.chat?", в чате «"+f.chat+"»":f.otherChat?", в другом чате":"");
}
function fmChanges(){
 const wrap=document.createElement("div");wrap.className="sx-ai-fm-list sx-ai-fm-changes";
 if(!chatId){wrap.append(fmEmpty("Откройте чат, чтобы увидеть изменения его черновика."));return wrap;}
 const d=fm.diff;
 if(!d){wrap.append(fmEmpty("Загружаю…"));return wrap;}
 if(!d.draft){wrap.append(fmEmpty("Черновик появится после первого поручения в этом чате."));return wrap;}
 const pending=d.files.filter(f=>!f.same);
 const proposal=d.proposal;
 if(fm.select===null)fm.select=new Set(proposal?.files?.length?pending.map(f=>f.path).filter(p=>proposal.files.includes(p)):pending.map(f=>f.path));
 const actions=document.createElement("div");actions.className="sx-ai-fm-actions";
 const canTransfer=!!current?.workspace?.canTransfer;
 if(proposal){
  const note=document.createElement("p");note.className="sx-ai-fm-proposal";
  note.textContent="Агент предлагает перенести в проект"+(proposal.files.length?": "+proposal.files.join(", "):" все изменения черновика")+(proposal.note?". "+proposal.note:"");
  wrap.append(note);
 }
 // While versions are being chosen, the buttons of that choice are the only ones.
 if(pending.length && canTransfer && !fm.divergence && !fm.refreshing)actions.append(fmBtn("Перенести выбранные в проект","send",()=>fmTransfer(),"sx-ai-fm-primary"));
 if(!fm.divergence && !fm.refreshing)actions.append(fmBtn("Обновить из проекта","sync",()=>fmRefresh()));
 if(proposal)actions.append(fmBtn("Отклонить предложение агента","close",async()=>{try{await fmPost("dismiss",{chat:chatId});fmStatus("Предложение отклонено.");await refreshChat();await fmLoad();}catch(e){fmStatus(e.message,true);}}));
 wrap.append(actions);
 const facts=[pending.length?"Изменено в черновике: "+pending.length:"В черновике нет своих изменений",d.projectChanged?"в проекте с тех пор изменений: "+d.projectChanged:"",
  d.diverged.length?"расхождений: "+d.diverged.length:""].filter(Boolean).join(" · ");
 wrap.append(Object.assign(document.createElement("p"),{className:"sx-ai-note",textContent:facts+(canTransfer||!pending.length?"":". Чат не в проекте или проект в архиве: переносить файлы некуда.")}));
 if(fm.refreshing)wrap.append(fmResolve(fm.refreshing,true));
 if(fm.divergence)wrap.append(fmResolve(fm.divergence,false));
 for(const f of d.files){
  const row=document.createElement("div");row.className="sx-ai-fm-row sx-ai-fm-change";
  const pick=document.createElement("input");pick.type="checkbox";pick.checked=!f.same && fm.select.has(f.path);pick.disabled=f.same || !canTransfer;
  pick.setAttribute("aria-label","Перенести "+f.path);
  pick.onchange=()=>{if(pick.checked)fm.select.add(f.path);else fm.select.delete(f.path);};
  const open=document.createElement("button");open.type="button";open.className="sx-ai-fm-open";
  open.append(fmSvg(fmIcons[fmKind(f.path)]),Object.assign(document.createElement("span"),{textContent:f.path}));
  open.onclick=()=>fmPatch(f);
  const badge=Object.assign(document.createElement("span"),{className:"sx-ai-fm-badge is-"+(f.same?"same":d.diverged.includes(f.path)?"diverged":f.op),
   textContent:f.same?"Уже в проекте":d.diverged.includes(f.path)?"Изменён и в проекте":fmOps[f.op]||f.op});
  row.append(pick,open,badge,Object.assign(document.createElement("span"),{className:"sx-ai-fm-meta",textContent:f.op==="delete"?"":fmSize(f.size)}));
  wrap.append(row);
 }
 if(!d.files.length)wrap.append(fmEmpty("В черновике нет изменений против проекта."));
 return wrap;
}
// Diverged files: the employee chooses the version of each one before the transfer (or the refresh) is repeated.
function fmResolve(state,refresh){
 const box=document.createElement("section");box.className="sx-ai-fm-resolve";
 box.append(Object.assign(document.createElement("strong"),{textContent:refresh?"Пока вы работали, в проекте изменились эти файлы. Что оставить в черновике?":"Пока вы работали, в проекте изменились эти файлы — в них есть и ваши правки. Что перенести?"}));
 const options=refresh?[["mine","Оставить мои"],["project","Взять проектные"],["agent","Поручить агенту совместить"]]:[["mine","Оставить мои"],["project","Оставить проектные"]];
 for(const f of state.files){
  const row=document.createElement("fieldset");row.className="sx-ai-fm-choice";
  row.append(Object.assign(document.createElement("legend"),{textContent:f.path}),Object.assign(document.createElement("p"),{className:"sx-ai-note",textContent:fmWho(f)}));
  for(const [value,label] of options){
   const l=document.createElement("label"),r=document.createElement("input");r.type="radio";r.name=(refresh?"r-":"t-")+f.path;r.value=value;
   r.checked=state.choice[f.path]===value;r.onchange=()=>{state.choice[f.path]=value;};
   l.append(r,document.createTextNode(" "+label));row.append(l);
  }
  const look=document.createElement("button");look.type="button";look.className="sx-ai-linkbtn";look.textContent="Посмотреть разницу";look.onclick=()=>fmPatch({path:f.path,op:"modify",kind:"text"});
  row.append(look);box.append(row);
 }
 const go=fmBtn(refresh?"Обновить с выбранными версиями":"Перенести с выбранными версиями",refresh?"sync":"send",()=>refresh?fmRefresh():fmTransfer(),"sx-ai-fm-primary");
 box.append(go,fmBtn("Отмена","",()=>{if(refresh)fm.refreshing=null;else fm.divergence=null;fmRender();}));
 return box;
}
async function fmPatch(f){
 const view=fm.box.querySelector(".sx-ai-fm-main");
 const actions=document.createElement("div");actions.className="sx-ai-fm-actions";
 actions.append(fmBtn("К изменениям","up",()=>fmRender()),fmBtn("Открыть файл черновика","",()=>{fm.scope="draft";fm.file=null;fmTabs();fmLoad().then(()=>{const i=fm.items.find(x=>x.path===f.path);if(i)fmOpen(i);});}));
 view.replaceChildren(actions,fmEmpty("Загружаю разницу…"));
 try{
  const d=await fmFetch(filesUrl("diff",{chat:chatId,path:f.path}));
  const pre=document.createElement("pre");pre.className="sx-ai-fm-diff";
  if(d.patch===null || d.patch===undefined)pre.textContent=f.op==="delete"?"Файл удалён в черновике.":"Разница для этого файла не показывается (двоичный или большой файл).";
  else for(const line of d.patch.split("\n")){
   if(/^(diff --git|index |--- |\+\+\+ |new file mode|deleted file mode|\\ No newline)/.test(line) || line==="")continue;
   const span=document.createElement("span");span.textContent=line;
   span.className=line.startsWith("+")?"is-add":line.startsWith("-")?"is-del":line.startsWith("@@")?"is-hunk":"";pre.append(span);
  }
  if(!pre.childNodes.length)pre.textContent="Содержимое файла в черновике и в проекте совпадает.";
  view.replaceChildren(actions,Object.assign(document.createElement("p"),{className:"sx-ai-note",textContent:f.path+" — проект → черновик"}),pre);
 }catch(e){fmStatus(e.message,true);}
}
async function fmTransfer(){
 const files=[...fm.select];
 if(!files.length){fmStatus("Отметьте файлы для переноса.",true);return;}
 const all=(fm.diff?.files||[]).filter(f=>!f.same).length===files.length;
 try{
  fmStatus("Переношу в проект…");
  const r=await fmPost("transfer",{chat:chatId,files:all?[]:files,resolutions:fm.divergence?.choice||{}});
  if(r.state==="diverged"){
   const choice=fm.divergence?.choice||{};
   fm.divergence={files:r.files,choice};fmStatus("Есть расхождения: выберите версии файлов.",true);fmRender();return;
  }
  fm.divergence=null;fm.select=null;
  fmStatus(r.state==="nothing"?"Переносить нечего: проект уже содержит эти файлы.":"Перенесено в проект файлов: "+r.changes.length+(r.partial?". Остальные изменения остались в черновике.":"."));
  await refreshChat();await fmLoad();
 }catch(e){fmStatus(e.message,true);}
}
async function fmRefresh(){
 try{
  fmStatus("Обновляю черновик из проекта…");
  const r=await fmPost("refresh",{chat:chatId,resolutions:fm.refreshing?.choice||{}});
  if(r.state==="diverged"){fm.refreshing={files:r.files,choice:fm.refreshing?.choice||{}};fmStatus("Есть расхождения: выберите версии файлов.",true);fmRender();return;}
  fm.refreshing=null;fm.select=null;
  fmStatus(r.state==="current"?"Черновик уже содержит всё из проекта.":"Черновик обновлён из проекта."+(Object.values(r.resolved||{}).includes("agent")?" Совместить версии поручено агенту: напишите об этом в чат.":""));
  await refreshChat();await fmLoad();
 }catch(e){fmStatus(e.message,true);}
}
/** The window of files inside a page (the «Файлы» tab of a project), not over the conversation. */
function fmMount(host){
 fm.box??=fmBuild();
 host.append(fm.box);fm.box.classList.add("is-inline","is-open");fm.box.hidden=false;
 fmScope("project");
}
function fmTabs(){
 // Without a project there is nothing but the chat's own files; on a project's page — nothing but the project's.
 const alone=projectId()===null,inline=fm.box.classList.contains("is-inline");
 fm.box.querySelector(".sx-ai-fm-tabs").hidden=alone || inline;
 fm.box.querySelector(".sx-ai-fm-head strong").textContent=alone?"Файлы чата":"Файлы проекта";
 fm.box.querySelector(".sx-ai-fm-close").hidden=inline;
 for(const b of fm.box.querySelectorAll("[data-fm-scope]")){
  b.setAttribute("aria-selected",String(b.dataset.fmScope===fm.scope));
  b.disabled=b.dataset.fmScope!=="project" && !chatId;
  b.title=b.disabled?"Откройте чат":"";
 }
 const editable=fmEditable() && fm.scope!=="changes" && !fm.trashView;
 fm.box.querySelector(".sx-ai-fm-upload").hidden=!editable;
 const trash=fm.box.querySelector(".sx-ai-fm-trash");trash.hidden=!fm.canAdmin || fm.scope!=="project";trash.setAttribute("aria-pressed",String(fm.trashView));
 fm.box.querySelector(".sx-ai-fm-zip").hidden=fm.scope==="changes" || fm.trashView || (fm.scope==="draft" && !fm.draft);
}
function fmRender(){
 const box=fm.box;
 fmTabs();
 box.querySelector(".sx-ai-fm-crumbs").replaceWith(fmCrumbs());
 box.querySelector(".sx-ai-fm-tree").replaceChildren(fmTree());
 box.querySelector(".sx-ai-fm-body").classList.toggle("is-flat",fm.scope==="changes");
 if(fm.scope==="project" && fm.trashView)box.querySelector(".sx-ai-fm-main").replaceChildren(fm.confirming?fmRemoveForm():fmTrash());
 else if(fm.scope==="changes")box.querySelector(".sx-ai-fm-main").replaceChildren(fm.removed?fmEmpty(removedText(fm.removed)):fmChanges());
 else if(!fm.file)box.querySelector(".sx-ai-fm-main").replaceChildren(fmList());
}
// The project's trash (administrator): deleted files of the project wait here for their term and can come back.
async function fmTrashLoad(){
 try{fm.trash=await fmFetch(filesUrl("trash",{project:projectId()}));}catch(e){fm.trash={items:[],error:e.message};}
 if(fm.box && !fm.box.hidden && fm.trashView)fmRender();
}
function fmTrashShow(on){
 fm.trashView=on;fm.confirming=false;fm.file=null;fm.cwd="";
 if(on){fm.trash=null;fmTrashLoad();}
 fmStatus("");fmRender();
}
const fmReason={deleted:"",site_deleted:" · сайт удалён",site_disabled:" · сайт отключён"};
function fmTrash(){
 const wrap=document.createElement("div");wrap.className="sx-ai-fm-list sx-ai-fm-trashview";
 const actions=document.createElement("div");actions.className="sx-ai-fm-actions";
 actions.append(fmBtn("К файлам проекта","up",()=>fmTrashShow(false)));
 if(fm.trash)actions.append(fmBtn("Удалить файлы проекта…","trash",()=>{fm.confirming=true;fmRender();},"sx-ai-fm-danger"));
 wrap.append(actions);
 if(!fm.trash){wrap.append(fmEmpty("Загружаю корзину…"));return wrap;}
 if(fm.trash.error){wrap.append(fmEmpty(fm.trash.error));return wrap;}
 if(!fm.trash.items.length){wrap.append(fmEmpty("Корзина пуста. Удалённые файлы проекта хранятся здесь 30 дней — за это время их можно вернуть."));return wrap;}
 for(const t of fm.trash.items){
  const row=document.createElement("div");row.className="sx-ai-fm-row sx-ai-fm-trash-row";
  const text=document.createElement("span");text.className="sx-ai-fm-trash-text";
  text.append(Object.assign(document.createElement("strong"),{textContent:"Удалены "+fmDate(t.at)}),
   Object.assign(document.createElement("span"),{className:"sx-ai-fm-meta",textContent:[t.user,(fmReason[t.reason]??"").replace(" · ",""),fmSize(t.bytes),
    t.chats?"чатов с черновиками: "+t.chats:"","вернуть можно до "+fmDay(t.until)].filter(Boolean).join(" · ")}));
  const back=fmBtn("Вернуть","undo",async()=>{
   back.disabled=true;fmStatus("Возвращаю файлы проекта…");
   try{const r=await fmPost("restore",{id:t.id});fmStatus("Файлы проекта возвращены"+(r.chats?", у чатов снова есть черновики ("+r.chats+")":"")+".");fm.trashView=false;await refreshChat();await fmLoad();fmRender();}
   catch(e){back.disabled=false;fmStatus(e.message,true);}
  });
  row.append(text,back);wrap.append(row);
 }
 return wrap;
}
function fmRemoveForm(){
 const name=fm.trash?.name||"";
 const wrap=document.createElement("form");wrap.className="sx-ai-fm-list sx-ai-fm-remove";
 const say=t=>Object.assign(document.createElement("p"),{textContent:t});
 wrap.append(Object.assign(document.createElement("strong"),{textContent:"Удалить файлы проекта «"+name+"»?"}),
  say("Файлы проекта с историей изменений, черновики всех его чатов и вложения перейдут в корзину. Там они хранятся 30 дней: за это время администратор может их вернуть, потом они удаляются окончательно."),
  say("Чаты останутся как история работ, но без файлов: новые поручения в них выполняться не будут. Новые чаты начнут проект с пустой папкой."),
  say("Резервные копии исполнителя хранятся по своим срокам — до 12 месяцев."));
 const label=Object.assign(document.createElement("label"),{textContent:"Для подтверждения введите название проекта: "+name});
 const input=Object.assign(document.createElement("input"),{className:"form-control",autocomplete:"off"});input.setAttribute("aria-label","Название проекта");
 label.append(input);
 const go=fmBtn("Удалить в корзину","trash",()=>{},"sx-ai-fm-danger");go.type="submit";go.disabled=true;
 input.oninput=()=>{go.disabled=input.value.trim().toLowerCase()!==name.trim().toLowerCase();};
 const actions=document.createElement("div");actions.className="sx-ai-fm-actions";
 actions.append(go,fmBtn("Отмена","",()=>{fm.confirming=false;fmRender();}));
 wrap.append(label,actions);
 wrap.onsubmit=async e=>{
  e.preventDefault();if(go.disabled)return;go.disabled=true;fmStatus("Переношу файлы проекта в корзину…");
  try{
   const r=await fmPost("removeProject",{confirm:input.value,project:projectId()});
   fm.confirming=false;fm.items=[];fm.usage=null;
   fmStatus("Файлы проекта перенесены в корзину. Вернуть их можно до "+fmDay(r.trash?.until)+".");
   await refreshChat();fm.trash=null;fmRender();await fmTrashLoad();
  }catch(err){go.disabled=false;fmStatus(err.message,true);}
 };
 setTimeout(()=>input.focus(),0);
 return wrap;
}
function fmBuild(){
 const box=document.createElement("section");box.className="sx-ai-fm";box.hidden=true;box.setAttribute("aria-label","Файлы проекта");
 const head=document.createElement("header");head.className="sx-ai-fm-head";
 const input=document.createElement("input");input.type="file";input.multiple=true;input.hidden=true;
 input.onchange=()=>{if(input.files.length)fmUpload([...input.files]);input.value="";};
 // The picker's cancel event must not reach the dialog (it would close the window).
 input.addEventListener("cancel",e=>e.stopPropagation());
 const tabs=document.createElement("div");tabs.className="sx-ai-fm-tabs";tabs.setAttribute("role","tablist");
 for(const [scope,label] of [["project","Проект"],["draft","Черновик чата"],["changes","Изменения"]]){
  const b=document.createElement("button");b.type="button";b.setAttribute("role","tab");b.dataset.fmScope=scope;b.textContent=label;
  b.onclick=()=>fmScope(scope);tabs.append(b);
 }
 head.append(Object.assign(document.createElement("strong"),{textContent:"Файлы проекта"}),tabs,Object.assign(document.createElement("span"),{className:"sx-ai-fm-space"}));
 head.append(fmBtn("Корзина","trash",()=>fmTrashShow(!fm.trashView),"sx-ai-fm-trash"),fmBtn("Загрузить","up",()=>input.click(),"sx-ai-fm-upload"),input,
  fmBtn("Скачать архивом","zip",()=>{location.href=filesUrl("archive",{path:fm.cwd,chat:fmChat(),project:fmProject()});},"sx-ai-fm-zip"),fmBtn("Закрыть","close",fmClose,"sx-ai-fm-close"));
 const body=document.createElement("div");body.className="sx-ai-fm-body";
 body.append(Object.assign(document.createElement("nav"),{className:"sx-ai-fm-tree",ariaLabel:"Папки"}),Object.assign(document.createElement("div"),{className:"sx-ai-fm-main"}));
 const drop=Object.assign(document.createElement("div"),{className:"sx-ai-fm-drop",textContent:"Отпустите, чтобы загрузить в папку"});
 box.append(head,Object.assign(document.createElement("nav"),{className:"sx-ai-fm-crumbs"}),body,Object.assign(document.createElement("p"),{className:"sx-ai-fm-status",role:"status"}),drop);
 let depth=0;
 const accepts=e=>fmEditable() && fm.scope!=="changes" && e.dataTransfer?.types.includes("Files");
 box.addEventListener("dragenter",e=>{if(!accepts(e))return;e.preventDefault();e.stopPropagation();depth++;box.classList.add("is-dropping");});
 box.addEventListener("dragover",e=>{if(!accepts(e))return;e.preventDefault();e.stopPropagation();});
 box.addEventListener("dragleave",e=>{e.stopPropagation();if(--depth<=0){depth=0;box.classList.remove("is-dropping");}});
 box.addEventListener("drop",e=>{if(!e.dataTransfer?.files.length)return;e.preventDefault();e.stopPropagation();depth=0;box.classList.remove("is-dropping");fmUpload([...e.dataTransfer.files]);});
 box.addEventListener("keydown",e=>{if(e.key==="Escape" && !menu){e.preventDefault();e.stopPropagation();fmClose();}});
 panel.querySelector("main").append(box);
 return box;
}
function fmScope(scope){
 if(scope!=="project" && !chatId)scope="project";
 if(projectId()===null)scope="draft";
 if(fm.scope!==scope){fm.scope=scope;fm.cwd="";fm.file=null;fm.items=[];fm.diff=null;fm.select=null;fm.divergence=null;fm.refreshing=null;fm.removed=null;}
 if(scope!=="project")fm.trashView=false;
 fmStatus("");fmRender();fmLoad();
}
function fmShow(scope){
 fm.box??=fmBuild();fm.opener=document.activeElement;
 fm.box.hidden=false;
 requestAnimationFrame(()=>fm.box.classList.add("is-open"));
 setTimeout(()=>fm.box.classList.add("is-open"),20);
 folder.setAttribute("aria-expanded","true");
 fmScope(scope||fm.scope);
 // The first button that is shown: with the focus outside, Esc would close the whole window.
 [...fm.box.querySelectorAll(".sx-ai-fm-head button")].find(b=>b.offsetParent && !b.disabled)?.focus({preventScroll:true});
}
function fmClose(){
 if(!fm.box || fm.box.hidden || fm.box.classList.contains("is-inline"))return;
 closeMenu();
 fm.box.classList.remove("is-open");
 folder.setAttribute("aria-expanded","false");
 setTimeout(()=>{if(!fm.box.classList.contains("is-open"))fm.box.hidden=true;},260);
 (fm.opener?.isConnected && fm.opener.offsetParent?fm.opener:folder).focus({preventScroll:true});
}
folder.onclick=()=>{if(fm.box && !fm.box.hidden)fmClose();else fmShow("project");};
// The draft's state under the conversation and the agent's proposal to transfer, with their buttons.
async function refreshChat(){if(chatId)await open({chat:chatId}).catch(()=>{});}
function renderWorkspace(data){
 const bar=el("wsbar"),ws=data.workspace||{};
 if(data.chatId && ws.removed){
  // The chat's files went with the project's files to the trash: the history stays, new runs do not start.
  // The line that says so takes the place of the field (closure).
  bar.hidden=true;return;
 }
 const changed=data.chatId && ws.canRead && ws.changed>0;
 bar.hidden=!changed;
 if(!changed)return;
 bar.querySelector(".sx-ai-wsbar-text").textContent="В черновике чата "+(ws.changed===1?"изменён 1 файл":"изменено файлов: "+ws.changed)+(ws.state==="diverged"?" · часть файлов менялась и в проекте":"");
 el("wsTransfer").hidden=!ws.canTransfer;
}
el("wsFiles").onclick=()=>fmShow("draft");
el("wsTransfer").onclick=()=>fmShow("changes");
// The card is moved into the conversation on every render: keep its node, it is not in the document between renders.
const proposalBox=el("proposal");
function renderProposal(data){
 const box=proposalBox;
 const p=data.proposal;
 box.hidden=!p || !data.workspace?.canRead;
 if(box.hidden)return;
 box.querySelector(".sx-ai-proposal-text").textContent=(p.files.length?"Файлы: "+p.files.join(", "):"Все изменения черновика")+(p.note?". "+p.note:"");
 box.querySelector("#sx-ai-proposalTransfer").hidden=!data.workspace.canTransfer;
 el("messages").append(box);
}
proposalBox.querySelector("#sx-ai-proposalTransfer").onclick=()=>fmShow("changes");
proposalBox.querySelector("#sx-ai-proposalDismiss").onclick=()=>action(async()=>{await fmPost("dismiss",{chat:chatId});await open({chat:chatId});});
// ---------- small helpers of the lists, pages and dialogs ----------
/** An element with properties; text goes in as a text node, so names written by people are never read as HTML. */
function h(tag,props={},...kids){
 const node=document.createElement(tag);
 for(const [k,v] of Object.entries(props)){
  if(v===undefined || v===null)continue;
  if(k in node)node[k]=v;else node.setAttribute(k,String(v));
 }
 node.append(...kids.filter(k=>k!==null && k!==undefined && k!==false));
 return node;
}
const note=(text,cls="")=>h("p",{className:"sx-ai-note "+cls,textContent:text});
/** Unread answers of the server never leave the person without words. */
async function ask(path,params={},body){
 const url=new URL("/ai-panel/"+path,location.origin);
 for(const [k,v] of Object.entries(params))if(v!==null && v!==undefined && v!=="")url.searchParams.set(k,v);
 const r=await fetch(url,body?{method:"POST",headers:{"Content-Type":"application/json","X-CSRF-Token":yii.getCsrfToken()},body:JSON.stringify(body)}:{});
 const data=await r.json().catch(()=>({}));
 if(!r.ok)throw Error(data.error||data.message||"Не удалось выполнить действие.");
 return data;
}
const projects=(op,params)=>ask("projects",{op,...params});
const projectsPost=async(op,body)=>{const data=await ask("projects",{op},body);cardsChanged=true;return data;};
/** After a redraw the keyboard stays where it was: the same node, or the new one with the same data-key. */
function keepFocus(){
 const node=document.activeElement,key=node?.dataset?.key;
 if(!node || !panel.contains(node))return ()=>{};
 return ()=>{
  if(document.activeElement===node && node.isConnected)return;
  if(document.activeElement && document.activeElement!==document.body && document.activeElement!==panel && document.activeElement!==node)return;
  const target=node.isConnected && !node.disabled && node.offsetParent?node:key?[...panel.querySelectorAll("[data-key]")].find(n=>n.dataset.key===key):null;
  target?.focus({preventScroll:true});
 };
}
// Folded sections and projects, remembered per browser.
const folds=(()=>{try{return JSON.parse(localStorage.getItem("sx-ai-folds"))||{};}catch{return {};}})();
const isOpen=(key,fallback)=>key in folds?!!folds[key]:fallback;
function setOpen(key,open){folds[key]=open?1:0;try{localStorage.setItem("sx-ai-folds",JSON.stringify(folds));}catch{}}

// ---------- the column on the left ----------
let sidebarVersion=0,searchTimer,updatingSidebar=false,sidebarTimer,noticeTimer;
let sidebarSignature="",recentLimit=30;
let sidebar={pinned:[],projects:[],recent:[],recentMore:false,closed:{archived:0,deleted:0}};
const SHOWN_PROJECTS=10;
const chatInfo=new Map();
function say(text){
 clearTimeout(noticeTimer);const line=el("listStatus");line.textContent=text;line.dataset.notice="1";
 noticeTimer=setTimeout(()=>{delete line.dataset.notice;line.textContent="";},8000);
}
function listStatus(text){const line=el("listStatus");if(line.dataset.notice && !text)return;delete line.dataset.notice;line.textContent=text;}
const lockIcon="M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6z";
/** A row of a chat, the same in the column and on a project's page. `where` — a line under the title, `date` — on the right. */
function chatRow(c,{where="",date=false,scope="side"}={}){
 chatInfo.set(c.id,c);
 const row=h("div",{className:"sx-ai-chat-row"});row.dataset.row=c.id;
 const button=h("button",{type:"button",title:c.title},h("span",{className:"sx-ai-chat-title",textContent:c.title}),where && h("span",{className:"sx-ai-chat-where",textContent:where}));
 button.dataset.chat=c.id;button.dataset.key=scope+":chat:"+c.id;
 if(c.id===chatId && !page)button.setAttribute("aria-current","true");
 button.onclick=()=>{if(c.id===chatId && !page)showChats(false);else action(async()=>{await open({chat:c.id});showChats(false);});};
 row.append(button);
 if(c.closed){
  const lock=h("span",{className:"sx-ai-chat-lock",title:"Проект этого чата вам больше не доступен",role:"img","aria-label":"Проект этого чата вам больше не доступен"},fmSvg(lockIcon));
  row.append(lock);
 }
 if(date && !c.working && !c.waiting)row.append(h("span",{className:"sx-ai-chat-date",textContent:fmDate(c.updatedAt)}));
 if(c.working || c.waiting){
  // As in the desktop app: the state sits at the right end of the row, "⋯" replaces it on hover.
  const mark=h("span",{className:"sx-ai-chat-state "+(c.working?"is-working":"is-waiting"),title:c.working?"Выполняется поручение":"Ждёт подтверждения"});
  mark.setAttribute("role","img");mark.setAttribute("aria-label",mark.title);
  row.classList.add("has-state");row.append(mark);
 }
 row.append(moreButton("Действия с чатом «"+c.title+"»",scope+":more:"+c.id,(owner)=>chatMenu(c.id,owner)));
 return row;
}
function moreButton(label,key,open){
 const more=h("button",{type:"button",className:"sx-ai-more",textContent:"⋯","aria-haspopup":"menu","aria-expanded":"false","aria-label":label,title:"Действия"});
 more.dataset.key=key;
 more.onclick=e=>{e.stopPropagation();if(menu?.owner===more)closeMenu();else open(more);};
 return more;
}
/** A section with a fold: the title is the button, `extra` stands next to it. */
function section(key,title,content,extra){
 const opened=isOpen(key,true);
 const body=h("div",{className:"sx-ai-section-body",hidden:!opened,id:"sx-ai-section-"+key});
 const toggle=h("button",{type:"button",className:"sx-ai-fold","aria-expanded":String(opened),"aria-controls":body.id},h("span",{textContent:title}));
 toggle.dataset.key="fold:"+key;
 toggle.onclick=()=>{const open=body.hidden;body.hidden=!open;toggle.setAttribute("aria-expanded",String(open));setOpen(key,open);};
 body.append(...content);
 return h("section",{className:"sx-ai-section","aria-label":title},h("div",{className:"sx-ai-section-head"},toggle,extra),body);
}
const plusButton=(label,key,fn)=>{const b=h("button",{type:"button",className:"sx-ai-more sx-ai-plus",title:label,"aria-label":label},fmSvg(fmIcons.plus));b.dataset.key=key;b.onclick=e=>{e.stopPropagation();fn();};return b;};
const textButton=(label,key,fn)=>{const b=h("button",{type:"button",className:"sx-ai-textrow",textContent:label});b.dataset.key=key;b.onclick=fn;return b;};
const currentProject=()=>page?.project?.id ?? (page?null:current?.project?.id ?? null);
function projectRow(p){
 const key="p"+p.id,opened=isOpen(key,currentProject()===p.id);
 const chats=h("div",{className:"sx-ai-project-chats",hidden:!opened,id:"sx-ai-project-"+p.id});
 const fold=h("button",{type:"button",className:"sx-ai-caret","aria-expanded":String(opened),"aria-controls":chats.id,"aria-label":"Чаты проекта «"+p.name+"»",title:"Показать или скрыть чаты"});
 fold.dataset.key="fold:"+key;
 fold.onclick=()=>{const open=chats.hidden;chats.hidden=!open;fold.setAttribute("aria-expanded",String(open));setOpen(key,open);};
 const name=h("button",{type:"button",className:"sx-ai-project-name",title:p.name},fmSvg(fmIcons.dir),h("span",{className:"sx-ai-chat-title",textContent:p.name}));
 name.dataset.key="project:"+p.id;
 if(page?.project?.id===p.id)name.setAttribute("aria-current","page");
 name.onclick=()=>openProject(p.id);
 const row=h("div",{className:"sx-ai-chat-row sx-ai-project-row"},fold,name,
  plusButton("Новый чат в проекте «"+p.name+"»","new:"+p.id,()=>newChat(p.id)),
  moreButton("Действия с проектом «"+p.name+"»","project-more:"+p.id,owner=>projectMenu(p,owner)));
 row.dataset.projectRow=p.id;
 chats.append(...p.chats.map(c=>chatRow(c)));
 if(p.more)chats.append(textButton("Показать все ("+p.total+")","all:"+p.id,()=>openProject(p.id)));
 else if(!p.chats.length)chats.append(note(p.total?"Все чаты закреплены.":"Ваших чатов здесь пока нет.","sx-ai-list-note"));
 return h("div",{className:"sx-ai-project"},row,chats);
}
function drawSidebar(data,query){
 const signature=JSON.stringify([data,chatId,query,page?.kind,page?.project?.id,currentProject()]);
 if(signature===sidebarSignature)return;
 // A name being typed, a menu being read: the list waits and is drawn with the next refresh.
 if(el("chats").querySelector(".sx-ai-rename"))return;
 sidebarSignature=signature;
 const back=keepFocus();
 closeMenu();
 const list=el("chats");
 if(query){
  const place=c=>c.closed?"Проект закрыт для вас":c.project?c.project.name+(c.project.state==="archived"?" · в архиве":c.project.state==="deleted"?" · в корзине":""):"";
  list.replaceChildren(...[
   data.projects.length && section("found-projects","Проекты",data.projects.map(p=>{
    const b=h("button",{type:"button",className:"sx-ai-project-name",title:p.name},fmSvg(fmIcons.dir),h("span",{className:"sx-ai-chat-title",textContent:p.name}),
     p.state!=="active" && h("span",{className:"sx-ai-chat-where",textContent:p.state==="archived"?"в архиве":"в корзине"}));
    b.dataset.key="found:"+p.id;b.onclick=()=>openProject(p.id);
    return h("div",{className:"sx-ai-chat-row sx-ai-project-row"},b);
   })),
   data.chats.length && section("found-chats","Чаты",data.chats.map(c=>chatRow(c,{where:place(c)}))),
   data.more && note("Показаны не все совпадения — уточните запрос.","sx-ai-list-note"),
  ].filter(Boolean));
  listStatus(data.projects.length || data.chats.length?"":"Совпадений нет");
  back();return;
 }
 sidebar=data;
 const all=isOpen("allProjects",false),mine=currentProject();
 const shown=all?data.projects:data.projects.filter((p,i)=>i<SHOWN_PROJECTS || p.id===mine),hidden=data.projects.length-shown.length;
 const closed=data.closed.archived+data.closed.deleted;
 list.replaceChildren(...[
  data.pinned.length && section("pinned","Закреплённые",data.pinned.map(c=>chatRow(c))),
  section("projects","Проекты",[
   ...shown.map(projectRow),
   !data.projects.length && note("Проект объединяет чаты, файлы и память одной работы.","sx-ai-list-note"),
   hidden>0 && textButton("Ещё проектов: "+hidden,"allProjects",()=>{setOpen("allProjects",true);redrawSidebar();}),
   all && data.projects.length>SHOWN_PROJECTS && textButton("Свернуть список","lessProjects",()=>{setOpen("allProjects",false);redrawSidebar();}),
   closed>0 && textButton("Архив и корзина ("+closed+")","closedProjects",()=>openClosed(data.closed.archived?"archived":"deleted")),
  ].filter(Boolean),plusButton("Новый проект","new-project",()=>createProject())),
  section("recent","Недавние",[
   ...data.recent.map(c=>chatRow(c)),
   !data.recent.length && note("Здесь будут чаты без проекта.","sx-ai-list-note"),
   data.recentMore && textButton("Показать ещё","recentMore",()=>{recentLimit+=50;refreshSidebar();}),
  ].filter(Boolean)),
 ].filter(Boolean));
 listStatus("");
 fillProjects();
 back();
}
const redrawSidebar=()=>{sidebarSignature="";drawSidebar(sidebar,"");};
/** The project of a chat not started yet: next to the model. */
function fillProjects(){
 const options=sidebar.projects.filter(p=>p.canEdit),mine=current?.project;
 if(mine && !options.some(p=>p.id===mine.id))options.unshift(mine);
 const picker=el("newProject");
 picker.replaceChildren(new Option("Без проекта",""),...options.map(p=>new Option(p.name,p.id)));
 picker.value=mine?.id??"";
 el("newProjectLabel").hidden=!!chatId || !!page || !options.length;
}
el("newProject").onchange=()=>{const id=Number(el("newProject").value)||null;newChat(id,draftRecord).finally(()=>{fillProjects();el("newProject").focus({preventScroll:true});});};
// Menus of rows: one at a time, inside the row, with confirmations in place.
let menu=null;
function closeMenu(){
 if(!menu)return;
 menu.owner?.setAttribute("aria-expanded","false");
 menu.remove();menu=null;
}
function menuItem(label,fn,danger){
 const b=document.createElement("button");b.type="button";b.setAttribute("role","menuitem");b.textContent=label;
 if(danger)b.className="is-danger";
 b.onclick=e=>{e.stopPropagation();fn();};
 return b;
}
/** Opens an empty menu in the row; returns the function that fills it. */
function popMenu(owner,row){
 closeMenu();
 menu=h("div",{className:"sx-ai-menu"});menu.setAttribute("role","menu");menu.owner=owner;
 owner.setAttribute("aria-expanded","true");
 row.append(menu);
 const own=menu;
 return (...items)=>{own.replaceChildren(...items);own.querySelector("button")?.focus({preventScroll:true});own.scrollIntoView({block:"nearest"});};
}
panel.addEventListener("keydown",e=>{
 if(!menu || !["ArrowDown","ArrowUp"].includes(e.key) || !menu.contains(document.activeElement))return;
 e.preventDefault();
 const items=[...menu.querySelectorAll("button")],at=items.indexOf(document.activeElement);
 items[(at+(e.key==="ArrowDown"?1:items.length-1))%items.length]?.focus();
});
function chatMenu(id,owner){
 const info=chatInfo.get(id);if(!info)return;
 const row=owner.closest(".sx-ai-chat-row"),fill=popMenu(owner,row);
 const main=()=>fill(...[
  menuItem(info.pinned?"Открепить":"Закрепить",()=>{closeMenu();changeSidebar({id,pin:!info.pinned});}),
  menuItem("Переименовать",()=>{closeMenu();renameChat(id,row);}),
  !info.closed && !info.removed && info.project?.state!=="deleted" && menuItem("Перенести в проект…",()=>{closeMenu();moveDialog(info);}),
  menuItem("Удалить",confirmDelete,true)].filter(Boolean));
 const confirmDelete=()=>{
  const text=h("p",{textContent:"Удалить чат и всю переписку навсегда? Вернуть его будет нельзя."
   +(info.draft>0?" В черновике чата "+(info.draft===1?"1 файл не перенесён":info.draft+" файлов не перенесены")+" в проект — они тоже будут удалены.":"")
   +(info.draft>0||info.removed?"":" Черновик чата и его вложения тоже удаляются.")});
  const status=h("p",{className:"sx-ai-menu-error"});
  fill(text,menuItem("Удалить навсегда",async()=>{
   try{
    await call("delete",{chatId:id});
    closeMenu();
    if(id===chatId)await newChat(current?.project?.id??null);
    await listsChanged();
   }catch(e){status.textContent=e.message;menu?.append(status);}
  },true),menuItem("Отмена",main));
 };
 main();
}
/** The name is edited in the row itself: Enter or leaving the field saves, Esc leaves it as it was. */
function renameInRow(row,value,label,save){
 const input=h("input",{className:"form-control sx-ai-rename",maxLength:120,value,"aria-label":label});
 const former=[...row.childNodes];
 row.replaceChildren(input);input.focus();input.select();
 let done=false;
 const finish=async apply=>{
  if(done)return;done=true;
  const next=input.value.trim();
  row.replaceChildren(...former);
  if(apply && next && next!==value)try{await save(next);}catch(e){say(e.message);}
  sidebarSignature="";await listsChanged();
 };
 input.onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();finish(true);}if(e.key==="Escape"){e.preventDefault();e.stopPropagation();finish(false);}};
 input.onblur=()=>finish(true);
}
function renameChat(id,row){
 renameInRow(row,chatInfo.get(id).title,"Название чата",async title=>{await call("rename",{chatId:id,title});if(id===chatId)el("title").textContent=title;});
}
function projectMenu(p,owner){
 const row=owner.closest(".sx-ai-chat-row");
 popMenu(owner,row)(...[
  menuItem("Открыть",()=>{closeMenu();openProject(p.id);}),
  p.canManage && menuItem("Переименовать",()=>{closeMenu();renameInRow(row,p.name,"Название проекта",async name=>{projectChanged((await projectsPost("update",{id:p.id,name})).project);});}),
  p.canManage && menuItem("В архив",()=>{closeMenu();archiveProject(p.id);}),
 ].filter(Boolean));
}
async function refreshSidebar(){
 const version=++sidebarVersion,query=el("search").value.trim();
 try{
  const data=await ask("sidebar",query?{q:query}:{recent:recentLimit});
  if(version!==sidebarVersion)return;
  drawSidebar(data,query);
  // While any chat works, refresh the list so background chats show their state.
  clearTimeout(sidebarTimer);
  const all=query?data.chats:[...data.pinned,...data.recent,...data.projects.flatMap(p=>p.chats)];
  if(panel.open && all.some(c=>c.working))sidebarTimer=setTimeout(()=>refreshSidebar(),3000);
 }catch(error){if(version===sidebarVersion){sidebarSignature="";listStatus("Не удалось обновить список чатов.");}}
}
/** Something in the lists has changed: the column and, when a project is open, its chats. */
async function listsChanged(){
 // The «Чаты» tab not opened yet has nothing to redraw: it reads its list anew when it is.
 if(page && !page.reload)page.stale=true;
 await Promise.all([refreshSidebar(),page?.reload?.()]);
}
async function changeSidebar(change){
 if(updatingSidebar)return;
 updatingSidebar=true;
 try{await ask("sidebar",{},change);}catch(e){say(e.message);}
 finally{updatingSidebar=false;await listsChanged();}
}
el("search").oninput=()=>{
 ++sidebarVersion;clearTimeout(searchTimer);searchTimer=setTimeout(()=>refreshSidebar(),170);
};

// ---------- dialogs over the window ----------
function dialog(title,...content){
 const back=keepFocus();
 const box=h("dialog",{className:"sx-ai-dialog","aria-label":title});
 const close=h("button",{type:"button",className:"sx-ai-iconbtn",title:"Закрыть","aria-label":"Закрыть"},fmSvg(fmIcons.close));
 close.onclick=()=>box.close();
 box.append(h("div",{className:"sx-ai-dialog-head"},h("strong",{textContent:title}),close),h("div",{className:"sx-ai-dialog-body"},...content));
 box.addEventListener("close",()=>{box.remove();setTimeout(back,0);});
 panel.append(box);box.showModal();
 return box;
}
const button=(label,fn,primary)=>h("button",{type:"button",className:"sx-button sx-button--"+(primary?"primary":"secondary"),textContent:label,onclick:fn});
/** A form of a dialog or a tab: one request at a time, the refusal under the fields. */
function form(fields,label,submit,...others){
 const error=h("p",{className:"sx-ai-form-error"});error.setAttribute("role","alert");
 const go=h("button",{type:"submit",className:"sx-button sx-button--primary",textContent:label});
 const node=h("form",{className:"sx-ai-form"},...fields,error,h("div",{className:"sx-ai-actions"},go,...others));
 node.onsubmit=async e=>{
  e.preventDefault();if(go.disabled)return;
  go.disabled=true;error.textContent="";error.classList.remove("is-ok");
  try{const done=await submit();if(done){error.textContent=done;error.classList.add("is-ok");}}
  catch(x){error.textContent=x.message;}
  finally{go.disabled=false;}
 };
 node.submitButton=go;
 return node;
}
const field=(label,control,hint)=>h("label",{className:"sx-ai-field"},h("span",{textContent:label}),control,hint && h("span",{className:"sx-ai-note",textContent:hint}));
const nameInput=value=>h("input",{className:"form-control",type:"text",maxLength:120,required:true,value:value||"",autocomplete:"off"});
const descriptionInput=value=>h("textarea",{className:"form-control",maxLength:2000,rows:3,value:value||""});
/**
 * A new project; `then` — what to do with it instead of opening its page; `from` — the record of a card it is made for (op=record):
 * one it will be linked to, or its site (`from.site`), which has one project only.
 */
function createProject(then,from){
 const key=crypto.randomUUID().replaceAll("-",""),name=nameInput(from?.name),description=descriptionInput();
 const has=!from?null:from.projects.length?"У этой записи уже есть "+(from.projects.length>1?"проекты":"проект")+": "+from.projects.map(p=>"«"+p.name+"»").join(", ")+". Создать ещё один?"
  :from.others.length?"Проект по этой записи уже есть, его ведёт "+from.others.join(", ")+". Можно попросить добавить вас в участники или создать отдельный."
  :from.archived.length?"Проект по этой записи есть в архиве: "+from.archived.map(p=>"«"+p.name+"»").join(", ")+". Его можно вернуть.":null;
 const box=dialog("Новый проект",form([
  has && h("p",{className:"sx-ai-form-hint",textContent:has}),
  field("Название",name,from && "Название видят все участники проекта."),field("Описание",description,"Коротко о работе: помощник учитывает его во всех чатах проекта."),
  from?.site && h("div",{className:"sx-ai-field"},h("span",{textContent:"Сайт"}),h("b",{textContent:from.record.name}),note("Помощник будет читать его страницы и готовить изменения. Записывает он только после подтверждения.")),
  from?.links.length>0 && h("div",{className:"sx-ai-field"},h("span",{textContent:"Связи"}),chips(from.links)),
 ].filter(Boolean),"Создать",async()=>{
  // The key makes a repeated press the same project; for a card it is the record and the last project it had.
  const {project}=await (from?projectsPost("createFor",{record:from.ref,after:from.after,name:name.value,description:description.value})
   :projectsPost("create",{name:name.value,description:description.value,key}));
  box.close();setOpen("p"+project.id,true);
  if(then)await then(project);else await openProject(project.id);
  refreshSidebar();
 },button("Отмена",()=>box.close())));
 name.focus();if(from)name.select();
}
/** The site of a card goes to a project the employee has already: only those without a site are offered. */
function attachDialog(ref){
 return action(async()=>{
  if(!current)await open({});
  const [{projects:free},from]=await Promise.all([projects("free"),projects("record",{record:ref})]);
  const status=h("p",{className:"sx-ai-form-error"}),list=h("div",{className:"sx-ai-move-list"});status.setAttribute("role","alert");
  const filter=h("input",{className:"form-control",type:"search",placeholder:"Найти проект","aria-label":"Найти проект"});
  const go=async p=>{
   for(const b of list.querySelectorAll("button"))b.disabled=true;status.textContent="";
   try{await projectsPost("target",{id:p.id,record:ref});box.close();await openProject(p.id);}
   catch(e){status.textContent=e.message;for(const b of list.querySelectorAll("button"))b.disabled=false;}
  };
  const draw=()=>{
   const q=filter.value.trim().toLowerCase(),found=free.filter(p=>p.name.toLowerCase().includes(q));
   list.replaceChildren(...found.map(p=>h("button",{type:"button",className:"sx-ai-choice",onclick:()=>go(p)},fmSvg(fmIcons.dir),h("span",{textContent:p.name}))));
   if(!found.length)list.append(note(free.length?"Такого проекта нет.":"У вас нет проектов без сайта. Создайте для сайта новый проект."));
  };
  const box=dialog("К какому проекту подключить сайт?",note("Сайт «"+from.record.name+"» станет сайтом проекта: помощник сможет читать его и готовить изменения. С сайтом работают только участники, у которых есть право на него в CRM."),filter,list,status);
  filter.oninput=draw;filter.hidden=free.length<8;draw();
  (filter.hidden?list.querySelector("button"):filter)?.focus();
 });
}
/** Marks of links under a project's description and over a chat; a closed one says only that. */
function chips(links,more){
 const shown=more?links.slice(0,CHIPS):links;
 return h("div",{className:"sx-ai-links"},...shown.map(l=>l.closed?h("span",{className:"sx-ai-link is-closed",textContent:"Связь недоступна"})
  :h("a",{className:"sx-ai-link",href:l.url,target:"_blank",rel:"noopener",title:(l.own?"Чат открыт из этой карточки: ":"")+l.title+" №"+l.record},h("span",{textContent:l.title}),h("b",{textContent:l.name}))),
  links.length>shown.length && h("button",{type:"button",className:"sx-ai-linkbtn",textContent:"Ещё "+(links.length-shown.length),onclick:more}));
}
const CHIPS=5;
/** The site the project manages: its name as a link and how it is; one closed to the employee — only why. */
function siteLine(target){
 if(!target)return null;
 const line=h("p",{className:"sx-ai-site"+(target.closed?" is-closed":"")});
 if(target.url)line.append(h("a",{href:target.url,target:"_blank",rel:"noopener",title:target.title+" №"+target.record,textContent:target.name||target.url}));
 if(target.status)line.append(h("span",{className:"sx-ai-fm-badge",textContent:target.status}));
 if(target.closed)line.append(h("span",{className:"sx-ai-site-why",textContent:target.closed}));
 return line;
}
function fileList(files){return h("ul",{className:"sx-ai-file-list"},...files.map(f=>h("li",{textContent:f})));}
/** «Перенести в проект…»: the choice, then what became of files with the same names. */
function moveDialog(chat){
 const from=chat.project?.id??null;
 const body=h("div",{className:"sx-ai-move"}),status=h("p",{className:"sx-ai-form-error"});status.setAttribute("role","alert");
 const targets=[...(from?[{id:null,name:"Без проекта"}]:[]),...sidebar.projects.filter(p=>p.canEdit && p.id!==from)];
 const list=h("div",{className:"sx-ai-move-list"}),filter=h("input",{className:"form-control",type:"search",placeholder:"Найти проект","aria-label":"Найти проект"});
 let moving=false;
 const go=async target=>{
  if(moving)return;moving=true;status.classList.add("is-ok");status.textContent="Переношу чат…";
  for(const b of list.querySelectorAll("button"))b.disabled=true;
  try{
   const {moved}=await ask("sidebar",{},{id:chat.id,project:target.id});
   if(chat.id===chatId)await refreshChat();
   await listsChanged();
   const into=target.id===null?"Чат перенесён: теперь он без проекта.":"Чат перенесён в проект «"+target.name+"».";
   const aside=Object.entries(moved.aside||{}),report=[];
   if(moved.state==="moving")report.push(h("p",{textContent:moved.message}));
   if(moved.replaced?.length)report.push(h("p",{textContent:"В проекте уже есть файлы с такими именами. В черновике чата остались файлы чата, сам проект не изменился:"}),fileList(moved.replaced));
   if(aside.length)report.push(h("p",{textContent:"На месте этих файлов в проекте лежат папки, поэтому файлы чата отложены рядом:"}),fileList(aside.map(([a,b])=>a+" → "+b)));
   if(moved.notDeleted?.length)report.push(h("p",{textContent:"В чате эти файлы были удалены, но в проекте они остались:"}),fileList(moved.notDeleted));
   if(!report.length){box.close();say(into);return;}
   body.replaceChildren(...(moved.state==="moving"?[]:[h("p",{},h("strong",{textContent:into}))]),...report,h("div",{className:"sx-ai-actions"},
    chatId===chat.id && !page?null:button("Открыть чат",()=>{box.close();action(async()=>{await open({chat:chat.id});showChats(false);});}),button("Понятно",()=>box.close(),true)));
   body.querySelector(".sx-ai-actions button:last-child").focus();
  }catch(e){status.classList.remove("is-ok");status.textContent=e.message;for(const b of list.querySelectorAll("button"))b.disabled=false;}
  finally{moving=false;}
 };
 const draw=()=>{
  const q=filter.value.trim().toLowerCase(),found=targets.filter(t=>t.name.toLowerCase().includes(q));
  list.replaceChildren(...found.map(t=>h("button",{type:"button",className:"sx-ai-choice",onclick:()=>go(t)},t.id!==null?fmSvg(fmIcons.dir):fmSvg(fmIcons.undo),h("span",{textContent:t.name}))));
  if(!found.length)list.append(note(targets.length?"Такого проекта нет.":"У вас пока нет проектов, куда можно перенести чат."));
 };
 filter.oninput=draw;filter.hidden=targets.length<8;draw();
 body.append(note("Вместе с перепиской переносятся файлы чата. Файлы самого проекта не меняются, пока вы не перенесёте в него черновик."),filter,list,status,
  h("div",{className:"sx-ai-actions"},button("Новый проект…",()=>{box.close();createProject(async p=>{
   const {moved}=await ask("sidebar",{},{id:chat.id,project:p.id});
   if(chat.id===chatId)await refreshChat();
   await listsChanged();say(moved.message||"Чат перенесён в проект «"+p.name+"».");
  });}),button("Отмена",()=>box.close())));
 const box=dialog("Куда перенести «"+chat.title+"»",body);
 (filter.hidden?list.querySelector("button"):filter)?.focus();
}

// ---------- pages in the place of the conversation: a project, the archive and the trash ----------
/** null — the conversation; {kind: "project", project, chats, total, more, tab, panels} or {kind: "closed", tab}. */
let page=null;
const blankChat=(project,record)=>ask("api",{op:"history",new:1,project,record});
/** The record of the card a chat not started yet was opened from: it goes with the first message. */
let draftRecord=null;
/** A chat not started yet: in the project, or without one. */
function newChat(project=null,record=null){
 return action(async()=>{
  const data=await blankChat(project,record);draftRecord=record;
  stopPolling();showChats(false);render(data);
  panel.querySelector("[data-sx-rte-editor]")?.focus();
 });
}
function leavePage(){
 if(!page)return;
 page=null;
 if(fm.box?.classList.contains("is-inline")){fm.box.hidden=true;fm.box.classList.remove("is-inline","is-open");panel.querySelector("main").append(fm.box);}
 panel.classList.remove("sx-ai-on-page","sx-ai-on-list");
 el("pageHead").hidden=el("pageBody").hidden=true;el("pageHead").replaceChildren();el("pageBody").replaceChildren();
}
function enterPage(next){
 leavePage();page=next;
 panel.classList.add("sx-ai-on-page");panel.classList.toggle("sx-ai-on-list",next.kind==="closed");
 el("pageHead").hidden=el("pageBody").hidden=false;
 panel.querySelector(".sx-ai-conversation").scrollTop=0;
 el("newProjectLabel").hidden=true;showChats(false);
}
/** Tabs with panels made once and kept while the page is open: what is typed in one is there after a look at another. */
function tabs(label,items,active,onshow){
 const head=h("div",{className:"sx-ai-tabs","aria-label":label}),bodies=h("div",{});head.setAttribute("role","tablist");
 const show=(key,focus)=>{
  for(const b of head.children){const on=b.dataset.tab===key;b.setAttribute("aria-selected",String(on));b.tabIndex=on?0:-1;if(on && focus)b.focus();}
  for(const item of items){
   if(item.key===key && !item.panel){item.panel=h("div",{className:"sx-ai-tabpanel",id:"sx-ai-tab-"+key,"aria-labelledby":"sx-ai-tabhead-"+key});item.panel.setAttribute("role","tabpanel");bodies.append(item.panel);item.fill(item.panel);}
   if(item.panel)item.panel.hidden=item.key!==key;
  }
  onshow?.(key);
 };
 for(const item of items){
  const b=h("button",{type:"button",id:"sx-ai-tabhead-"+item.key,textContent:item.label,"aria-controls":"sx-ai-tab-"+item.key,onclick:()=>show(item.key)});
  b.dataset.tab=item.key;b.setAttribute("role","tab");head.append(b);
 }
 head.onkeydown=e=>{
  const step={ArrowRight:1,ArrowLeft:-1}[e.key];if(!step)return;
  e.preventDefault();const keys=items.map(i=>i.key),at=keys.indexOf(document.activeElement.dataset.tab);
  show(keys[(at+step+keys.length)%keys.length],true);
 };
 show(items.some(i=>i.key===active)?active:items[0].key);
 return {nodes:[head,bodies],show};
}
function openProject(id,tab="chats"){
 return action(async()=>{
  const [data,blank]=await Promise.all([projects("get",{id}),blankChat(id)]);draftRecord=null;
  stopPolling();render(blank,true);
  enterPage({kind:"project",...data,tab});
  drawProject();refreshSidebar();
  el("pageHead").querySelector("h2").focus({preventScroll:true});
 });
}
/** The project after a change made here: its name is on the page, over the chat and in the column. */
function projectChanged(project){
 if(current?.project?.id===project.id){current.project={...current.project,...project};renderProject();}
 if(page?.project?.id===project.id){Object.assign(page.project,project);drawProjectHead();}
}
/** The state has changed (archive, trash, back): everything on the page is another. */
async function projectReopened(id){
 if(page?.project?.id===id)await openProject(id,page.tab);
 else{if(chatId && current?.project?.id===id)await refreshChat();await listsChanged();}
}
const PROJECT_STATES={archived:"В архиве",deleted:"В корзине"};
function drawProjectHead(){
 const p=page.project;
 const title=h("h2",{textContent:p.name});title.tabIndex=-1;
 el("pageHead").replaceChildren(...[
  h("p",{className:"sx-ai-page-kind"},fmSvg(fmIcons.dir),"Проект",PROJECT_STATES[p.state] && h("span",{className:"sx-ai-fm-badge",textContent:PROJECT_STATES[p.state]})),
  title,p.description && h("p",{className:"sx-ai-page-about",textContent:p.description}),
  siteLine(p.target),p.links.length>0 && chips(p.links,()=>openProject(p.id,"links")),
 ].filter(Boolean));
}
function drawProject(){
 const p=page.project,own=page;
 drawProjectHead();
 const items=[{key:"chats",label:"Чаты",fill:projectChats}];
 if(p.state!=="deleted")items.push(
  {key:"files",label:"Файлы",fill:box=>fmMount(box)},
  {key:"memory",label:"Память и навыки",fill:projectMemory},
  {key:"members",label:"Участники",fill:projectMembers});
 // Links to records of the CRM: only for those who may use some of them (the service gives no kinds and no links to the rest).
 if((p.linkKinds.length || p.links.length) && p.state!=="deleted")items.push({key:"links",label:"Связи",fill:projectLinks});
 // The site of a project is a matter of every member with the right to the site, the rest of the settings — of who manages it.
 if(p.state!=="deleted" && (p.canManage || (p.canEdit && (p.targetKinds.length || p.target?.canRemove))))items.push({key:"settings",label:"Настройки",fill:p.canManage?projectSettings:projectSite});
 el("pageBody").replaceChildren(...tabs("Разделы проекта",items,page.tab,key=>{own.tab=key;}).nodes);
}
function projectChats(box){
 const own=page,list=h("div",{className:"sx-ai-page-list"});
 const draw=()=>{
  const back=keepFocus();
  list.replaceChildren(...own.chats.map(c=>chatRow(c,{date:true,scope:"page"})));
  if(own.more)list.append(textButton("Показать ещё","page:more",async()=>{
   try{const d=await projects("chats",{id:own.project.id,offset:own.chats.length});own.chats.push(...d.chats);own.more=d.more;own.total=d.total;draw();}catch(e){say(e.message);}
  }));
  if(!own.chats.length)list.append(note(own.project.state==="active"?"Ваших чатов здесь пока нет. Напишите первое сообщение в поле выше.":"Ваших чатов в этом проекте нет.","sx-ai-list-note"));
  back();
 };
 own.reload=async()=>{
  const shown=Math.max(own.chats.length,1);let chats=[],d;
  try{do{d=await projects("chats",{id:own.project.id,offset:chats.length});chats=chats.concat(d.chats);}while(d.more && chats.length<shown);}catch{return;}
  if(page!==own)return;
  Object.assign(own,{chats,more:d.more,total:d.total});draw();
 };
 box.append(note("Здесь только ваши чаты. Переписку других участников не видит никто, даже администратор."),list);draw();
 if(own.stale)own.reload();
}
// Память проекта: правила и навыки, их правят все участники.
async function projectMemory(box){
 const id=page.project.id;
 box.replaceChildren(note("Загружаю…"));
 let d;
 try{d=await ask("api",{op:"settings",project:id});}
 catch(e){box.replaceChildren(note(e.message),button("Повторить",()=>projectMemory(box)));return;}
 const rules=h("textarea",{className:"form-control",maxLength:12000,rows:8,value:d.instructions,readOnly:!d.canEdit});
 const skills=h("textarea",{className:"form-control",maxLength:12000,rows:8,value:d.skills,readOnly:!d.canEdit,placeholder:"## Название навыка\nКогда и как его применять"});
 let revision=d.revision;
 const fields=[field("Особенности проекта",rules,"Что помощник должен знать и соблюдать в каждом чате проекта."),field("Навыки проекта",skills,"Каждый навык начинается строкой «## Название», ниже — когда и как его применять.")];
 const shared=h("details",{},h("summary",{textContent:"Общие правила и навыки SkeekS"}),h("pre",{textContent:[d.globalRules,...d.globalSkills].join("\n")}));
 box.replaceChildren(d.canEdit?form(fields,"Сохранить",async()=>{
  revision=(await ask("api",{op:"settings"},{project:id,revision,instructions:rules.value,skills:skills.value})).revision;
  return "Сохранено.";
 }):h("div",{className:"sx-ai-form"},...fields),shared);
}
function projectMembers(box){
 const own=page,p=own.project,me=p.members.find(m=>m.me)?.id;
 const status=h("p",{className:"sx-ai-form-error"});status.setAttribute("role","alert");
 const change=async(op,body)=>{
  status.textContent="";
  try{return await projectsPost(op,{id:p.id,...body});}catch(e){status.textContent=e.message;return null;}
 };
 const list=h("div",{className:"sx-ai-page-list"});
 const draw=()=>{
  list.replaceChildren(...p.members.map(m=>{
   const row=h("div",{className:"sx-ai-chat-row sx-ai-member"},h("span",{className:"sx-ai-member-name",textContent:m.name+(m.id===me?" (вы)":"")}),
    h("span",{className:"sx-ai-note",textContent:[m.role==="owner"?"Автор":"Участник",m.active?"":"нет доступа к SkeekS AI"].filter(Boolean).join(" · ")}));
   const canRemove=m.role!=="owner" && (p.canManage || m.id===me),canOwn=p.role==="admin"||p.isAdmin;
   if(p.state==="active" && (canRemove || (canOwn && m.role!=="owner" && m.active)))row.append(moreButton("Действия с участником «"+m.name+"»","member:"+m.id,owner=>{
    const fill=popMenu(owner,row);
    const leave=m.id===me && !p.canManage;
    const main=()=>fill(...[
     canOwn && m.role!=="owner" && m.active && menuItem("Сделать автором",()=>fill(h("p",{textContent:"Передать проект? "+m.name+" станет автором, прежний автор останется участником."}),
      menuItem("Передать",async()=>{closeMenu();const d=await change("update",{owner:m.id});if(d)await openProject(p.id,"members");}),menuItem("Отмена",main))),
     canRemove && menuItem(leave?"Выйти из проекта":"Убрать из проекта",()=>fill(
      h("p",{textContent:leave?"Выйти из проекта? Ваши чаты останутся, но их файлы и новые поручения будут закрыты.":"Убрать из проекта? Чаты человека останутся у него, но их файлы и новые поручения будут закрыты."}),
      menuItem(leave?"Выйти":"Убрать",async()=>{
       closeMenu();const d=await change("removeMember",{user:m.id});if(!d)return;
       if(leave){await newChat();say("Вы вышли из проекта «"+p.name+"».");refreshSidebar();}
       else{p.members=d.members;draw();find();}
      },true),menuItem("Отмена",main)),true),
    ].filter(Boolean));
    main();
   }));
   return row;
  }));
 };
 draw();
 box.append(note("Участники видят файлы и память проекта и могут их менять. Чаты у каждого свои."),list,status);
 let find=()=>{};
 if(!p.canManage || p.state!=="active")return;
 const search=h("input",{className:"form-control",type:"search",placeholder:"Имя сотрудника","aria-label":"Кого добавить"}),found=h("div",{className:"sx-ai-move-list"});
 let version=0,timer;
 find=async()=>{
  const mine=++version;
  try{
   const {people}=await projects("candidates",{id:p.id,q:search.value.trim()});
   if(mine!==version)return;
   found.replaceChildren(...people.map(u=>h("button",{type:"button",className:"sx-ai-choice",onclick:async()=>{
    const d=await change("addMember",{user:u.id});if(!d)return;
    p.members=d.members;search.value="";draw();await find();search.focus();
   }},fmSvg(fmIcons.plus),h("span",{textContent:u.name}))));
   if(!people.length)found.append(note(search.value.trim()?"Никого не нашли. Добавить можно только сотрудника с доступом к SkeekS AI.":"Все сотрудники с доступом к SkeekS AI уже в проекте."));
  }catch(e){if(mine===version)found.replaceChildren(note(e.message));}
 };
 search.oninput=()=>{clearTimeout(timer);timer=setTimeout(find,200);};
 box.append(h("div",{className:"sx-ai-form"},h("strong",{textContent:"Добавить участника"}),search,found));
 find();
}
function projectLinks(box){
 const p=page.project,status=h("p",{className:"sx-ai-form-error"}),list=h("div",{className:"sx-ai-page-list"});status.setAttribute("role","alert");
 const change=async(op,body)=>{
  status.textContent="";
  try{const {links}=await projectsPost(op,{id:p.id,...body});projectChanged({id:p.id,links});draw();return true;}catch(e){status.textContent=e.message;return false;}
 };
 const draw=()=>{
  const back=keepFocus();
  list.replaceChildren(...p.links.map(l=>{
   const row=h("div",{className:"sx-ai-chat-row sx-ai-member"},l.closed?h("span",{className:"sx-ai-member-name sx-ai-note",textContent:"Связь недоступна"})
    :h("a",{className:"sx-ai-member-name",href:l.url,target:"_blank",rel:"noopener",textContent:l.name}),h("span",{className:"sx-ai-note",textContent:l.closed?"запись удалена или закрыта для вас":l.title+" №"+l.record}));
   if(p.state==="active" && l.canRemove){
    const off=h("button",{type:"button",className:"sx-ai-iconbtn",title:"Снять связь","aria-label":l.closed?"Снять недоступную связь":"Снять связь: "+l.title+" «"+l.name+"»"},fmSvg(fmIcons.close));
    off.dataset.key="link:"+l.id;off.onclick=async()=>{off.disabled=true;if(!await change("unlink",{link:l.id}))off.disabled=false;else find();};row.append(off);
   }
   return row;
  }));
  if(!p.links.length)list.append(note("Связей пока нет.","sx-ai-list-note"));
  back();
 };
 let find=()=>{};
 box.append(note("Связь подсказывает помощнику, о ком и о чём этот проект, и показывает проект в карточке записи. Доступа к записи она не даёт и на расход не влияет."),list,status);
 draw();
 if(p.state!=="active" || !p.linkKinds.length)return;
 const kind=h("select",{className:"form-control","aria-label":"Вид записи"},...p.linkKinds.map(k=>new Option(k.title,k.code)));
 const search=h("input",{className:"form-control",type:"search",placeholder:"Название или номер","aria-label":"Какую запись связать"}),found=h("div",{className:"sx-ai-move-list"});
 let version=0,timer;
 find=async()=>{
  const mine=++version;
  try{
   const {records}=await projects("records",{kind:kind.value,q:search.value.trim()});
   if(mine!==version)return;
   const free=records.filter(r=>!p.links.some(l=>!l.closed && l.kind+":"+l.record===r.record));
   found.replaceChildren(...free.map(r=>h("button",{type:"button",className:"sx-ai-choice",onclick:async()=>{if(await change("link",{record:r.record})){search.value="";await find();search.focus();}}},
    fmSvg(fmIcons.plus),h("span",{textContent:r.name}),!r.name.endsWith("№"+r.id) && h("span",{className:"sx-ai-note",textContent:"№"+r.id}))));
   if(!free.length)found.append(note(records.length?"Найденные записи уже связаны.":"Ничего не нашли среди доступных вам записей."));
  }catch(e){if(mine===version)found.replaceChildren(note(e.message));}
 };
 search.oninput=()=>{clearTimeout(timer);timer=setTimeout(find,250);};kind.onchange=find;
 box.append(h("div",{className:"sx-ai-form"},h("strong",{textContent:"Добавить связь"}),h("div",{className:"sx-ai-link-find"},kind,search),found));
 find();
}
/** «Сайт проекта» in the settings: attach one of the sites open to the employee, or take the site away. */
function projectSite(box){
 const p=page.project,part=h("section",{className:"sx-ai-form"});
 const change=async record=>{const {target}=await projectsPost("target",{id:p.id,record});projectChanged({id:p.id,target});draw();};
 const draw=()=>{
  const status=h("p",{className:"sx-ai-form-error"});status.setAttribute("role","alert");
  part.replaceChildren(h("strong",{textContent:"Сайт проекта"}));
  if(p.target){
   part.append(siteLine(p.target),note("Помощник читает страницы сайта и готовит изменения"+(current?.approval?". Как их подтверждать, выбирается в каждом чате.":", записывает их только после подтверждения.")));
   if(p.target.canRemove && p.state==="active")part.append(h("div",{className:"sx-ai-actions"},button("Снять сайт…",()=>{
    const box=dialog("Снять сайт с проекта?",form([h("p",{textContent:"Помощник больше не сможет работать с сайтом"+(p.target.name?" «"+p.target.name+"»":"")+" в этом проекте, а ждущие подтверждения действия на нём не выполнятся."}),
     h("p",{textContent:"Сам сайт, проект, чаты и файлы останутся. Сайт можно подключить снова или к другому проекту."})],"Снять сайт",async()=>{await change(null);box.close();say("Сайт снят с проекта.");},button("Отмена",()=>box.close())));
    box.querySelector("form").submitButton.focus();
   })));
   return;
  }
  if(p.state!=="active" || !p.targetKinds.length){part.append(note("Сайта у проекта нет."));return;}
  const search=h("input",{className:"form-control",type:"search",placeholder:"Адрес или номер сайта","aria-label":"Какой сайт подключить"}),found=h("div",{className:"sx-ai-move-list"});
  let version=0,timer;
  const find=async()=>{
   const mine=++version;
   try{
    const {sites}=await projects("sites",{q:search.value.trim()});
    if(mine!==version)return;
    found.replaceChildren(...sites.map(s=>h("button",{type:"button",className:"sx-ai-choice",onclick:async()=>{
     status.textContent="";for(const b of found.children)b.disabled=true;
     try{await change(s.record);say("Сайт «"+s.name+"» подключён к проекту.");}catch(e){status.textContent=e.message;find();}
    }},fmSvg(fmIcons.plus),h("span",{textContent:s.name}),h("span",{className:"sx-ai-note",textContent:s.title+" №"+s.id}))));
    if(!sites.length)found.append(note(search.value.trim()?"Среди доступных вам сайтов без проекта такого нет.":"Доступных вам сайтов без проекта нет."));
   }catch(e){if(mine===version)found.replaceChildren(note(e.message));}
  };
  search.oninput=()=>{clearTimeout(timer);timer=setTimeout(find,250);};
  part.append(note("Подключите быстрый сайт, и помощник сможет читать его страницы и готовить изменения. С сайтом работают только участники, у которых есть право на него в CRM."),search,found,status);
  find();
 };
 draw();box.append(part);
}
function projectSettings(box){
 const p=page.project,active=p.state==="active";
 const name=nameInput(p.name),description=descriptionInput(p.description);
 const minutes=h("select",{className:"form-control"},...[...new Set([30,60,90,120,p.runMinutes])].sort((a,b)=>a-b).map(m=>new Option(m+" минут",m)));minutes.value=p.runMinutes;
 const payer=h("select",{className:"form-control",disabled:true}),payerField=field("Кто платит юнитами",payer);payerField.hidden=true;
 const was=p.account?.id??null;
 const settings=form([field("Название",name),field("Описание",description,"Помощник учитывает его во всех чатах проекта."),
  field("Срок поручения",minutes,"Дольше этого времени одно поручение не выполняется."),payerField],"Сохранить",async()=>{
  // Only what was changed: a field left alone asks for no right.
  const change={id:p.id};
  if(name.value.trim()!==p.name)change.name=name.value;
  if(description.value.trim()!==p.description)change.description=description.value;
  if(Number(minutes.value)!==p.runMinutes)change.runMinutes=Number(minutes.value);
  if(!payer.disabled && (Number(payer.value)||null)!==(p.account?.id??null))change.account=Number(payer.value)||null;
  projectChanged((await projectsPost("update",change)).project);
  refreshSidebar();
  return "Сохранено.";
 });
 // The services that can pay: only here, only with the account of units switched on.
 projects("payers").then(({payers})=>{
  if(!payers.length && !was)return;
  payer.replaceChildren(new Option("Услуга установки — по умолчанию",""),...payers.map(a=>new Option(a.name,a.id)));
  if(was && !payers.some(a=>a.id===was))payer.append(new Option(p.account.name||"Другая услуга, вам она не видна",was));
  payer.value=was??"";
  payer.disabled=!payers.length || (was!==null && !payers.some(a=>a.id===was) && !p.isAdmin);
  payerField.hidden=false;
 }).catch(()=>{});
 box.append(settings);
 if(p.target || p.targetKinds.length)projectSite(box);
 box.append(
  h("section",{className:"sx-ai-form"},h("strong",{textContent:active?"Архив":"Проект в архиве"}),
   note(active?"Проект уйдёт из списка. Участники смогут его читать, но не менять. Вернуть проект можно в любой момент.":"Проект открыт только для чтения."),
   h("div",{className:"sx-ai-actions"},active?button("Убрать в архив",()=>archiveProject(p.id)):button("Вернуть из архива",()=>unarchiveProject(p.id)))),
  h("section",{className:"sx-ai-form"},h("strong",{textContent:"Удаление"}),
   note("Проект и его файлы уйдут в корзину на 30 дней, за это время их можно вернуть. Чаты останутся историей работ, их можно найти поиском."),
   h("div",{className:"sx-ai-actions"},h("button",{type:"button",className:"sx-button sx-button--secondary sx-ai-fm-danger",textContent:"Удалить проект…",onclick:()=>removeProject(p)}))));
}
const projectName=id=>sidebar.projects.find(p=>p.id===id)?.name||(page?.project?.id===id?page.project.name:current?.project?.id===id?current.project.name:"");
async function archiveProject(id){
 const name=projectName(id);
 try{await projectsPost("archive",{id});say("Проект «"+name+"» убран в архив.");await projectReopened(id);}catch(e){say(e.message);}
}
async function unarchiveProject(id){
 try{const {project}=await projectsPost("unarchive",{id});say("Проект «"+project.name+"» снова в работе.");await projectReopened(id);}catch(e){say(e.message);}
}
async function restoreProject(id){
 try{const {project}=await projectsPost("restore",{id});say("Проект «"+project.name+"» возвращён из корзины.");await projectReopened(id);}catch(e){say(e.message);}
}
function removeProject(p){
 const typed=nameInput();
 const box=dialog("Удалить проект?",form([
  h("p",{textContent:"Проект «"+p.name+"», его файлы, черновики чатов и вложения уйдут в корзину. Вернуть их можно 30 дней, потом они удаляются окончательно."}),
  h("p",{textContent:"Переписка сохранится у каждого участника, но новые поручения в этих чатах выполняться не будут."}),
  field("Чтобы подтвердить, введите название проекта",typed)],"Удалить в корзину",async()=>{
  await projectsPost("delete",{id:p.id,confirm:typed.value});
  box.close();say("Проект «"+p.name+"» в корзине.");await openClosed("deleted");
 },button("Отмена",()=>box.close())));
 const go=box.querySelector("form").submitButton;go.classList.add("sx-ai-fm-danger");go.disabled=true;
 typed.oninput=()=>{go.disabled=typed.value.trim().toLowerCase()!==p.name.trim().toLowerCase();};
 typed.focus();
}
/** The archive and the trash of projects: where they are and how they come back. */
function openClosed(tab){
 return action(async()=>{
  const blank=await blankChat(null);
  stopPolling();render(blank,true);
  enterPage({kind:"closed",tab});
  const own=page,title=h("h2",{textContent:"Архив и корзина проектов"});title.tabIndex=-1;
  el("pageHead").replaceChildren(title);
  const fill=(state,empty,meta,back)=>async box=>{
   box.replaceChildren(note("Загружаю…"));
   try{
    const d=await projects("list",{state});
    if(page!==own)return;
    box.replaceChildren(...(d.projects.length?[h("div",{className:"sx-ai-page-list"},...d.projects.map(p=>{
     const name=h("button",{type:"button",className:"sx-ai-project-name",title:p.name,onclick:()=>openProject(p.id)},fmSvg(fmIcons.dir),h("span",{className:"sx-ai-chat-title",textContent:p.name}),
      h("span",{className:"sx-ai-chat-where",textContent:meta(p)}));
     return h("div",{className:"sx-ai-chat-row sx-ai-project-row"},name,p.canManage && h("button",{type:"button",className:"sx-ai-iconbtn",onclick:async e=>{
      e.currentTarget.disabled=true;await back(p.id);refill();
     }},fmSvg(fmIcons.undo),h("span",{textContent:"Вернуть","aria-hidden":"true"}),h("span",{className:"sx-ai-visually-hidden",textContent:"Вернуть проект «"+p.name+"»"})));
    }))]:[note(empty,"sx-ai-list-note")]));
   }catch(e){box.replaceChildren(note(e.message));}
  };
  const chats=p=>p.chats?" · ваших чатов: "+p.chats:"";
  const items=[
   {key:"archived",label:"Архив",fill:fill("archived","В архиве пусто. Убрать проект в архив можно в его меню «⋯» или в настройках.",p=>(p.stateAt?"в архиве с "+fmDay(p.stateAt):"в архиве")+chats(p),unarchiveProject)},
   {key:"deleted",label:"Корзина",fill:fill("deleted","Корзина пуста. Удалённые проекты лежат здесь 30 дней.",p=>(p.until?"вернуть можно до "+fmDay(p.until):"файлов в проекте не было")+chats(p),restoreProject)},
  ];
  const refill=()=>{for(const i of items)if(i.panel)i.fill(i.panel);};
  el("pageBody").replaceChildren(...tabs("Архив и корзина",items,tab,key=>{own.tab=key;}).nodes);
  refreshSidebar();title.focus({preventScroll:true});
 });
}

// ---------- the project of the open chat ----------
/** Why nothing can be done in this chat or project now, and what helps; null — it is open. */
function closure(data){
 const p=data.project;
 if(data.projectNotice)return {text:data.projectNotice};
 if(data.workspace?.removed)return {text:removedText(data.workspace.removed)};
 if(data.moving)return {text:"Чат переносится "+(data.movingTo?.name?"в проект «"+data.movingTo.name+"»":"из проекта")+", но перенос ещё не закончен. Он завершится сам, как только ответит исполнитель; пока файлы и новые поручения этого чата недоступны.",
  label:"Повторить перенос",fn:async()=>{const {moved}=await ask("sidebar",{},{id:chatId,project:data.movingTo?.id??null});await open({chat:chatId});if(moved.message)throw Error(moved.message);}};
 if(p?.state==="archived")return {text:"Проект «"+p.name+"» в архиве: его можно читать, но не менять.",label:p.canManage?"Вернуть из архива":null,fn:()=>projectsPost("unarchive",{id:p.id}).then(()=>true)};
 if(p?.state==="deleted")return {text:"Проект «"+p.name+"» в корзине"+(p.until?", вернуть его можно до "+fmDay(p.until):"")+". Новые поручения в нём не выполняются.",label:p.canManage?"Вернуть из корзины":null,fn:()=>projectsPost("restore",{id:p.id}).then(()=>true)};
 return null;
}
let shut=null;
/** What depends on the project of the chat: its name over the conversation, the rows of the side panel, a closed chat. */
function renderProject(){
 const data=current,p=data.project,chat=data.chatId;
 el("crumb").hidden=!p;el("crumbProject").textContent=p?.name||"";
 // Links of the project and, first, the record of the card the chat was opened from.
 const links=[...(data.record?[{...data.record,own:true}]:[]),...(p?.links||[])];
 el("links").hidden=!links.length;el("links").replaceChildren(...chips(links,p?()=>openProject(p.id,"links"):null).childNodes);
 el("site").hidden=!p?.target;el("site").replaceChildren(...[siteLine(p?.target)].filter(Boolean));
 el("folder").hidden=el("memory").hidden=!p || p.state==="deleted";
 // Without a project a chat has only files of its own; they appear with its first run.
 el("chatFiles").hidden=!!p || !chat || data.workspace?.changed===null || !data.workspace?.canRead;
 shut=closure(data);
 el("moveChat").hidden=!!p || !chat || !!shut;
 el("closed").querySelector(".sx-ai-wsbar-text").textContent=shut?.text||"";
 el("closedAction").hidden=!shut?.label;el("closedAction").querySelector("span").textContent=shut?.label||"";
 fillProjects();
}
el("closedAction").onclick=()=>{
 const own=shut,id=current?.project?.id;
 action(async()=>{if(await own.fn()===true)setTimeout(()=>projectReopened(id),0);});
};
el("crumbProject").onclick=()=>openProject(current.project.id);
el("memory").onclick=()=>openProject(current.project.id,"memory");
el("chatFiles").onclick=()=>fmShow("draft");
el("moveChat").onclick=()=>moveDialog({id:chatId,title:current.title,project:null});
/** A link in an answer is live only on this CRM and on the project's own site, as the service names it: an answer may quote anything. */
function linkOrigins(){
  const site=current?.project?.target?.url,list=[location.origin];
  try{if(site)list.push(new URL(site).origin);}catch{}
  return list;
}
function appendLinks(target,value){
  let cursor=0;const origins=linkOrigins();
  for(const match of value.matchAll(/\[([^\]\n]+)\]\(((?:https?:\/\/|\/(?!\/))[^\s"<>)]*)\)|(?<![\w/:])(?:\*\*)?((?:https?:\/\/|\/(?!\/))[\w%~?&=#./-]+)(?:\*\*)?/g)){
    const href=match[2] || match[3];
    let url;
    try{url=new URL(href,location.origin);}catch{continue;}
    if(!origins.includes(url.origin))continue;
    target.append(document.createTextNode(value.slice(cursor,match.index)));
    const link=document.createElement("a");
    link.href=url.href;link.textContent=match[1] || href;link.target="_blank";link.rel="noopener";
    target.append(link);cursor=match.index+match[0].length;
  }
  target.append(document.createTextNode(value.slice(cursor)));
}
// Steps of the active run inside the conversation, like a desktop agent: the current
// step spins, finished steps get a check mark. Finished runs keep a collapsed list.
const stepTypes=new Set(["queued","started","thinking","tool","step","cancel","steer"]);
const stepText={queued:"В очереди",started:"Начинаю работу"};
let live=null;
function liveList(){
 if(live && live.isConnected)return live;
 live=document.createElement("ol");live.className="sx-ai-steps sx-ai-steps--live";live.setAttribute("aria-label","Ход работы");
 // «Вернуть как было» goes on under the answer it belongs to.
 (run?.kind==="revert" && el("messages").querySelector('.sx-ai-done[data-message="'+Number(run.message)+'"]') || el("messages")).append(live);
 return live;
}
function renderActivity(events,reset){
 if(reset){live?.remove();live=null;}
 if(!active(run))return;
 const list=liveList();
 for(const e of events){
  if(!stepTypes.has(e.type))continue;
  const text=stepText[e.type]||e.text;
  const last=list.lastElementChild;
  if(last && last.textContent===text)continue;
  last?.classList.replace("is-running","is-done");
  const li=document.createElement("li");li.className="is-running";li.textContent=text;list.append(li);
 }
 if(!list.childElementCount){const li=document.createElement("li");li.className="is-running";li.textContent="В очереди";list.append(li);}
 const scroll=el("scroll");
 if(scroll.scrollHeight-scroll.scrollTop-scroll.clientHeight<120)scroll.scrollTop=scroll.scrollHeight;
}
// Numbers for people: 18,2 тыс. токенов, 42 с, ~$0,03.
const fmt={
 // Units of the SkeekS AI account: the same short numbers as tokens, a debt with a minus.
 units:n=>(n<0?"−":"")+fmt.tokens(Math.abs(n))+" юнитов",
 tokens:n=>n>=1e6?(n/1e6).toLocaleString("ru-RU",{maximumFractionDigits:1})+" млн":n>=1e3?(n/1e3).toLocaleString("ru-RU",{maximumFractionDigits:1})+" тыс.":String(n),
 seconds:s=>s>=3600?Math.floor(s/3600)+" ч "+Math.round(s%3600/60)+" мин":s>=60?Math.floor(s/60)+" мин "+(s%60)+" с":s+" с",
 usd:v=>v===null||v===undefined?"":"~$"+Number(v).toLocaleString("ru-RU",{minimumFractionDigits:2,maximumFractionDigits:v<1?4:2}),
};
// Units of an answer (the account is on): «≈» and why when counted by time; a run of a model without a rate — said so.
function unitsText(stat){
 if(!stat || stat.units===undefined)return "";
 if(!stat.units)return stat.unitsUnknown?"юниты не посчитаны: для модели не задан расход":"";
 return (stat.unitsEstimated?"≈ ":"")+fmt.units(stat.units)+(stat.unitsEstimated?" (движок не сообщил расход, оценка по времени)":"")+(stat.unitsUnknown?" (часть поручений без расхода в юнитах)":"");
}
function runCost(stat){
 return Object.assign(document.createElement("p"),{className:"sx-ai-note sx-ai-run-cost",
  textContent:[stat.seconds?fmt.seconds(stat.seconds):"",unitsText(stat),stat.tokens?fmt.tokens(stat.tokens)+" токенов"+(stat.cached?" (из кеша "+fmt.tokens(stat.cached)+")":""):"",fmt.usd(stat.cost)].filter(Boolean).join(" · ")});
}
function doneSteps(texts,stat){
 const box=document.createElement("details");box.className="sx-ai-steps-done";
 const summary=document.createElement("summary");
 // Tokens and the price come only to those who may see them (the service decides, ChatApi::showTokens).
 summary.textContent=["Ход работы · шагов: "+texts.length,...(stat?[stat.seconds?fmt.seconds(stat.seconds):"",unitsText(stat),stat.tokens?fmt.tokens(stat.tokens)+" токенов"+(stat.cached?" (из кеша "+fmt.tokens(stat.cached)+")":""):"",fmt.usd(stat.cost)]:[])].filter(Boolean).join(" · ");
 if(stat?.model)summary.title="Модель: "+stat.model;
 const list=document.createElement("ol");list.className="sx-ai-steps";
 for(const t of texts){const li=document.createElement("li");li.className="is-done";li.textContent=t;list.append(li);}
 box.append(summary,list);
 return box;
}
// The pending action in plain words; technical arguments stay under a toggle.
const actionVerbs=[[/_create$/,"Создать"],[/_update$/,"Изменить"],[/_send$/,"Отправить"],[/_transfer$/,"Передать"],[/_add$/,"Добавить"],[/_remove$/,"Убрать"],[/_action$/,"Выполнить действие"]];
const actionNouns=[["cms_site_phone","телефон сайта"],["cms_site_email","почту сайта"],["cms_site_address","адрес сайта"],["cms_site_social","ссылку на соцсеть сайта"],
 ["cms_theme","оформление сайта"],["cms_storage_file","файл сайта"],["cms_ai_site_drafts","черновики страниц сайта"],["cms_ai_task","задачу"],["page_css","оформление страницы"],
 ["cms_comm_chat_reply","ответ в чат"],["cms_comm_draft","черновик письма"],["cms_comm_campaign","рассылку"],["cms_content_element","публикацию"],
 ["cms_tree","раздел сайта"],["cms_task","задачу"],["cms_company","компанию"],["cms_lead","сделку"],["cms_deal","услугу"],["cms_project","проект"],["cms_proposal","предложение"]];
const argLabels={name:"Название",title:"Название",description:"Описание",cms_company_id:"Компания №",company_id:"Компания №",executor_id:"Исполнитель №",
 cms_project_id:"Проект №",cms_deal_id:"Услуга №",service_id:"Услуга №",cms_lead_id:"Сделка №",plan_start_at:"Начало",plan_end_at:"Срок",status:"Статус",
 text:"Текст",subject:"Тема",id:"Запись №",pid:"Родительский раздел №",parent_id:"Родительский раздел №",code:"Адрес",css:"CSS",path:"Файл",tree_id:"Раздел №",value:"Значение",
 description_short:"Краткое описание",description_full:"Полное описание",price:"Цена",active:"Активна",publish:"Опубликовать",is_index:"Показывать поисковикам",view_file:"Шаблон страницы",redirect_tree_id:"Переход на раздел №",tree_type_id:"Вид раздела №"};
function describePending(p){
 // A file of the draft for the site: what goes where, in words; the file itself is attached to the answer above.
 if(p.tool==="site_publish"){
  const a=p.args,page=a.tree_id||a.parent_id;
  return {title:page?"Отправить страницу":"Отправить файл",rows:[["Файл",(a.file||a.path)+" · "+fmSize(a.size)+(a.width?" · "+a.width+"×"+a.height:"")],
   ["Куда",a.tree_id?"Раздел №"+a.tree_id+", его содержимое будет заменено":a.parent_id?"Новый раздел «"+a.name+"» внутри раздела №"+a.parent_id+(a.publish?", сразу опубликован":", черновик"):"Хранилище файлов сайта"]]};
 }
 const verb=actionVerbs.find(([re])=>re.test(p.tool))?.[1]||"Выполнить";
 const noun=actionNouns.find(([prefix])=>p.tool.startsWith(prefix))?.[1]||(p.target?.kind==="site"?"действие":"действие в CRM");
 const rows=[];
 const add=(key,value)=>{
  if(key==="request_key" || value===null || value===undefined || value==="")return;
  if(typeof value==="object" && !Array.isArray(value)){for(const [k,v] of Object.entries(value))add(k,v);return;}
  const shown=typeof value==="boolean"?(value?"да":"нет"):Array.isArray(value)?value.map(v=>typeof v==="object"?JSON.stringify(v):String(v)).join(", "):String(value);
  rows.push([argLabels[key]||key,shown.length>300?shown.slice(0,300)+"…":shown]);
 };
 for(const [k,v] of Object.entries(p.args||{}))add(k,v);
 return {title:verb+" "+noun,rows};
}
const previewBox=document.getElementById("sx-ai-preview");
function renderPending(){
 const box=previewBox;box.hidden=!pending;
 if(!pending)return;
 const {title,rows}=describePending(pending);
 const site=pending.target?.kind==="site";
 box.querySelector("strong").textContent=site?"Действие на сайте «"+pending.target.name+"»":"Действие в CRM";
 rows.unshift(["Что сделать",title],...(pending.reason?[["Почему спрашиваю",pending.reason]]:[]));
 const list=document.createElement("dl");list.className="sx-ai-pending-fields";
 for(const [k,v] of rows){const dt=document.createElement("dt"),dd=document.createElement("dd");dt.textContent=k;dd.textContent=v;list.append(dt,dd);}
 const tech=document.createElement("details"),summary=document.createElement("summary"),pre=document.createElement("pre");
 summary.textContent="Технические подробности";pre.textContent=pending.tool+"\n"+JSON.stringify(pending.args,null,2);tech.append(summary,pre);
 box.querySelector(".sx-ai-pending-body").replaceChildren(list,tech);
 el("messages").append(box);
}
function renderRun(){
 const working=active(run);
 const step=live?.lastElementChild?.textContent;
 el("job").textContent=pending?"Требуется ваше подтверждение":working?(run.cancelRequested?"Останавливаю…":step||"Работаю…"):"";
 el("job").classList.toggle("sx-ai-working",working);
 el("send").hidden=working;
 // A closed chat or project: the reason instead of the field; a run going now can still be stopped.
 el("closed").hidden=!shut;
 panel.querySelector(".sx-ai-box").hidden=panel.querySelector(".sx-ai-box-meta").hidden=!!shut && !working;
 el("stop").hidden=!working;
 el("stop").disabled=!!run?.cancelRequested;
 // One thing at a time: the service refuses as well, with the reason.
 for(const undo of panel.querySelectorAll(".sx-ai-revert")){undo.disabled=working || !!pending;undo.title=working?"Можно будет, когда закончится поручение":pending?"Сначала подтвердите или отклоните действие":"";}
 const editor=panel.querySelector("[data-sx-rte-editor]");
 if(editor)editor.dataset.placeholder=working?"Следующее сообщение встанет в очередь…":page?.kind==="project"?"Новый чат в этом проекте…":"Напишите сообщение…";
 renderQueue();
}
// One queued message per chat, as in the desktop app: it is sent when the run of that chat ends — or, when another chat
// is open by then, as soon as the employee comes back. It never leaves for another chat.
const queue=new Map();
const setQueued=message=>{if(message)queue.set(chatId,message);else queue.delete(chatId);renderQueue();};
function renderQueue(){
 const queued=queue.get(chatId);
 el("queue").hidden=!queued;
 el("queueSend").hidden=!queued || !!queued.uploads.length || !active(run) || !!run?.cancelRequested;
 el("queueText").textContent=queued?(queued.message||"Прикреплённые файлы: "+queued.uploads.length):"";
}
function flushQueue(){
 const queued=queue.get(chatId);
 if(!queued || active(run) || pending || busy || shut)return;
 // Refused by the balance: the message stays queued with the reason, the employee removes it or waits.
 if(!current?.limitNotice && unitsRefusal()){el("status").textContent=el("limit").hidden?unitsRefusal():"";return;}
 setQueued(null);
 sendMessage(queued.message,queued.uploads,true);
}
// Send the queued message into the working run: the agent takes it into account at its next step.
el("queueSend").onclick=()=>{
 const queued=queue.get(chatId);
 if(!queued || !active(run))return;
 action(async()=>{
  try{await call("steer",{chatId,runId:run.id,message:queued.message});setQueued(null);await open({chat:chatId});}
  catch(e){renderQueue();throw e;}
 });
};
el("queueCancel").onclick=()=>{
 const queued=queue.get(chatId);
 if(!queued)return;
 const editor=panel.querySelector("[data-sx-rte-editor]");
 if(!editor.innerText.trim())editor.textContent=queued.message;
 setQueued(null);editor.focus();
};
// The answer appears progressively, keeping links and formatting.
function typeIn(node){
 if(document.hidden || matchMedia("(prefers-reduced-motion: reduce)").matches)return;
 const walker=document.createTreeWalker(node,NodeFilter.SHOW_TEXT),parts=[];
 while(walker.nextNode())parts.push([walker.currentNode,walker.currentNode.textContent]);
 const total=parts.reduce((n,[,t])=>n+t.length,0);
 if(!total)return;
 for(const [n] of parts)n.textContent="";
 node.classList.add("is-typing");
 const step=Math.max(2,Math.ceil(total/90));let shown=0;
 const tick=()=>{
  shown=Math.min(total,shown+step);let left=shown;
  for(const [n,t] of parts){const k=Math.min(t.length,Math.max(0,left));n.textContent=t.slice(0,k);left-=t.length;}
  if(shown<total && !document.hidden)setTimeout(tick,16);
  else{for(const [n,t] of parts)n.textContent=t;node.classList.remove("is-typing");}
 };
 setTimeout(tick,16);
}
let seenAnswer=0;
// Model choice next to the composer: the account's models of the chat engine plus the engine default.
function renderModels(engine,selected,effort){
 const list=(current?.models||{})[engine]||[];
 const picker=el("model");
 // A profile with a single model offers no choice: the default is that model.
 const single=list.length===1;
 picker.replaceChildren(...(single?[]:[new Option("Модель по умолчанию","")]),...list.map(m=>new Option(m.title,m.id)));
 picker.value=list.some(m=>m.id===selected)?selected:single?list[0].id:"";
 picker.disabled=single;
 el("modelLabel").hidden=!list.length;
 renderEfforts(engine,effort);
}
// Reasoning depth of the chosen model; "стандартно" keeps the executor default.
const effortTitles={low:"Низкая",medium:"Средняя",high:"Высокая",xhigh:"Очень высокая",max:"Максимальная"};
function renderEfforts(engine,selected){
 const model=el("model").value;
 const levels=model?(((current?.models||{})[engine]||[]).find(m=>m.id===model)?.efforts||[]):((current?.engineEfforts||{})[engine]||[]);
 const picker=el("effort");
 picker.replaceChildren(new Option("Рассуждения: стандартно",""),...levels.map(l=>new Option("Рассуждения: "+effortTitles[l].toLowerCase(),l)));
 picker.value=levels.includes(selected)?selected:"";
 el("effortLabel").hidden=!levels.length;
}
// How the changes of the chat are confirmed (data.approval of the service; null — nothing to choose). «Подтверждать за меня» is
// switched on after an explanation; the service checks everything again and may refuse. Off — always, a run going now included.
let draftApproval="ask";
const approvalMode=()=>chatId?current?.approval?.mode||"ask":draftApproval;
function renderApproval(){
 const a=current?.approval||null,auto=!!a && approvalMode()==="auto";
 if(!a)draftApproval="ask";
 el("approvalLabel").hidden=!a;el("approvalLabel").classList.toggle("is-on",auto);el("approval").value=auto?"auto":"ask";
 const line=el("approvalNote");line.hidden=!auto;line.classList.toggle("is-closed",!!(auto && a.closed));
 line.textContent=!auto?"":a.closed?"Сайт сейчас закрыт: "+a.closed+" Чтобы продолжить без него, включите «Спрашивать разрешение».":"Помощник сам меняет сайт"+(a.site?" «"+a.site.name+"»":"")+". CRM в этом режиме закрыта.";
}
function explainApproval(){
 const a=current.approval,item=(title,text)=>h("li",{},h("b",{textContent:title}),document.createTextNode(" "+text));
 const talked=current.history.some(e=>e.role==="assistant");
 const turnOn=button("Включить",async()=>{
  turnOn.disabled=true;error.textContent="";
  try{
   if(chatId)current.approval=(await call("approval",{chatId,mode:"auto"})).approval;else draftApproval="auto";
   renderApproval();box.close();
  }catch(e){error.textContent=e.message;turnOn.disabled=false;}
 },true);
 const error=h("p",{className:"sx-ai-form-error"});error.setAttribute("role","alert");
 const box=dialog("Подтверждать за меня",
  h("p",{},document.createTextNode("Помощник будет сам менять сайт "),h("a",{href:a.site.url,target:"_blank",rel:"noopener",textContent:a.site.name}),document.createTextNode(", не спрашивая о каждом изменении.")),
  h("ul",{className:"sx-ai-approval-list"},
   item("Сделает сам:","страницы и новости, их тексты и картинки, публикацию, цвета, шрифты, шапку и подвал."),
   item("Спросит:","перед сменой адреса страницы и её снятием с публикации, перед изменением контактов и когда в тексте есть чужой код."),
   item("CRM будет закрыта.","Клиентов, задачи и услуги помощник в этом режиме не увидит."),
   talked && item("Своих прежних ответов в этом чате он тоже не увидит.","Напишите, что из них нужно для сайта."),
   item("Файлы проекта и этого чата ему видны.","Проверьте, что среди них нет данных, которым не место на открытом сайте.")),
  h("p",{className:"sx-ai-note",textContent:"Вернуть «Спрашивать разрешение» можно в любой момент, даже во время работы."}),
  error,h("div",{className:"sx-ai-actions"},turnOn,button("Отмена",()=>box.close())));
 turnOn.focus();
}
el("approval").onchange=()=>{
 const wanted=el("approval").value;
 // Until it is really switched the list shows what is in force.
 renderApproval();
 if(wanted===approvalMode())return;
 if(wanted==="auto"){
  if(current.approval.refusal){el("status").textContent=current.approval.refusal;return;}
  el("status").textContent="";explainApproval();return;
 }
 if(!chatId){draftApproval="ask";renderApproval();return;}
 action(async()=>{current.approval=(await call("approval",{chatId,mode:"ask"})).approval;renderApproval();});
};
/**
 * What was done on the site, under the answer: the service names each change, gives its page and says whether the former state can
 * be brought back (group.back) and what came of it.
 */
function doneOnSite(group,message){
 const list=group.items,back=group.back,open=list.length<=6,box=h("section",{className:"sx-ai-done"});
 box.dataset.message=message;box.setAttribute("aria-label","Сделано на сайте");
 const lost=list.filter(a=>a.state!=="done").length;
 const items=h("ul",{},...list.map(a=>h("li",{className:a.back==="done"?"is-back":a.state==="done"?"is-done":"is-unknown"},
   a.url?h("a",{href:a.url,target:"_blank",rel:"noopener",textContent:a.title}):h("span",{textContent:a.title}),
   a.state!=="done" && h("span",{className:"sx-ai-note",textContent:"связь прервалась — проверьте на сайте"}),
   ...[!a.back && a.note,a.why].filter(Boolean).map(text=>h("span",{className:"sx-ai-note",textContent:text})))));
 const title="Сделано на сайте: "+(list.length-lost)+(lost?" · не проверено: "+lost:"");
 if(open)box.append(h("strong",{textContent:title}),items);else box.append(h("details",{},h("summary",{textContent:title}),items));
 const state=revertText(back),undo=back.can && button("Вернуть как было",()=>askRevert(message));
 if(undo)undo.classList.add("sx-ai-revert");
 if(state || back.why || undo)box.append(h("div",{className:"sx-ai-done-foot"},state && h("span",{className:"sx-ai-done-state",textContent:state}),back.why && h("span",{className:"sx-ai-note",textContent:back.why}),undo));
 return box;
}
const revertText=back=>back.text || {running:"Возвращаю прежнее…",done:"Прежнее возвращено.",partial:"Вернулось не всё: причины — у каждой строки.",failed:"Вернуть не получилось: причины — у каждой строки."}[back.state] || "";
/** What will come back and what will not, before anything is done; only the number of the message goes to the service. */
async function askRevert(message){
 let plan;
 await action(async()=>{
  const r=await fetch(endpoint("revertPlan",{chat:chatId,message})),data=await r.json().catch(()=>({}));
  if(!r.ok)throw Error(data.error||data.message||"Не удалось показать список.");
  plan=data;
 });
 if(!plan)return;
 const part=(title,list)=>list.length>0 && h("section",{className:"sx-ai-revert-part"},h("strong",{textContent:title}),h("ul",{},...list.map(a=>h("li",{},h("span",{textContent:a.title}),h("span",{className:"sx-ai-note",textContent:a.how})))));
 const error=h("p",{className:"sx-ai-form-error",textContent:plan.refusal||""});error.setAttribute("role","alert");
 const go=button("Вернуть",async()=>{
  if(go.disabled)return;
  go.disabled=true;error.textContent="";
  try{await call("revert",{chatId,message});box.close();await openChat();}
  catch(e){error.textContent=e.message;go.disabled=false;}
 },true);
 const openChat=()=>open({chat:chatId}).catch(e=>{el("status").textContent=e.message;});
 const box=dialog("Вернуть как было",
  !plan.refusal && h("p",{textContent:"На сайт вернётся то, что было до этого ответа. Если с тех пор что-то изменил человек, его правка останется."}),
  part("Вернётся: "+plan.items.filter(a=>a.will).length,plan.items.filter(a=>a.will)),part("Останется как есть: "+plan.items.filter(a=>!a.will).length,plan.items.filter(a=>!a.will)),
  error,h("div",{className:"sx-ai-actions"},!plan.refusal && go,button(plan.refusal?"Закрыть":"Отмена",()=>box.close())));
 if(!plan.refusal)go.focus();
}
// The unit account of the project (data.units; null — accounting off, the window is as before it).
// The service knows the refusal in advance; for «no rate for the model» it is the refusal of the chat's model, so another
// model chosen in the composer is left to the service.
function unitsRefusal(){
 const u=current?.units;
 if(!u || !u.refusal)return null;
 if(u.reason==="unpriced"){
  const engine=chatId?current.engine:el("engine").value,model=el("model").value;
  // The service counts it for the chat's model, or the single model of a profile that offers no choice.
  const list=(current.models||{})[engine]||[];
  const stateEngine=current.chatId?current.engine:(current.engines||[])[0];
  const stateModel=(current.chatId?(current.model||""):"")||(list.length===1?list[0].id:"");
  if(engine!==stateEngine || model!==stateModel)return null;
 }
 return u.refusal;
}
function renderUnits(){
 const u=current?.units||null,refusal=unitsRefusal();
 // A spent usage limit (cmsAi.limits) first, then the balance: the order the service checks them in.
 const text=current?.limitNotice||refusal||"";
 const line=el("limit");line.hidden=!text;line.replaceChildren(text);
 if(!current?.limitNotice && refusal && u.serviceLink){
  const a=Object.assign(document.createElement("a"),{href:u.serviceLink.url,target:"_blank",rel:"noopener",className:"sx-ai-limit-link",textContent:"Открыть услугу"});
  line.append(a);
 }
 el("unitsWarn").hidden=!u?.warning || !!text;
 el("unitsWarn").textContent=u?.warning||"";
 const balance=el("balance");
 balance.hidden=!u?.connected || u.balance===null;
 if(!balance.hidden){
  balance.classList.toggle("is-debt",u.balance<0);
  balance.textContent=u.balance<0?"Перерасход: "+fmt.units(-u.balance):"Остаток: "+fmt.units(u.balance)+(u.termEndText?" · до "+u.termEndText:"");
 }
}
const engineNames={"codex":"Codex","claude-vclaude":"Claude · VClaude","claude-personal":"Claude","opencode":"OpenCode"};
function render(data,forPage=false){
 const former=projectId();
 if(!forPage)leavePage();
 current=data;
 // Files and memory of the side panel belong to the chat's project: another project — another list.
 if(former!==projectId() && fm.scope==="project"){fm.items=[];fm.file=null;fm.cwd="";fm.trashView=false;rowValue("folder");if(!forPage && projectId()!==null)fmLoad();}
 const picker=el("engine");
 const engines=data.engines || ["codex"];
 const previous=picker.value;
 // Names of profiles of the installation (cmsAi.engineTitles) come with the chat; the built-in ones are the fallback.
 const names={...engineNames,...(data.engineTitles||{})};
 picker.replaceChildren(...engines.map(id=>new Option(names[id]||id,id)));
 picker.value=engines.includes(previous)?previous:(data.engine||engines[0]||"");
 el("engineLabel").hidden=engines.length<2 || !!data.chatId;
 el("engineName").hidden=!data.chatId;
 el("engineName").textContent=names[data.engine]||data.engine||"";
 // Only an administrator gets it: a profile switched on in the settings whose permission rbac/init has not created yet.
 el("setup").hidden=!data.setupNotice;
 el("setup").textContent=data.setupNotice||"";
 renderModels(data.chatId?data.engine:picker.value,data.chatId?data.model:el("model").value,data.chatId?data.effort:el("effort").value);
 renderUnits();
 const scroll=el("scroll");
 const formerChat=chatId;
 const follow=chatId!==data.chatId || scroll.scrollHeight-scroll.scrollTop-scroll.clientHeight<80;
 if(chatId!==data.chatId)seenAnswer=0;
 const newAnswer=chatId===data.chatId && seenAnswer>0;
 const otherChat=chatId!==data.chatId;
 chatId=data.chatId;
 // A mode chosen for a chat not started yet belongs to that chat and its project.
 if(formerChat!==chatId || former!==projectId())draftApproval="ask";
 renderApproval();
 // The drawer of files follows the open chat: its draft and changes are another chat's now.
 if(fm.box && !fm.box.hidden && !fm.box.classList.contains("is-inline")){
  if(forPage || (!chatId && projectId()===null))fmClose();else if(otherChat || former!==projectId())fmScope(fm.scope);
 }
 el("title").textContent=data.chatId?data.title:"Новый чат";
 if(!forPage)refreshSidebar();
 el("messages").replaceChildren();
 // Changes of the site belong to the message they were made for: they stand after its last answer.
 // A message added during the work comes before that answer: the list waits for it.
 let made=[],answered=false;
 const showMade=()=>{for(const [group,message] of made)el("messages").append(doneOnSite(group,message));made=[];answered=false;};
 for(const entry of data.history){
  if(entry.role==="user"){if(answered)showMade();if(data.actions?.[entry.id])made.push([data.actions[entry.id],entry.id]);}else answered=true;
  const item=document.createElement("article");item.className=entry.role;
  if(entry.role==="assistant"){
    let cursor=0;
    for(const m of entry.text.matchAll(/\*\*([^\n]+?)\*\*|`([^`\n]+)`/g)){
      appendLinks(item,entry.text.slice(cursor,m.index));
      const node=document.createElement(m[1]?"strong":"code");
      if(m[1])appendLinks(node,m[1]);else node.textContent=m[2];
      item.append(node);cursor=m.index+m[0].length;
    }
    appendLinks(item,entry.text.slice(cursor));
  }else appendLinks(item,entry.text);
  for(const f of (data.files||[]).filter(f=>String(f.message_id)===String(entry.id))){
    // A screenshot past its retention term: the row stays in the history, the file itself is gone.
    if(f.expired){item.append(document.createElement("br"),Object.assign(document.createElement("span"),{className:"sx-ai-note",textContent:(f.kind==="screenshot"?"Снимок":"Файл «"+f.name+"»")+" удалён по сроку хранения"}));continue;}
    const link=document.createElement("a");
    link.href=endpoint("file",{chat:chatId,id:f.id});link.textContent=f.name;link.download=f.name;
    const screenshot=f.kind==="screenshot" || /^preview-\d+-(phone|desktop)\.jpg$/.test(f.name);
    if(f.inline){
     const image=document.createElement("img");
     image.className="sx-ai-screenshot";image.src=link.href;image.loading="lazy";
     image.alt=screenshot?(f.name.endsWith("-phone.jpg")?"Предпросмотр на телефоне":"Предпросмотр на компьютере"):f.name;
     link.replaceChildren(image,document.createTextNode(image.alt));
    }
    item.append(document.createElement("br"),link);
    if(!f.inline)item.append(Object.assign(document.createElement("span"),{className:"sx-ai-file-size",textContent:" · "+fmSize(f.size)}));
    if(data.workspace?.canTransfer && !screenshot){
     item.append(" ",actionButton("Сохранить в проект",async()=>{
      const path=window.prompt("Путь в общей папке проекта",f.name);
      if(!path)return;
      try{await fmPost("save",{chat:data.chatId,id:Number(f.id),path});fmShow("project");}
      catch(e){el("status").textContent=e.message;}
     }));
    }
  }
  el("messages").append(item);
  const steps=entry.role==="user" && data.steps?.[entry.id];
  if(steps && steps.length)el("messages").append(doneSteps(steps,data.runStats?.[entry.id]));
  // With the unit account on, an answer without steps still says what it cost (without it — as before: nothing).
  else if(entry.role==="user" && data.runStats?.[entry.id]?.units!==undefined)el("messages").append(runCost(data.runStats[entry.id]));
  if(entry.role==="assistant" && newAnswer && Number(entry.id)>seenAnswer)typeIn(item);
 }
 showMade();
 renderProject();
 renderProposal(data);
 renderWorkspace(data);
 const answers=data.history.filter(e=>e.role==="assistant");
 seenAnswer=answers.length?Number(answers.at(-1).id):0;
 pending=data.pending;
 run=data.run;lastEventId=data.lastEventId||0;
 renderPending();
 renderContext(data.context);
 if(usageChat!==chatId)refreshUsage();
 renderActivity(data.events||[],true);
 renderRun();
 if(follow)scroll.scrollTop=scroll.scrollHeight;
 const engine=data.engine;
 const profile=!data.chatId?"":engine==="claude-vclaude"?"Claude через VClaude · результаты REST передаются провайдеру":engine==="claude-personal"?"Claude · личное подключение":engine==="opencode"?"OpenCode · бесплатные модели, лимит поставщика":names[engine]||"Codex";
 el("context").textContent=profile;
 if(active(run))poll();
}
async function open(params){
 stopPolling();
 const r=await fetch(endpoint("history",params));
 const data=await r.json().catch(()=>({}));
 if(!r.ok)throw Error(data.error||"Не удалось открыть переписку.");
 render(data);
}
function stopPolling(){clearTimeout(pollTimer);pollTimer=null;}
function poll(){
 stopPolling();
 const expected=chatId;
 pollTimer=setTimeout(async()=>{
  if(!panel.open || chatId!==expected)return;
  try{
   const r=await fetch(endpoint("events",{chat:expected,after:lastEventId}));
   if(!r.ok)throw Error();
   const data=await r.json();
   if(chatId!==expected)return;
   const finished=active(run) && !active(data.run),reverted=finished && run.kind==="revert"?run.message:null;
   run=data.run;
   if(data.events.length){lastEventId=data.events.at(-1).id;renderActivity(data.events.filter(e=>e.run===run?.id),false);}
   renderRun();
   if(finished){
    await open({chat:expected});
    const group=reverted && current.actions?.[reverted];
    if(group)el("status").textContent=revertText(group.back);
    flushQueue();refreshUsage();return;}
   if(active(run))poll();
  }catch{el("job").textContent="Не удалось обновить ход работы. Повторяю…";pollTimer=setTimeout(poll,3000);}
 },1000);
}
async function action(fn){
 if(busy)return;
 busy=true;
 const back=keepFocus(),off=[...panel.querySelectorAll("button,select")].filter(b=>!b.disabled);
 for(const b of off)b.disabled=true;
 try{await fn();el("status").textContent="";}
 catch(e){el("status").textContent=e.message;if(page?.kind==="closed")say(e.message);}
 finally{busy=false;for(const b of off)b.disabled=false;renderRun();back();flushQueue();}
}
/** `waited` — a message from the queue: the field may already hold the next one, which stays as it is. */
async function sendMessage(message,uploads,waited=false){
 const editor=panel.querySelector("[data-sx-rte-editor]");
 // The balance refuses in advance: nothing is sent (neither the message nor its files), the text stays in the field.
 const refusal=current?.limitNotice?null:unitsRefusal();
 if(refusal){
  if(!editor.innerText.trim() && message)editor.textContent=message;
  // The line under the composer already says it; the status repeats it only when that line is not shown.
  el("status").textContent=el("limit").hidden?refusal:"";return;
 }
 const bubble=document.createElement("article");bubble.className="user";
 bubble.textContent=message || "Прикреплённые файлы: "+uploads.length;
 el("messages").append(bubble);el("scroll").scrollTop=el("scroll").scrollHeight;
 const clientKey=crypto.randomUUID().replaceAll("-","");
 await action(async()=>{
  try{
   const result=await call("message",{chatId,engine:el("engine").value,model:el("model").value,effort:el("effort").value,record:chatId?undefined:draftRecord,clientKey,message,uploads,project:chatId?undefined:projectId(),approval:!chatId && draftApproval==="auto"?"auto":undefined});
   if(!waited){editor.replaceChildren();el("message").value="";panel.querySelector("[data-sx-attach-list]").replaceChildren();}
   await open({chat:result.chatId});
  }catch(e){
   bubble.remove();
   if(waited && message && !editor.innerText.trim())editor.textContent=message;
   throw e;
  }
 });
}
const toggle=el("toggleChats");
function showChats(open){
 panel.classList.toggle("sx-ai-show-chats",open);
 toggle.setAttribute("aria-expanded",String(open));
}
toggle.onclick=()=>showChats(!panel.classList.contains("sx-ai-show-chats"));
el("newChat").onclick=()=>newChat();
panel.addEventListener("close",()=>{showChats(false);closeMenu();});
panel.addEventListener("click",e=>{if(menu && !e.target.closest(".sx-ai-menu"))closeMenu();});
panel.addEventListener("keydown",e=>{if(e.key==="Escape" && menu){e.preventDefault();const owner=menu.owner;closeMenu();owner?.focus();}});
// Search opens as a field under its row, like the desktop app.
el("engine").onchange=()=>{if(!chatId)renderModels(el("engine").value,"","");renderUnits();};
el("model").onchange=()=>{renderEfforts(chatId?current.engine:el("engine").value,el("effort").value);renderUnits();};
el("searchToggle").onclick=()=>{
 const field=el("search"),open=field.hidden;
 field.hidden=!open;el("searchToggle").setAttribute("aria-expanded",String(open));
 if(open)field.focus();else if(field.value){field.value="";refreshSidebar();}
};
el("search").onkeydown=e=>{if(e.key==="Escape" && el("search").value){e.preventDefault();e.stopPropagation();el("search").value="";refreshSidebar();}};
// Side panel of the chat: project, files, memory; remembered per browser.
const wide=matchMedia("(min-width: 1100px)");
function showSide(open,remember){
 panel.classList.toggle("sx-ai-side-open",open);
 el("toggleSide").setAttribute("aria-expanded",String(open));
 if(remember)try{localStorage.setItem("sx-ai-side",open?"1":"0");}catch{}
}
let sidePref=null;try{sidePref=localStorage.getItem("sx-ai-side");}catch{}
showSide(sidePref===null?wide.matches:sidePref==="1" && wide.matches,false);
wide.addEventListener("change",e=>{if(!e.matches)showSide(false,false);});
el("toggleSide").onclick=()=>showSide(!panel.classList.contains("sx-ai-side-open"),wide.matches);
// Return focus only after a keyboard close: a programmatic focus after typing would draw a stray ring.
el("closeSide").onclick=e=>{showSide(false,wide.matches);if(e.detail===0)el("toggleSide").focus();else panel.querySelector("[data-sx-rte-editor]")?.focus({preventScroll:true});};
// Side panel "Контекст": fill of the engine context after the last run and what it consists of.
const contextColors={rules:"#d97757",catalog:"#5b8def",skills:"#a77bdc",attachments:"#e0a03c",conversation:"#3fa37a",tools:"#c45c8a",engine:"#8a8f98"};
function renderContext(c){
 const body=el("ctx").querySelector(".sx-ai-context-body");
 if(c?.hidden){renderContextShares(c,body);return;}
 if(!c)rowValue("ctx");
 else if(!c.used)rowValue("ctx","нет данных");
 else{
  const share=c.window?Math.min(100,Math.round(c.used/c.window*100)):null,meter=document.createElement("span"),fill=document.createElement("i");
  meter.className="sx-ai-row-meter";fill.style.width=(share??0)+"%";meter.append(fill);
  rowValue("ctx",share!==null?share+"%":fmt.tokens(c.used),...(share!==null?[meter]:[]));
 }
 if(!c){body.replaceChildren(Object.assign(document.createElement("p"),{className:"sx-ai-note",textContent:chatId?"Появится после следующего ответа.":"Появится после первого ответа в чате."}));return;}
 const head=document.createElement("div");head.className="sx-ai-context-head";
 const pct=c.window?Math.min(100,Math.round(c.used/c.window*100)):null;
 head.innerHTML="";
 const left=document.createElement("strong");left.textContent=pct!==null?pct+"% занято":"Занято";
 // An engine that did not report the size of its last call (runs before the executor counted it) is not «0».
 const right=document.createElement("span");right.textContent=c.used?fmt.tokens(c.used)+(c.window?" / "+fmt.tokens(c.window):""):"движок не сообщил объём"+(c.window?" · окно "+fmt.tokens(c.window):"");
 head.append(left,right);
 const bar=document.createElement("div");bar.className="sx-ai-context-bar";
 // Without the engine's size the parts are only the service's own estimate: no «engine» row, the bar is their sum.
 const parts=c.used?c.parts:c.parts.filter(p=>p.key!=="engine");
 const total=c.window||c.used||parts.reduce((n,p)=>n+p.tokens,0)||1;
 for(const p of parts){const seg=document.createElement("span");seg.style.width=(p.tokens/total*100)+"%";seg.style.background=contextColors[p.key]||"#888";seg.title=p.title;bar.append(seg);}
 const list=document.createElement("table");list.className="sx-ai-context-table";
 for(const p of parts){
  const tr=document.createElement("tr"),name=document.createElement("td"),val=document.createElement("td"),share=document.createElement("td");
  const dot=document.createElement("i");dot.style.background=contextColors[p.key]||"#888";name.append(dot,document.createTextNode(p.title));
  val.textContent="≈ "+fmt.tokens(p.tokens);share.textContent=c.used && p.tokens<=c.used?(p.tokens/c.used*100).toLocaleString("ru-RU",{maximumFractionDigits:1})+"%":"";
  tr.append(name,val,share);list.append(tr);
 }
 const notes=[];
 if(c.cached && c.used)notes.push("Из кеша "+fmt.tokens(c.cached)+" ("+Math.round(c.cached/c.used*100)+"%).");
 if(c.compactAt && c.used)notes.push(c.used<c.compactAt?"До сжатия истории ≈ "+fmt.tokens(c.compactAt-c.used)+".":"Движок сжимает историю.");
 if(c.model)notes.push("Модель: "+c.model+".");
 notes.push((c.windowSource==="engine"?"Размер окна сообщил движок. ":"")+"Объём — по данным движка на последнем обращении; разбивка — оценка по объёму текста.");
 const note=document.createElement("p");note.className="sx-ai-note";note.textContent=notes.join(" ");
 body.replaceChildren(head,bar,list,note);
}
// The context without tokens (the unit account is on, not an administrator): how full it is and of what, in shares.
function renderContextShares(c,body){
 if(!c.known){rowValue("ctx","нет данных");}
 else if(c.percent===null)rowValue("ctx","");
 else{const meter=document.createElement("span"),fill=document.createElement("i");meter.className="sx-ai-row-meter";fill.style.width=c.percent+"%";meter.append(fill);rowValue("ctx",c.percent+"%",meter);}
 const head=document.createElement("div");head.className="sx-ai-context-head";
 const left=document.createElement("strong");left.textContent=c.percent!==null?c.percent+"% занято":"Занято";
 const right=document.createElement("span");right.textContent=c.known?"":"движок не сообщил объём";
 head.append(left,right);
 const bar=document.createElement("div");bar.className="sx-ai-context-bar";
 const scale=c.percent!==null?c.percent/100:1;
 for(const p of c.parts){if(p.share===null)continue;const seg=document.createElement("span");seg.style.width=(p.share*scale)+"%";seg.style.background=contextColors[p.key]||"#888";seg.title=p.title;bar.append(seg);}
 const list=document.createElement("table");list.className="sx-ai-context-table";
 for(const p of c.parts){
  const tr=document.createElement("tr"),name=document.createElement("td"),val=document.createElement("td");
  const dot=document.createElement("i");dot.style.background=contextColors[p.key]||"#888";name.append(dot,document.createTextNode(p.title));
  val.textContent=p.share===null?"":p.share.toLocaleString("ru-RU",{maximumFractionDigits:1})+"%";
  tr.append(name,val);list.append(tr);
 }
 const note=document.createElement("p");note.className="sx-ai-note";
 note.textContent=(c.compacting?"Движок сжимает историю. ":"")+"Объём — по данным движка на последнем обращении; разбивка — оценка по объёму текста.";
 body.replaceChildren(head,...(c.known?[bar]:[]),list,note);
}
// Side panel "Расход": tokens of this chat, mine for the month and, for administrators, the account.
const usageBox=el("usage");
// Chat whose figures the open section shows: another chat refreshes it on opening.
let usageChat;
// «Расход» with the unit account on (d.unitsEnabled): units for everybody; tokens and the price only when they came (d.tokens).
let usageUnits=false;
const tokensOf=r=>r.input===undefined?"":fmt.tokens(r.input+r.output)+(r.cached?" (кеш "+fmt.tokens(r.cached)+")":"")+(r.cost!==null && r.cost!==undefined?" · "+fmt.usd(r.cost):"");
const unitsOf=r=>r.units?(r.unitsEstimated?"≈ ":"")+fmt.units(r.units)+(r.unitsUnknown?" · без расхода в юнитах: "+r.unitsUnknown:""):r.unitsUnknown?"без расхода в юнитах: "+r.unitsUnknown:"0 юнитов";
function usageTable(title,rows,label,value){
 if(!rows || !rows.length)return null;
 const wrap=document.createElement("div");wrap.className="sx-ai-usage-group";
 const h=document.createElement("strong");h.textContent=title;wrap.append(h);
 const table=document.createElement("table");table.className="sx-ai-usage-table";
 for(const r of rows){
  const tr=document.createElement("tr"),name=document.createElement("td"),val=document.createElement("td");
  name.textContent=label(r);name.title=name.textContent;
  val.textContent=value?value(r):usageUnits?[unitsOf(r),tokensOf(r)].filter(Boolean).join(" · "):tokensOf(r);
  tr.append(name,val);table.append(tr);
 }
 wrap.append(table);return wrap;
}
function usageTotal(title,t){
 if(!t)return null;
 const wrap=document.createElement("div");wrap.className="sx-ai-usage-total";
 const h=document.createElement("strong");h.textContent=title;
 const p=document.createElement("p");
 if(usageUnits){
  p.textContent=t.runs?["Поручений: "+t.runs,unitsOf(t),t.unitsEstimated?"по времени: "+t.unitsEstimated:"",t.seconds?fmt.seconds(t.seconds):"",
   ...(t.input!==undefined?["вход "+fmt.tokens(t.input)+(t.cached?" (из кеша "+fmt.tokens(t.cached)+")":""),"выход "+fmt.tokens(t.output),t.cost!==null?fmt.usd(t.cost)+(t.unpriced?" без учёта "+t.unpriced+" без цены":""):"цена не указана"]:[])].filter(Boolean).join(" · "):"Пока нет поручений.";
  wrap.append(h,p);return wrap;
 }
 p.textContent=t.runs?[ "Поручений: "+t.runs, "вход "+fmt.tokens(t.input)+(t.cached?" (из кеша "+fmt.tokens(t.cached)+")":""), "выход "+fmt.tokens(t.output),
  t.seconds?fmt.seconds(t.seconds):"", t.cost!==null?fmt.usd(t.cost)+(t.unpriced?" без учёта "+t.unpriced+" без цены":""):"цена не указана"].filter(Boolean).join(" · "):"Пока нет поручений.";
 wrap.append(h,p);return wrap;
}
// Limits of SkeekS AI (cmsAi.limits): used of the limit with a bar; red when spent.
const limitValue=(metric,n)=>metric==="tokens"?fmt.tokens(n):String(n);
function usageLimits(items){
 if(!items || !items.length)return null;
 const wrap=document.createElement("div");wrap.className="sx-ai-usage-group";
 const h=document.createElement("strong");h.textContent="Лимиты";wrap.append(h);
 for(const item of items){
  const share=item.limit?Math.min(100,Math.round(item.used*100/item.limit)):0;
  const row=Object.assign(document.createElement("div"),{className:"sx-ai-fm-usage sx-ai-limit-row"+(item.spent||share>=90?" is-warning":"")});
  const label=document.createElement("span");label.textContent=item.title;
  const bar=Object.assign(document.createElement("span"),{className:"sx-ai-fm-usage-bar"});bar.setAttribute("role","progressbar");
  bar.setAttribute("aria-valuenow",String(share));bar.setAttribute("aria-valuemin","0");bar.setAttribute("aria-valuemax","100");
  const fill=document.createElement("span");fill.style.width=share+"%";bar.append(fill);
  const value=document.createElement("span");
  value.textContent=limitValue(item.metric,item.used)+" из "+limitValue(item.metric,item.limit)+(item.resetText?" · сброс "+item.resetText:"");
  row.append(label,bar,value);wrap.append(row);
 }
 return wrap;
}
const limitNames={runsPerDay:"поручений сегодня",tokensPerDay:"токенов сегодня",runsPerMonth:"поручений за месяц",tokensPerMonth:"токенов за месяц",parallel:"сейчас"};
function usageLimitsByUser(rows){
 if(!rows || !rows.length)return null;
 return usageTable("Сотрудники и их лимиты",rows.map(r=>({...r,text:r.items.map(i=>limitValue(i.key.startsWith("tokens")?"tokens":"runs",i.used)+"/"+limitValue(i.key.startsWith("tokens")?"tokens":"runs",i.limit)+" "+limitNames[i.key]+(i.spent?" ⚠":"")).join(", ")})),r=>r.user,r=>r.text);
}
// The account of the project: balance (or the debt), the term, granted and spent in the term with a bar.
function usageAccount(a){
 const wrap=document.createElement("div");wrap.className="sx-ai-usage-group sx-ai-unit-account";
 const h=document.createElement("strong");h.textContent="Юниты услуги SkeekS AI";wrap.append(h);
 if(!a){wrap.append(Object.assign(document.createElement("p"),{className:"sx-ai-note",textContent:"Для этого проекта не подключена услуга SkeekS AI."}));return wrap;}
 const p=document.createElement("p");
 p.textContent=(a.balance<0?"Перерасход: "+fmt.units(-a.balance):"Остаток: "+fmt.units(a.balance))+(a.termEndText?" · срок до "+a.termEndText:"");
 wrap.append(p);
 if(a.granted>0){
  const share=Math.min(100,Math.max(0,Math.round(a.spent*100/a.granted)));
  const row=Object.assign(document.createElement("div"),{className:"sx-ai-fm-usage"+(share>=80?" is-warning":"")});
  const bar=Object.assign(document.createElement("span"),{className:"sx-ai-fm-usage-bar"});bar.setAttribute("role","progressbar");
  bar.setAttribute("aria-valuenow",String(share));bar.setAttribute("aria-valuemin","0");bar.setAttribute("aria-valuemax","100");bar.setAttribute("aria-label","Израсходовано в сроке");
  const fill=document.createElement("span");fill.style.width=share+"%";bar.append(fill);
  const value=document.createElement("span");value.textContent="израсходовано "+fmt.tokens(Math.max(0,a.spent))+" из "+fmt.tokens(a.granted);
  row.append(bar,value);wrap.append(row);
 }
 return wrap;
}
async function refreshUsage(){
 const body=usageBox.querySelector(".sx-ai-usage-body"),forChat=chatId;
 try{
  const r=await fetch(endpoint("usage",{chat:forChat}));const d=await r.json();
  if(forChat!==chatId)return;
  if(!r.ok)throw Error(d.error||"Не удалось загрузить расход.");
  usageChat=forChat;
  usageUnits=!!d.unitsEnabled;
  rowValue("usage",usageUnits?(forChat && d.chat?.units?fmt.units(d.chat.units):""):forChat && d.chat?.input?fmt.tokens(d.chat.input):"");
  const note=document.createElement("p");note.className="sx-ai-note";
  note.textContent=usageUnits?"Расход считается в юнитах: чем мощнее модель и больше работы, тем больше юнитов. «≈» — движок не сообщил расход, он оценён по времени работы."
   +(d.tokens?" Токены и сумма в долларах видны только администраторам: токены — по данным движков, сумма — ориентир по официальным ценам API, не счёт.":"")
   :"Токены — по данным движков. Токены из кеша по ценам API в разы дешевле обычных. Сумма в долларах — ориентир по официальным ценам API, не счёт.";
  body.replaceChildren(...[
   usageUnits?usageAccount(d.units):null,
   usageLimits(d.limits),
   chatId?usageTotal("Этот чат",d.chat):null,
   usageTotal("Мои поручения за "+d.month,d.mine),
   usageTable("По моделям",d.mineByModel,r=>r.title),
   usageTable("По проектам",d.mineByProject,r=>r.project||"Без проекта"),
   usageTable("По чатам",d.mineByChat,r=>r.title),
   d.account?usageTotal("Весь аккаунт за "+d.month,d.account):null,
   d.account?usageTable("По сотрудникам",d.accountByUser,r=>r.user):null,
   usageLimitsByUser(d.limitsByUser),
   note].filter(Boolean));
 }catch(e){if(forChat===chatId)body.replaceChildren(Object.assign(document.createElement("p"),{className:"sx-ai-note",textContent:e.message}));}
}
usageBox.ontoggle=()=>{if(usageBox.open)refreshUsage();};
panel.querySelector(".sx-ai-box").onsubmit=async e=>{
 e.preventDefault();
 if (window.sx?.Attachments?.isBusy(e.target)) {el("status").textContent="Дождитесь загрузки файлов.";return;}
 const uploads=Array.from(e.target.querySelectorAll('input[name="uploads[]"]'), input=>input.value);
 if (uploads.length>4) {el("status").textContent="Можно приложить до четырёх файлов.";return;}
 const message=panel.querySelector("[data-sx-rte-editor]").innerText.trim();
 if (message.length>1800){el("status").textContent="Максимальная длина сообщения — 1800 символов.";return;}
 if (!uploads.length && !message)return;
 if (active(run) || pending){
  if(queue.has(chatId)){el("status").textContent="В очереди уже есть сообщение. Уберите его или дождитесь ответа.";return;}
  panel.querySelector("[data-sx-rte-editor]").replaceChildren();el("message").value="";panel.querySelector("[data-sx-attach-list]").replaceChildren();
  setQueued({message,uploads});return;
 }
 await sendMessage(message,uploads);
};
// Enter sends, Shift+Enter breaks the line.
panel.querySelector("[data-sx-rte-editor]").addEventListener("keydown",e=>{
 if(e.key!=="Enter" || e.shiftKey || e.isComposing)return;
 e.preventDefault();e.stopPropagation();
 panel.querySelector(".sx-ai-box").requestSubmit();
},true);
// Voice input through the browser's speech recognition (Chrome sends the audio to its own service).
const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;
if(Recognition){
 const mic=el("mic");mic.hidden=false;
 let recognizer=null;
 mic.onclick=()=>{
  if(recognizer){recognizer.stop();return;}
  const editor=panel.querySelector("[data-sx-rte-editor]");
  const base=editor.innerText.trim();
  recognizer=new Recognition();recognizer.lang="ru-RU";recognizer.interimResults=true;recognizer.continuous=true;
  recognizer.onresult=e=>{
   let text="";for(const r of e.results)text+=r[0].transcript;
   editor.textContent=(base?base+" ":"")+text.trim();
  };
  recognizer.onerror=e=>{el("status").textContent=e.error==="not-allowed"?"Нет доступа к микрофону.":"Голосовой ввод недоступен.";};
  recognizer.onend=()=>{recognizer=null;mic.setAttribute("aria-pressed","false");mic.classList.remove("is-on");editor.focus();};
  mic.setAttribute("aria-pressed","true");mic.classList.add("is-on");
  try{recognizer.start();}catch{recognizer=null;}
 };
}
el("confirm").onclick=()=>action(async()=>{run=await call("confirm",{chatId,id:pending.id});await open({chat:chatId});});
el("reject").onclick=()=>action(async()=>{await call("reject",{chatId,id:pending.id});await open({chat:chatId});});
el("stop").onclick=()=>action(async()=>{
 run=await call("cancel",{chatId,runId:run.id});
 if(active(run)){renderRun();poll();}else await open({chat:chatId});
});
/** From a card of the CRM: a new project for its record, or a new chat — in its project, when there is one. */
async function fromCard(ref,what){
 let d=null;
 // Behind the dialog the window is not empty: the latest chat is there.
 await action(async()=>{if(!current)await open({});d={...await projects("record",{record:ref}),ref};});
 if(!d)return;
 if(what==="create")return createProject(null,d);
 if(d.projects.length<2)return newChat(d.projects[0]?.id??null,ref);
 const go=id=>{box.close();newChat(id,ref);};
 const box=dialog("В каком проекте начать чат?",h("div",{className:"sx-ai-move-list"},...d.projects.map(p=>h("button",{type:"button",className:"sx-ai-choice",onclick:()=>go(p.id)},fmSvg(fmIcons.dir),h("span",{textContent:p.name}))),
  h("button",{type:"button",className:"sx-ai-choice",onclick:()=>go(null)},fmSvg(fmIcons.undo),h("span",{textContent:"Без проекта"}))));
 box.querySelector(".sx-ai-choice").focus();
}
// Blocks of cards under the window: drawn anew by the server when projects have changed (its own escaped markup).
let cardsChanged=false;
async function refreshCards(){
 if(!cardsChanged)return;cardsChanged=false;
 for(const box of document.querySelectorAll("[data-sx-ai-card]"))try{box.innerHTML=(await projects("card",{record:box.dataset.sxAiCard})).html;}catch{}
}
document.addEventListener("click",event=>{
 const trigger=event.target.closest("[data-sx-ai-open]");
 if(!trigger)return;
 event.preventDefault();
 if(!panel.open){document.documentElement.classList.add("sx-ai-open");panel.showModal();panel.getBoundingClientRect();panel.classList.add("is-shown");panel.querySelector("[data-sx-rte-editor]")?.focus({preventScroll:true});
  // How many files the project has, for the side panel row; the window itself reads them when opened.
  if(fm.scope==="project" && projectId()!==null && (!fm.box || fm.box.hidden))fmLoad();}
 const {sxAiProject:project,sxAiCreate:create,sxAiChat:chat,sxAiNew:fresh,sxAiAttach:attach}=trigger.dataset;
 if(project || create || chat || fresh || attach){
  // After a refusal the window is not empty either.
  (project?openProject(Number(project)):fresh?newChat(Number(fresh)):attach?attachDialog(attach):fromCard(create||chat,create?"create":"chat")).then(()=>{
   if(!current){const text=el("status").textContent;open({}).then(()=>{if(text)el("status").textContent=text;}).catch(()=>{});}
  });
  return;
 }
 if(current){
   if(chatId)open({chat:chatId}).catch(e=>el("status").textContent=e.message);
   return;
 }
 el("status").textContent="Открываю переписку…";
 open({}).then(()=>el("status").textContent="").catch(e=>el("status").textContent=e.message);
});
panel.addEventListener("close",()=>{stopPolling();refreshCards();document.documentElement.classList.remove("sx-ai-open");});
// Close with the same slide; Esc goes through the same path.
let closing=null;
function closePanel(){
 if(!panel.open || closing)return;
 const reduced=matchMedia("(prefers-reduced-motion: reduce)").matches;
 panel.classList.remove("is-shown");
 const done=()=>{clearTimeout(closing);closing=null;panel.removeEventListener("transitionend",onEnd);panel.close();};
 const onEnd=e=>{if(e.target===panel && e.propertyName==="transform")done();};
 if(reduced){panel.close();return;}
 panel.addEventListener("transitionend",onEnd);
 closing=setTimeout(done,450);
}
// "cancel" also bubbles from a file input when the picker is dismissed; only Esc on the dialog closes it.
panel.addEventListener("cancel",e=>{if(e.target!==panel)return;e.preventDefault();if(!menu)closePanel();});
panel.querySelector("[data-sx-ai-close]").onclick=closePanel;
// Files can be dropped anywhere on the conversation ([data-sx-attach-zone] of the attachments widget).
const conversation=panel.querySelector(".sx-ai-conversation");
let dragDepth=0;
const dragsFiles=e=>Array.prototype.includes.call(e.dataTransfer?.types||[],"Files");
const setDragging=on=>{if(!on)dragDepth=0;conversation.classList.toggle("is-dragging-files",on);};
conversation.addEventListener("dragenter",e=>{if(!dragsFiles(e))return;dragDepth++;setDragging(true);});
conversation.addEventListener("dragleave",e=>{if(!dragsFiles(e))return;if(--dragDepth<=0)setDragging(false);});
conversation.addEventListener("drop",()=>setDragging(false));
document.addEventListener("dragend",()=>setDragging(false));
window.addEventListener("blur",()=>setDragging(false));
})();
