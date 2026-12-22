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
let chatId=null,context="",pending=null,run=null,lastEventId=0,pollTimer=null,busy=false,current=null;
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
// The project of the open chat: its files and memory. A chat without a project has none; before a chat is loaded the service
// takes the former project of the site (undefined — not sent).
const projectId=()=>current?current.project?.id??null:undefined;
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
 const go=(path)=>{const b=document.createElement("button");b.type="button";b.textContent=path===""?(fm.scope==="draft"?"Черновик чата":"Проект"):fmName(path);b.onclick=()=>{fm.cwd=path;fm.file=null;fmRender();};return b;};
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
  b.style.paddingInlineStart=(.5+depth*.9)+"rem";b.append(fmSvg(fmIcons.dir),document.createTextNode(path===""?(fm.scope==="draft"?"Черновик":"Проект"):fmName(path)));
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
function fmTabs(){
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
  fmBtn("Скачать архивом","zip",()=>{location.href=filesUrl("archive",{path:fm.cwd,chat:fmChat(),project:fmProject()});},"sx-ai-fm-zip"),fmBtn("Закрыть","close",fmClose));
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
 if(fm.scope!==scope){fm.scope=scope;fm.cwd="";fm.file=null;fm.items=[];fm.diff=null;fm.select=null;fm.divergence=null;fm.refreshing=null;fm.removed=null;}
 if(scope!=="project")fm.trashView=false;
 fmStatus("");fmRender();fmLoad();
}
function fmShow(scope){
 fm.box??=fmBuild();
 fm.box.hidden=false;
 requestAnimationFrame(()=>fm.box.classList.add("is-open"));
 setTimeout(()=>fm.box.classList.add("is-open"),20);
 folder.setAttribute("aria-expanded","true");
 fmScope(scope||fm.scope);
 fm.box.querySelector(".sx-ai-fm-head button")?.focus({preventScroll:true});
}
function fmClose(){
 if(!fm.box || fm.box.hidden)return;
 closeMenu();
 fm.box.classList.remove("is-open");
 folder.setAttribute("aria-expanded","false");
 setTimeout(()=>{if(!fm.box.classList.contains("is-open"))fm.box.hidden=true;},260);
 folder.focus({preventScroll:true});
}
folder.onclick=()=>{if(fm.box && !fm.box.hidden)fmClose();else fmShow();};
// The draft's state under the conversation and the agent's proposal to transfer, with their buttons.
async function refreshChat(){if(chatId)await open({chat:chatId}).catch(()=>{});}
function renderWorkspace(data){
 const bar=el("wsbar"),ws=data.workspace||{};
 if(data.chatId && ws.removed){
  // The chat's files went with the project's files to the trash: the history stays, new runs do not start.
  bar.hidden=false;bar.querySelector(".sx-ai-wsbar-text").textContent=removedText(ws.removed);
  el("wsTransfer").hidden=true;el("wsFiles").hidden=true;return;
 }
 el("wsFiles").hidden=false;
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
let sidebarVersion=0,searchTimer,updatingSidebar=false,sidebarTimer;
const closedGroups=new Set();
let sidebarSignature="";
function drawSidebar({chats,projects},query){
 sidebarProjects=projects;
 const signature=JSON.stringify([chats,projects,chatId,query]);
 if(signature===sidebarSignature)return;
 sidebarSignature=signature;
 closeMenu();
 const names=new Map(projects.map(p=>[String(p.id),p.name]));
 const list=el("chats"),groups=new Map();
 list.replaceChildren();
 function group(key,title){
   if(groups.has(key))return groups.get(key);
   const details=document.createElement("details"),summary=document.createElement("summary");
   details.open=!!query || !closedGroups.has(key);
   summary.textContent=title;details.append(summary);list.append(details);
   details.ontoggle=()=>{if(!query && details.isConnected){if(details.open)closedGroups.delete(key);else closedGroups.add(key);}};
   groups.set(key,details);return details;
 }
 for(const c of [...chats].sort((a,b)=>Number(b.is_pinned)-Number(a.is_pinned))){
   const pinned=!!Number(c.is_pinned),key=pinned?"pinned":String(c.project_id || "none");
   const section=group(key,pinned?"Закреплённые":names.get(key)||"Без проекта");
   const row=document.createElement("div"),button=document.createElement("button"),more=document.createElement("button");
   row.className="sx-ai-chat-row";row.dataset.row=c.id;
   button.type="button";button.dataset.chat=c.id;button.title=c.title;
   const label=document.createElement("span");label.className="sx-ai-chat-title";label.textContent=c.title;button.append(label);
   let mark=null;
   if(c.working || c.waiting){
    // As in the desktop app: the state sits at the right end of the row, "⋯" replaces it on hover.
    mark=document.createElement("span");
    mark.className=c.working?"sx-ai-chat-state is-working":"sx-ai-chat-state is-waiting";
    mark.title=c.working?"Выполняется поручение":"Ждёт подтверждения";mark.setAttribute("role","img");mark.setAttribute("aria-label",mark.title);
    row.classList.add("has-state");
   }
   if(Number(c.id)===chatId)button.setAttribute("aria-current","true");
   more.type="button";more.className="sx-ai-more";more.dataset.more=c.id;
   more.setAttribute("aria-haspopup","menu");more.setAttribute("aria-expanded","false");
   more.setAttribute("aria-label","Действия с чатом «"+c.title+"»");more.textContent="⋯";
   row.append(button,...(mark?[mark]:[]),more);section.append(row);
   chatInfo.set(Number(c.id),{title:c.title,pinned,project:c.project_id?Number(c.project_id):null,draft:Number(c.draft)||0,removed:!!c.removed});
 }
 el("listStatus").textContent=chats.length?"":query?"Совпадений нет":"Чатов пока нет";
 const current=chats.find(c=>Number(c.id)===chatId);
 el("groupLabel").hidden=!current || !projects.length;
 el("groupNote").textContent=!chatId?"Проект выбирается после первого сообщения.":!projects.length?"Проектов пока нет.":"";
 el("group").replaceChildren(new Option("Без проекта",""),...projects.map(p=>new Option(p.name,p.id)));
 el("group").value=current?.project_id || "";
 rowValue("sideProject",current?(projects.find(p=>Number(p.id)===Number(current.project_id))?.name||"Без проекта"):"");
}
// Menu of a chat row: pin, rename, move to a CRM project, delete with an in-panel confirmation.
let menu=null,sidebarProjects=[];
const chatInfo=new Map();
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
function openMenu(id,owner){
 closeMenu();
 const info=chatInfo.get(id);if(!info)return;
 menu=document.createElement("div");menu.className="sx-ai-menu";menu.setAttribute("role","menu");menu.owner=owner;
 owner.setAttribute("aria-expanded","true");
 const fill=(...items)=>{menu.replaceChildren(...items);menu.querySelector("button,select")?.focus();};
 const main=()=>fill(
  menuItem(info.pinned?"Открепить":"Закрепить",()=>{closeMenu();changeSidebar({id,pin:!info.pinned});}),
  menuItem("Переименовать",()=>{closeMenu();startRename(id);}),
  ...(sidebarProjects.length?[menuItem("Перенести в проект",moveTo)]:[]),
  menuItem("Удалить",confirmDelete,true));
 const moveTo=()=>{
  const select=document.createElement("select");select.className="form-control";select.setAttribute("aria-label","Проект");
  select.append(new Option("Без проекта",""),...sidebarProjects.map(p=>new Option(p.name,p.id)));
  select.value=info.project||"";
  select.onchange=()=>{closeMenu();changeSidebar({id,project:Number(select.value)||null});};
  select.onclick=e=>e.stopPropagation();
  fill(select,menuItem("Назад",main));
 };
 const confirmDelete=()=>{
  const text=document.createElement("p");text.textContent="Удалить чат и всю переписку навсегда? Вернуть его будет нельзя."
   +(info.draft>0?" В черновике чата "+(info.draft===1?"1 файл не перенесён":info.draft+" файлов не перенесены")+" в проект — они тоже будут удалены.":"")
   +(info.draft>0||info.removed?"":" Черновик чата и его вложения тоже удаляются.");
  const status=document.createElement("p");status.className="sx-ai-menu-error";
  fill(text,menuItem("Удалить навсегда",async()=>{
   try{
    await call("delete",{chatId:id});
    closeMenu();
    if(id===chatId)el("newChat").click();
    sidebarSignature="";await refreshSidebar();
   }catch(e){status.textContent=e.message;menu?.append(status);}
  },true),menuItem("Отмена",main));
 };
 owner.closest(".sx-ai-chat-row").append(menu);
 main();
}
function startRename(id){
 const row=el("chats").querySelector('[data-row="'+id+'"]');if(!row)return;
 const info=chatInfo.get(id);
 const input=document.createElement("input");input.className="form-control sx-ai-rename";input.maxLength=120;input.value=info.title;
 input.setAttribute("aria-label","Название чата");
 row.replaceChildren(input);input.focus();input.select();
 let done=false;
 const finish=async save=>{
  if(done)return;done=true;
  const title=input.value.trim();
  if(save && title && title!==info.title){
   try{await call("rename",{chatId:id,title});if(id===chatId)el("title").textContent=title;}
   catch(e){el("listStatus").textContent=e.message;}
  }
  sidebarSignature="";refreshSidebar();
 };
 input.onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();finish(true);}if(e.key==="Escape"){e.preventDefault();e.stopPropagation();finish(false);}};
 input.onblur=()=>finish(true);
}
async function refreshSidebar(change){
 const version=++sidebarVersion,query=el("search").value.trim();
 try{
   const options=change?{method:"POST",headers:{"Content-Type":"application/json","X-CSRF-Token":yii.getCsrfToken()},body:JSON.stringify(change)}:{};
   const r=await fetch("/ai-panel/sidebar?q="+encodeURIComponent(query),options);
   if(!r.ok){
    // Why the service refused (a busy chat, an archived project) stays under the composer: the list is redrawn at once.
    const refusal=change?(await r.json().catch(()=>({}))).error:null;
    if(refusal)el("status").textContent=refusal;
    throw Error("Не удалось обновить список чатов.");
   }
   const data=await r.json();
   if(data.moved?.message)el("status").textContent=data.moved.message;
   if(version===sidebarVersion)drawSidebar(data,query);
   // While any chat works, refresh the list so background chats show their state.
   clearTimeout(sidebarTimer);
   if(panel.open && data.chats.some(c=>c.working))sidebarTimer=setTimeout(()=>refreshSidebar(),3000);
 }catch(error){if(version===sidebarVersion){sidebarSignature="";el("listStatus").textContent="Не удалось обновить список чатов.";}}
}
async function changeSidebar(change){
 if(updatingSidebar)return;
 updatingSidebar=true;
 try{await refreshSidebar(change);}finally{
  updatingSidebar=false;await refreshSidebar();
  if(change.project!==undefined && change.id===chatId){const text=el("status").textContent;await refreshChat();if(text)el("status").textContent=text;}
 }
}
el("search").oninput=()=>{
 ++sidebarVersion;clearTimeout(searchTimer);searchTimer=setTimeout(()=>refreshSidebar(),170);
};
el("group").onchange=()=>changeSidebar({id:chatId,project:Number(el("group").value)||null});
function appendLinks(target,value){
  let cursor=0;
  for(const match of value.matchAll(/\[([^\]\n]+)\]\(((?:https?:\/\/|\/(?!\/))[^\s"<>)]*)\)|(?<![\w/:])(?:\*\*)?((?:https?:\/\/|\/(?!\/))[\w%~?&=#./-]+)(?:\*\*)?/g)){
    const href=match[2] || match[3];
    let url;
    try{url=new URL(href,location.origin);}catch{continue;}
    if(url.origin!==location.origin)continue;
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
 el("messages").append(live);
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
const actionNouns=[["cms_ai_site_drafts","черновики страниц сайта"],["cms_ai_task","задачу"],["page_css","оформление страницы"],
 ["cms_comm_chat_reply","ответ в чат"],["cms_comm_draft","черновик письма"],["cms_comm_campaign","рассылку"],["cms_content_element","публикацию"],
 ["cms_tree","раздел сайта"],["cms_task","задачу"],["cms_company","компанию"],["cms_lead","сделку"],["cms_deal","услугу"],["cms_project","проект"],["cms_proposal","предложение"]];
const argLabels={name:"Название",title:"Название",description:"Описание",cms_company_id:"Компания №",company_id:"Компания №",executor_id:"Исполнитель №",
 cms_project_id:"Проект №",cms_deal_id:"Услуга №",service_id:"Услуга №",cms_lead_id:"Сделка №",plan_start_at:"Начало",plan_end_at:"Срок",status:"Статус",
 text:"Текст",subject:"Тема",id:"Запись №",pid:"Родительский раздел №",parent_id:"Родительский раздел №",code:"Адрес",css:"CSS",
 description_short:"Краткое описание",description_full:"Полное описание",price:"Цена",active:"Активна"};
function describePending(p){
 const verb=actionVerbs.find(([re])=>re.test(p.tool))?.[1]||"Выполнить";
 const noun=actionNouns.find(([prefix])=>p.tool.startsWith(prefix))?.[1]||"действие в CRM";
 const rows=[];
 const add=(key,value)=>{
  if(key==="request_key" || value===null || value===undefined || value==="")return;
  if(typeof value==="object" && !Array.isArray(value)){for(const [k,v] of Object.entries(value))add(k,v);return;}
  const shown=Array.isArray(value)?value.map(v=>typeof v==="object"?JSON.stringify(v):String(v)).join(", "):String(value);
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
 box.querySelector("strong").textContent=title;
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
 el("stop").hidden=!working;
 el("stop").disabled=!!run?.cancelRequested;
 const editor=panel.querySelector("[data-sx-rte-editor]");
 if(editor)editor.dataset.placeholder=working?"Следующее сообщение встанет в очередь…":"Напишите сообщение…";
 renderQueue();
}
// One queued message, as in the desktop app: it is sent when the current run ends.
let queued=null;
function renderQueue(){
 el("queue").hidden=!queued;
 el("queueSend").hidden=!queued || !!queued.uploads.length || !active(run) || !!run?.cancelRequested;
 el("queueText").textContent=queued?(queued.message||"Прикреплённые файлы: "+queued.uploads.length):"";
}
function flushQueue(){
 if(!queued || active(run) || pending || busy)return;
 // Refused by the balance: the message stays queued with the reason, the employee removes it or waits.
 if(!current?.limitNotice && unitsRefusal()){el("status").textContent=el("limit").hidden?unitsRefusal():"";return;}
 const next=queued;queued=null;renderQueue();
 sendMessage(next.message,next.uploads);
}
// Send the queued message into the working run: the agent takes it into account at its next step.
el("queueSend").onclick=()=>{
 if(!queued || !active(run))return;
 const next=queued;
 action(async()=>{
  try{await call("steer",{chatId,runId:run.id,message:next.message});queued=null;renderQueue();await open({chat:chatId});}
  catch(e){renderQueue();throw e;}
 });
};
el("queueCancel").onclick=()=>{
 if(!queued)return;
 const editor=panel.querySelector("[data-sx-rte-editor]");
 if(!editor.innerText.trim())editor.textContent=queued.message;
 queued=null;renderQueue();editor.focus();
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
function render(data){
 const former=projectId();
 current=data;
 // Files and memory of the side panel belong to the chat's project: another project — another list.
 if(former!==projectId()){el("project").open=false;if(fm.scope==="project"){fm.items=[];fm.file=null;fm.cwd="";fm.trashView=false;fmLoad();}}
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
 const follow=chatId!==data.chatId || scroll.scrollHeight-scroll.scrollTop-scroll.clientHeight<80;
 if(chatId!==data.chatId)seenAnswer=0;
 const newAnswer=chatId===data.chatId && seenAnswer>0;
 const otherChat=chatId!==data.chatId;
 chatId=data.chatId;
 // The drawer of files follows the open chat: its draft and changes are another chat's now.
 if(otherChat && fm.box && !fm.box.hidden)fmScope(fm.scope);
 el("title").textContent=data.chatId?data.title:"Новый чат";
 refreshSidebar();
 el("messages").replaceChildren();
 for(const entry of data.history){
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
 el("context").textContent=[data.company?"Компания №"+data.company:"",profile].filter(Boolean).join(" · ");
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
   const finished=active(run) && !active(data.run);
   run=data.run;
   if(data.events.length){lastEventId=data.events.at(-1).id;renderActivity(data.events.filter(e=>e.run===run?.id),false);}
   renderRun();
   if(finished){await open({chat:expected});flushQueue();refreshUsage();return;}
   if(active(run))poll();
  }catch{el("job").textContent="Не удалось обновить ход работы. Повторяю…";pollTimer=setTimeout(poll,3000);}
 },1000);
}
async function action(fn){
 if(busy)return;
 busy=true;
 for(const b of panel.querySelectorAll("button,select"))b.disabled=true;
 try{await fn();el("status").textContent="";}
 catch(e){el("status").textContent=e.message;}
 finally{busy=false;for(const b of panel.querySelectorAll("button,select"))b.disabled=false;renderRun();}
}
async function sendMessage(message,uploads){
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
   const result=await call("message",{chatId,engine:el("engine").value,model:el("model").value,effort:el("effort").value,company:context||null,clientKey,message,uploads,project:chatId?undefined:projectId()});
   editor.replaceChildren();el("message").value="";panel.querySelector("[data-sx-attach-list]").replaceChildren();
   await open({chat:result.chatId});
  }catch(e){bubble.remove();throw e;}
 });
}
const toggle=el("toggleChats");
function showChats(open){
 panel.classList.toggle("sx-ai-show-chats",open);
 toggle.setAttribute("aria-expanded",String(open));
}
toggle.onclick=()=>showChats(!panel.classList.contains("sx-ai-show-chats"));
el("newChat").onclick=()=>{
 stopPolling();showChats(false);
 // A new chat keeps the window's common state (rights, limits, project) but nothing of the previous chat: its context, steps.
 render({...current,chatId:null,title:"Новый чат",engine:el("engine").value,history:[],files:[],pending:null,proposal:null,context:null,steps:null,runStats:null,workspace:{...(current?.workspace||{}),changed:null,state:null},run:null,events:[],lastEventId:0,company:context?Number(context):null});
 panel.querySelector("[data-sx-rte-editor]")?.focus();
};
el("chats").onclick=e=>{
 const more=e.target.closest("button[data-more]");
 if(more){e.stopPropagation();if(menu && menu.owner===more)closeMenu();else openMenu(Number(more.dataset.more),more);return;}
 if(e.target.closest(".sx-ai-menu,.sx-ai-rename"))return;
 const button=e.target.closest("button[data-chat]");
 if(!button)return;
 if(Number(button.dataset.chat)===chatId)showChats(false);
 else action(async()=>{await open({chat:Number(button.dataset.chat)});showChats(false);});
};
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
let revision,settingsProject=null;
el("project").ontoggle=async()=>{
 if(!el("project").open)return;
 el("settingsStatus").textContent="";
 if(projectId()===null){
  // A chat without a project has no memory of its own.
  settingsProject=null;el("rules").value=el("skills").value="";el("rules").readOnly=el("skills").readOnly=true;
  el("runMinutes").disabled=true;el("saveRules").hidden=true;el("settingsStatus").textContent="Чат без проекта: память и навыки есть только у проектов.";return;
 }
 try{
  const r=await fetch(endpoint("settings",projectId()?{project:projectId()}:{}));if(!r.ok)throw Error("Не удалось загрузить настройки.");
  const d=await r.json();revision=d.revision;
  el("rules").value=d.instructions;el("skills").value=d.skills;
  const minutes=String(d.runMinutes||60),select=el("runMinutes");
  if(![...select.options].some(o=>o.value===minutes))select.append(new Option(minutes+" минут",minutes));
  select.value=minutes;select.disabled=!d.canManage;
  el("global").textContent=[d.globalRules,...d.globalSkills].join("\n");
  settingsProject=d.project;
  el("saveRules").hidden=!d.canEdit;el("rules").readOnly=el("skills").readOnly=!d.canEdit;
 }catch(e){el("settingsStatus").textContent=e.message;}
};
el("saveRules").onclick=async()=>{
 try{
  const r=await fetch(endpoint("settings"),{method:"POST",headers:{"content-type":"application/json","X-CSRF-Token":yii.getCsrfToken()},body:JSON.stringify({project:settingsProject,revision,instructions:el("rules").value,skills:el("skills").value,runMinutes:Number(el("runMinutes").value)})});
  const d=await r.json();if(!r.ok)throw Error(d.error||"Ошибка сохранения.");
  revision=d.revision;el("settingsStatus").textContent="Настройки сохранены.";
 }catch(e){el("settingsStatus").textContent=e.message;}
};
panel.querySelector("form").onsubmit=async e=>{
 e.preventDefault();
 if (window.sx?.Attachments?.isBusy(e.target)) {el("status").textContent="Дождитесь загрузки файлов.";return;}
 const uploads=Array.from(e.target.querySelectorAll('input[name="uploads[]"]'), input=>input.value);
 if (uploads.length>4) {el("status").textContent="Можно приложить до четырёх файлов.";return;}
 const message=panel.querySelector("[data-sx-rte-editor]").innerText.trim();
 if (message.length>1800){el("status").textContent="Максимальная длина сообщения — 1800 символов.";return;}
 if (!uploads.length && !message)return;
 if (active(run) || pending){
  if(queued){el("status").textContent="В очереди уже есть сообщение. Уберите его или дождитесь ответа.";return;}
  queued={message,uploads};
  panel.querySelector("[data-sx-rte-editor]").replaceChildren();el("message").value="";panel.querySelector("[data-sx-attach-list]").replaceChildren();
  renderQueue();return;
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
el("reject").onclick=()=>action(async()=>{await call("reject",{chatId,id:pending.id});await open({chat:chatId});}).then(flushQueue);
el("stop").onclick=()=>action(async()=>{
 run=await call("cancel",{chatId,runId:run.id});
 if(active(run)){renderRun();poll();}else await open({chat:chatId});
});
document.addEventListener("click",event=>{
 const trigger=event.target.closest("[data-sx-ai-open]");
 if(!trigger)return;
 const company=trigger.dataset.sxAiCompany || document.querySelector("[data-sx-ai-company]")?.dataset.sxAiCompany || "";
 if(!panel.open){document.documentElement.classList.add("sx-ai-open");panel.showModal();panel.getBoundingClientRect();panel.classList.add("is-shown");panel.querySelector("[data-sx-rte-editor]")?.focus({preventScroll:true});
  // How many files the project has, for the side panel row; the window itself reads them when opened.
  if(fm.scope==="project" && (!fm.box || fm.box.hidden))fmLoad();}
 if(company===context && current){
   if(chatId)open({chat:chatId}).catch(e=>el("status").textContent=e.message);
   return;
 }
 context=company;
 el("status").textContent="Открываю переписку…";
 open({company}).then(()=>el("status").textContent="").catch(e=>el("status").textContent=e.message);
});
panel.addEventListener("close",()=>{stopPolling();document.documentElement.classList.remove("sx-ai-open");});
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
