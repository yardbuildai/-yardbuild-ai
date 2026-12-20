const requestCodeForm=document.getElementById('requestCodeForm');
const verifyCodeForm=document.getElementById('verifyCodeForm');
const adminWorkspace=document.getElementById('adminWorkspace');
const adminEmail=document.getElementById('adminEmail');
const adminCode=document.getElementById('adminCode');
const adminMessage=document.getElementById('adminMessage');
const registryMessage=document.getElementById('registryMessage');
const tableBody=document.getElementById('expertsTableBody');
const codeNotice=document.getElementById('codeNotice');
const setMessage=(node,message,isError=false)=>{node.textContent=message;node.classList.toggle('error',isError)};
async function readJson(response){let data={};try{data=await response.json()}catch{}if(!response.ok)throw new Error(data.error||'The request could not be completed.');return data}
function applyRoleAccess(role){
 const canManageWork=['super_admin','admin'].includes(role);
 const canSupport=['super_admin','admin','support'].includes(role);
 const adminManagement=document.getElementById('administratorManagement');
 const assignmentSection=document.getElementById('refreshAssignments')?.closest('.registry');
 const expertRegistry=document.getElementById('refreshExperts')?.closest('.registry');
 const addExpertSection=document.getElementById('createExpertForm')?.closest('.registry');
 const projectSection=document.querySelector('.client-requests');
 const contentNotice=document.getElementById('contentManagerNotice');
 const auditSection=document.getElementById('auditLogSection');
 if(adminManagement)adminManagement.hidden=role!=='super_admin';
 if(assignmentSection)assignmentSection.hidden=!canManageWork;
 if(expertRegistry)expertRegistry.hidden=!canManageWork;
 if(addExpertSection)addExpertSection.hidden=!canManageWork;
 if(projectSection)projectSection.hidden=!canSupport;
 if(contentNotice)contentNotice.hidden=role!=='content_manager';
 if(auditSection)auditSection.hidden=!['super_admin','admin'].includes(role);
 const uploadForm=document.getElementById('adminProjectUploadForm');
 if(uploadForm)uploadForm.hidden=!canManageWork;
 const replyForm=document.getElementById('clientRequestReplyForm');
 if(replyForm)replyForm.hidden=!canSupport;
}
function showWorkspace(admin){
 window.currentAdminRole=admin.role;
 requestCodeForm.hidden=true;verifyCodeForm.hidden=true;adminWorkspace.hidden=false;
 document.getElementById('adminIntro').hidden=true;
 document.getElementById('adminIdentity').textContent=admin.email;
 document.getElementById('adminRole').textContent='Role: '+admin.role;
 setMessage(adminMessage,'');
 applyRoleAccess(admin.role);
 loadAdministrators();
 if(['super_admin','admin'].includes(admin.role)){
  loadExperts();
  loadAssignments();
 }
 if(['super_admin','admin'].includes(admin.role))loadAuditLog();
 if(['super_admin','admin','support'].includes(admin.role))loadClientRequests();
}
function showLogin(){
 // All sign-ins begin at the site's single Personal Cabinet entry point.
 window.location.replace('/#account');
}

async function loadAssignments(){
 const requestSelect=document.getElementById('assignmentRequest');
 const expertSelect=document.getElementById('assignmentExpert');
 const message=document.getElementById('assignmentMessage');
 if(!requestSelect||!expertSelect)return;
 requestSelect.replaceChildren();expertSelect.replaceChildren();setMessage(message,'');
 try{
  const data=await readJson(await fetch('/api/admin/assignments',{credentials:'same-origin',cache:'no-store'}));
  const requests=Array.isArray(data.requests)?data.requests:[];
  const experts=Array.isArray(data.experts)?data.experts:[];
  const requestPlaceholder=document.createElement('option');requestPlaceholder.value='';requestPlaceholder.textContent='Select an unassigned request';requestSelect.append(requestPlaceholder);
  requests.filter(item=>!item.expert_id).forEach(item=>{
   const option=document.createElement('option');option.value=item.id;
   option.textContent=(displayProjectNumber(item)?displayProjectNumber(item)+' · ':'')+item.title+' · '+item.status+' · '+item.created_at;
   requestSelect.append(option);
  });
  const expertPlaceholder=document.createElement('option');expertPlaceholder.value='';expertPlaceholder.textContent='Select an active expert';expertSelect.append(expertPlaceholder);
  experts.forEach(item=>{const option=document.createElement('option');option.value=item.id;option.textContent=item.full_name+' · '+item.email;expertSelect.append(option)});
  if(!requests.some(item=>!item.expert_id)){
   const option=document.createElement('option');option.value='';option.textContent='No unassigned requests';option.disabled=true;requestSelect.append(option);
  }
  if(!experts.length){
   const option=document.createElement('option');option.value='';option.textContent='No active experts';option.disabled=true;expertSelect.append(option);
  }
 }catch(error){setMessage(message,error.message,true)}
}
function displayProjectNumber(item){
 return String(item?.project_number||'').trim();
}
function projectUploaderLabel(doc){
 const value=String(doc.uploaded_by_id||'');
 if(value.startsWith('admin:'))return 'Uploaded by admin';
 if(value.startsWith('expert:'))return 'Uploaded by expert';
 return 'Uploaded by client';
}
async function loadClientRequests(){
 const body=document.getElementById('clientRequestsTableBody');
 if(!body)return;
 body.replaceChildren();const loading=document.createElement('tr');const cell=document.createElement('td');cell.colSpan=5;cell.textContent='Loading client projects…';loading.append(cell);body.append(loading);
 const message=document.getElementById('clientRequestsMessage');setMessage(message,'');
 document.getElementById('clientRequestDetails').hidden=true;
 try{
  const data=await readJson(await fetch('/api/admin/requests',{credentials:'same-origin',cache:'no-store'}));
  body.replaceChildren();
  const requests=Array.isArray(data.requests)?data.requests:[];
  if(!requests.length){const row=document.createElement('tr');const empty=document.createElement('td');empty.colSpan=5;empty.textContent='No client projects have been received yet.';row.append(empty);body.append(row);return}
  for(const item of requests){
   const row=document.createElement('tr');
   const title=document.createElement('td');const open=document.createElement('button');open.type='button';open.className='request-open-button';open.textContent=(displayProjectNumber(item)?displayProjectNumber(item)+' · ':'')+(item.title||'Untitled project');open.addEventListener('click',()=>showClientRequest(item.id));title.append(open);
   const client=document.createElement('td');client.textContent=item.customer_email||'—';
   const status=document.createElement('td');const pill=document.createElement('span');pill.className='status-pill '+String(item.status||'').toLowerCase();pill.textContent=item.status||'Unknown';status.append(pill);
   const expert=document.createElement('td');expert.textContent=item.expert_name||'Not assigned';
   const updated=document.createElement('td');updated.textContent=item.updated_at||item.created_at||'—';
   row.append(title,client,status,expert,updated);body.append(row);
  }
 }catch(error){body.replaceChildren();setMessage(message,error.message,true)}
}
async function showClientRequest(requestId){
 const panel=document.getElementById('clientRequestDetails');
 const message=document.getElementById('clientRequestsMessage');
 panel.hidden=false;setMessage(message,'Loading project…');
 try{
  const data=await readJson(await fetch('/api/admin/requests/'+encodeURIComponent(requestId),{credentials:'same-origin',cache:'no-store'}));
  const item=data.request;
  document.getElementById('clientRequestTitle').textContent=(displayProjectNumber(item)?displayProjectNumber(item)+' · ':'')+(item.title||'Client project');
  document.getElementById('clientRequestMeta').textContent=(item.customer_email||'')+' · Created '+(item.created_at||'');
  document.getElementById('clientRequestStatus').textContent=item.status||'Unknown';
  document.getElementById('clientRequestStatus').className='status-pill '+String(item.status||'').toLowerCase();
  document.getElementById('clientRequestDescription').textContent=item.description||'No description provided.';
  document.getElementById('clientRequestAssignment').textContent=data.assignment?'Assigned to: '+data.assignment.expert_name+' ('+data.assignment.expert_email+') · '+data.assignment.status:'No expert assigned yet.';
  const docs=document.getElementById('clientRequestDocuments');docs.replaceChildren();
  const documents=Array.isArray(data.documents)?data.documents:[];
  if(!documents.length)docs.textContent='No attachments.';
  const gallery=document.createElement('div');gallery.className='photo-gallery';
  for(const doc of documents){
   const url='/api/admin/requests/'+encodeURIComponent(requestId)+'/documents/'+encodeURIComponent(doc.id);
   if(String(doc.mime_type||'').startsWith('image/')){
    const card=document.createElement('a');card.className='photo-card';card.href=url;card.target='_blank';card.rel='noopener';card.title='Open full-size image: '+doc.file_name;
    const image=document.createElement('img');image.className='request-photo';image.src=url;image.alt=doc.file_name||'Client uploaded photo';image.loading='eager';image.decoding='async';
    image.addEventListener('error',()=>{card.classList.add('photo-error');image.remove();const fallback=document.createElement('span');fallback.textContent='Preview unavailable — open photo';card.append(fallback)});
    const caption=document.createElement('span');caption.className='photo-caption';caption.textContent=(doc.file_name||'Photo')+' · '+projectUploaderLabel(doc);
    card.append(image,caption);gallery.append(card);
   }else{
    const link=document.createElement('a');link.className='document-link';link.href=url;link.textContent=doc.file_name+' · '+Math.ceil((doc.file_size||0)/1024)+' KB · '+projectUploaderLabel(doc);link.target='_blank';link.rel='noopener';docs.append(link);
   }
  }
  if(gallery.childElementCount)docs.prepend(gallery);
  const messages=document.getElementById('clientRequestMessages');messages.replaceChildren();
  for(const entry of (Array.isArray(data.messages)?data.messages:[])){
   const bubble=document.createElement('article');bubble.className='conversation-message '+(entry.sender_type==='expert'?'from-expert':entry.sender_type==='admin'||entry.sender_type==='team'?'from-admin':entry.sender_type==='system'?'from-system':'from-customer');
   const label=document.createElement('strong');label.textContent=entry.sender_type==='expert'?'Expert'+(entry.sender_name?' · '+entry.sender_name:''):entry.sender_type==='admin'||entry.sender_type==='team'?'Administrator':entry.sender_type==='system'?'YARD BUILD AI':'Client';
   const body=document.createElement('p');body.textContent=entry.message||'';
   const time=document.createElement('time');time.textContent=entry.created_at||'';
   bubble.append(label,body,time);messages.append(bubble);
  }
  requestAnimationFrame(()=>{messages.scrollTop=messages.scrollHeight;});
  document.getElementById('clientRequestReplyForm').dataset.requestId=requestId;
  document.getElementById('clientRequestReply').value='';
  setMessage(document.getElementById('clientRequestReplyMessage'),'');
  setMessage(message,'');
  panel.scrollIntoView({behavior:'smooth',block:'start'});
 }catch(error){setMessage(message,error.message,true)}
}

function csvValues(value){return Array.isArray(value)?value.join(', '):''}
function openExpertProfile(expert){
 const panel=document.getElementById('expertProfileEditor');
 panel.hidden=false;
 panel.dataset.expertId=expert.id;
 document.getElementById('expertProfileHeading').textContent='Edit profile · '+(expert.full_name||expert.email);
 document.getElementById('editExpertName').value=expert.full_name||'';
 document.getElementById('editExpertEmail').value=expert.email||'';
 document.getElementById('editExpertPhone').value=expert.phone||'';
 document.getElementById('editExpertSpecializations').value=csvValues(expert.specializations);
 document.getElementById('editExpertQualification').value=expert.qualification||'';
 document.getElementById('editExpertExperience').value=expert.experience_years??'';
 document.getElementById('editExpertLanguages').value=csvValues(expert.languages);
 document.getElementById('editExpertServiceAreas').value=csvValues(expert.service_areas);
 document.getElementById('editExpertAvailability').value=expert.availability_status||'unknown';
 document.getElementById('editExpertWorkload').value=expert.workload_capacity??'';
 document.getElementById('expertPerformanceSummary').textContent='Completed projects: '+(expert.completed_jobs??0)+' · Average rating: '+(expert.rating_average==null?'Not rated':Number(expert.rating_average).toFixed(1)+'/5')+'. These metrics are read-only.';
 setMessage(document.getElementById('expertProfileMessage'),'');
 panel.scrollIntoView({behavior:'smooth',block:'start'});
}
document.getElementById('closeExpertProfile').addEventListener('click',()=>{
 document.getElementById('expertProfileEditor').hidden=true;
});
document.getElementById('expertProfileForm').addEventListener('submit',async event=>{
 event.preventDefault();
 const form=event.currentTarget;
 const panel=document.getElementById('expertProfileEditor');
 const expertId=panel.dataset.expertId;
 if(!expertId)return;
 const button=form.querySelector('button[type="submit"]');
 const message=document.getElementById('expertProfileMessage');
 const list=id=>document.getElementById(id).value.split(',').map(value=>value.trim()).filter(Boolean);
 const payload={
  full_name:document.getElementById('editExpertName').value.trim(),
  email:document.getElementById('editExpertEmail').value.trim(),
  phone:document.getElementById('editExpertPhone').value.trim(),
  specializations:list('editExpertSpecializations'),
  qualification:document.getElementById('editExpertQualification').value.trim(),
  experience_years:document.getElementById('editExpertExperience').value,
  languages:list('editExpertLanguages'),
  service_areas:list('editExpertServiceAreas'),
  availability_status:document.getElementById('editExpertAvailability').value,
  workload_capacity:document.getElementById('editExpertWorkload').value
 };
 button.disabled=true;setMessage(message,'Saving expert profile…');
 try{
  await readJson(await fetch('/api/admin/experts/'+encodeURIComponent(expertId),{
   method:'PATCH',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify(payload)
  }));
  setMessage(message,'Expert profile saved.');
  await loadExperts();
  const updated=await readJson(await fetch('/api/admin/experts',{credentials:'same-origin',cache:'no-store'}));
  const saved=(updated.experts||[]).find(item=>item.id===expertId);
  if(saved)openExpertProfile(saved);
 }catch(error){setMessage(message,error.message,true)}
 finally{button.disabled=false}
});

async function loadExperts(){
 tableBody.replaceChildren();const loading=document.createElement('tr');const cell=document.createElement('td');cell.colSpan=5;cell.textContent='Loading experts…';loading.append(cell);tableBody.append(loading);
 setMessage(registryMessage,'');
 try{
  const response=await fetch('/api/admin/experts',{credentials:'same-origin',cache:'no-store'});
  if(response.status===401){showLogin();throw new Error('Your administrator session has expired. Please sign in again.')}
  const data=await readJson(response);
  tableBody.replaceChildren();
  const experts=Array.isArray(data.experts)?data.experts:[];
  if(!experts.length){const row=document.createElement('tr');const empty=document.createElement('td');empty.colSpan=5;empty.textContent='No experts have been added yet.';row.append(empty);tableBody.append(row);return}
  for(const expert of experts){
   const row=document.createElement('tr');
   const name=document.createElement('td');name.textContent=expert.full_name||'—';
   const email=document.createElement('td');email.textContent=expert.email||'—';
   const special=document.createElement('td');special.textContent=Array.isArray(expert.specializations)&&expert.specializations.length?expert.specializations.join(', '):'—';
   const status=document.createElement('td');const pill=document.createElement('span');pill.className='status-pill '+String(expert.status||'').toLowerCase();pill.textContent=expert.status||'Unknown';status.append(pill);
   const actions=document.createElement('td');
   const profileButton=document.createElement('button');profileButton.type='button';profileButton.className='secondary-button';profileButton.textContent='Edit profile';
   profileButton.addEventListener('click',()=>openExpertProfile(expert));
   actions.append(profileButton);
   if(expert.status==='invited'&&expert.invitation_accepted_at){
    const approveButton=document.createElement('button');approveButton.type='button';approveButton.className='secondary-button';approveButton.textContent='Approve & activate';
    approveButton.addEventListener('click',async()=>{
     approveButton.disabled=true;setMessage(registryMessage,'');
     try{
      await readJson(await fetch('/api/admin/experts/'+encodeURIComponent(expert.id),{method:'PATCH',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify({status:'active'})}));
      setMessage(registryMessage,'Expert profile approved and activated.');
      await loadExperts();
     }catch(error){setMessage(registryMessage,error.message,true);approveButton.disabled=false}
    });
    actions.append(approveButton);
   }else if(['draft','invited'].includes(expert.status)){
    const inviteButton=document.createElement('button');inviteButton.type='button';inviteButton.className='secondary-button';inviteButton.textContent=expert.status==='invited'?'Resend invitation':'Send invitation';
    inviteButton.addEventListener('click',async()=>{
     inviteButton.disabled=true;setMessage(registryMessage,'');
     try{
      const result=await readJson(await fetch('/api/admin/experts/'+encodeURIComponent(expert.id)+'/invite',{method:'POST',credentials:'same-origin'}));
      setMessage(registryMessage,result.message||'Invitation sent.');
      await loadExperts();
     }catch(error){setMessage(registryMessage,error.message,true);inviteButton.disabled=false}
    });
    actions.append(inviteButton);
   }else{actions.textContent='—'}
   row.append(name,email,special,status,actions);tableBody.append(row);
  }
 }catch(error){tableBody.replaceChildren();setMessage(registryMessage,error.message,true)}
}

async function loadAdministrators(){
 const section=document.getElementById('administratorManagement');
 const body=document.getElementById('administratorsTableBody');
 if(!section||!body)return;
 section.hidden=window.currentAdminRole!=='super_admin';
 if(section.hidden)return;
 body.replaceChildren();const loading=document.createElement('tr');const cell=document.createElement('td');cell.colSpan=4;cell.textContent='Loading administrators…';loading.append(cell);body.append(loading);
 const message=document.getElementById('administratorsMessage');setMessage(message,'');
 try{
  const data=await readJson(await fetch('/api/admin/administrators',{credentials:'same-origin',cache:'no-store'}));
  body.replaceChildren();
  for(const item of (Array.isArray(data.administrators)?data.administrators:[])){
   const row=document.createElement('tr');
   const email=document.createElement('td');email.textContent=item.email;
   const roleCell=document.createElement('td');
   if(item.email.toLowerCase()===document.getElementById('adminIdentity').textContent.toLowerCase()){
    roleCell.textContent=item.role+' (you)';
   }else{
    const role=document.createElement('select');role.className='admin-inline-select';
    [['admin','Administrator'],['support','Support'],['content_manager','Content manager']].forEach(([value,label])=>{const option=document.createElement('option');option.value=value;option.textContent=label;role.append(option)});
    role.value=item.role==='super_admin'?'admin':item.role;
    role.disabled=item.status==='revoked';
    role.addEventListener('change',async()=>{try{await updateAdministrator(item.email,{role:role.value});setMessage(message,'Administrator role updated.');await loadAdministrators()}catch(error){setMessage(message,error.message,true);role.value=item.role}});
    roleCell.append(role);
   }
   const status=document.createElement('td');const pill=document.createElement('span');pill.className='status-pill '+item.status;pill.textContent=item.status;status.append(pill);
   const actions=document.createElement('td');
   if(item.email.toLowerCase()!==document.getElementById('adminIdentity').textContent.toLowerCase()){
    const button=document.createElement('button');button.type='button';button.className='secondary-button';button.textContent=item.status==='revoked'?'Restore access':item.status==='active'?'Revoke access':'Activate';
    button.addEventListener('click',async()=>{button.disabled=true;try{await updateAdministrator(item.email,{status:item.status==='revoked'?'pending':item.status==='active'?'revoked':'active'});setMessage(message,item.status==='active'?'Administrator access revoked.':'Administrator status updated.');await loadAdministrators()}catch(error){setMessage(message,error.message,true);button.disabled=false}});
    actions.append(button);
   }else{actions.textContent='Protected'}
   row.append(email,roleCell,status,actions);body.append(row);
  }
  if(!body.childElementCount){const row=document.createElement('tr');const empty=document.createElement('td');empty.colSpan=4;empty.textContent='No administrators found.';row.append(empty);body.append(row)}
 }catch(error){body.replaceChildren();setMessage(message,error.message,true)}
}

function auditRoleLabel(value){
 const labels={super_admin:"Super administrator / Суперадминистратор",admin:"Administrator / Администратор",support:"Support / Поддержка",content_manager:"Content manager / Контент-менеджер",customer:"Client / Клиент",expert:"Expert / Эксперт"};
 return labels[String(value||"").toLowerCase()]||String(value||"—").replaceAll("_"," ");
}
function auditStatusLabel(value){
 const labels={active:"Active / Активен",pending:"Pending / Ожидает активации",revoked:"Revoked / Доступ отозван",success:"Successful / Успешно",denied:"Denied / Отклонено",error:"Error / Ошибка"};
 return labels[String(value||"").toLowerCase()]||String(value||"—").replaceAll("_"," ");
}
function auditActionLabel(action){
 const labels={
  admin_login:["Administrator signed in","Вход администратора"],
  admin_otp_requested:["Sign-in code requested","Запрошен код входа"],
  admin_otp_verify:["Sign-in code verification","Проверка кода входа"],
  admin_otp_send:["Sign-in code email","Отправка кода входа"],
  administrator_created:["Administrator added","Добавлен администратор"],
  administrator_updated:["Administrator access changed","Изменены права администратора"],
  expert_created:["Expert profile created","Создан профиль эксперта"],
  expert_invited:["Expert invitation sent","Отправлено приглашение эксперту"],
  invitation_accepted:["Expert invitation accepted","Эксперт принял приглашение"],
  expert_approved:["Expert approved","Эксперт подтверждён"],
  project_assigned:["Project assigned to expert","Проект назначен эксперту"],
  client_request_reply:["Reply sent to client","Отправлен ответ клиенту"],
  admin_project_document_uploaded:["Project document uploaded","В проект загружен документ"]
 };
 const pair=labels[String(action||"")];
 return pair||[String(action||"Unknown action").replaceAll("_"," ").replace(/\b\w/g,c=>c.toUpperCase()),"Техническое событие"];
}
function auditMetadataLabel(key){
 const labels={email:"Administrator / Администратор",previousRole:"Previous role / Прежняя роль",role:"New role / Новая роль",previousStatus:"Previous status / Прежний статус",status:"New status / Новый статус",expertId:"Expert ID / ID эксперта",invitationId:"Invitation ID / ID приглашения",customerAccountId:"Customer account ID / ID аккаунта клиента",requestId:"Project ID / ID проекта",providerStatus:"Mail provider status / Статус почтового сервиса"};
 return labels[key]||String(key).replaceAll("_"," ").replace(/\b\w/g,c=>c.toUpperCase());
}
function auditMetadataValue(key,value){
 if(value===null||value===undefined||value==="")return "—";
 if(key==="role"||key==="previousRole")return auditRoleLabel(value);
 if(key==="status"||key==="previousStatus")return auditStatusLabel(value);
 if(typeof value==="boolean")return value?"Yes / Да":"No / Нет";
 if(typeof value==="object")return JSON.stringify(value);
 return String(value);
}
function appendAuditDetails(cell,item,actionPair){
 let metadata=null;
 if(item.metadata_json){
  try{metadata=typeof item.metadata_json==="string"?JSON.parse(item.metadata_json):item.metadata_json}catch{}
 }
 const summary=document.createElement("div");
 summary.className="audit-summary";
 let summaryText=actionPair[0];
 if(metadata&&typeof metadata==="object"){
  if(metadata.email)summaryText+=" · "+metadata.email;
  if(metadata.previousStatus&&metadata.status)summaryText+=" · "+auditStatusLabel(metadata.previousStatus)+" → "+auditStatusLabel(metadata.status);
  else if(metadata.status)summaryText+=" · "+auditStatusLabel(metadata.status);
  if(metadata.previousRole&&metadata.role)summaryText+=" · "+auditRoleLabel(metadata.previousRole)+" → "+auditRoleLabel(metadata.role);
  else if(metadata.role)summaryText+=" · "+auditRoleLabel(metadata.role);
 }
 summary.textContent=summaryText;
 cell.append(summary);
 if(metadata&&typeof metadata==="object"&&Object.keys(metadata).length){
  const more=document.createElement("details");more.className="audit-more";
  const toggle=document.createElement("summary");toggle.textContent="More details / Подробнее";more.append(toggle);
  const list=document.createElement("dl");list.className="audit-meta-list";
  for(const [key,value] of Object.entries(metadata)){
   const term=document.createElement("dt");term.textContent=auditMetadataLabel(key);
   const detail=document.createElement("dd");detail.textContent=auditMetadataValue(key,value);
   list.append(term,detail);
  }
  more.append(list);
  const raw=document.createElement("details");raw.className="audit-raw";
  const rawToggle=document.createElement("summary");rawToggle.textContent="Technical data / Технические данные";raw.append(rawToggle);
  const pre=document.createElement("pre");pre.textContent=JSON.stringify(metadata,null,2);raw.append(pre);
  more.append(raw);cell.append(more);
 }else if(item.metadata_json){
  const fallback=document.createElement("details");fallback.className="audit-raw";
  const toggle=document.createElement("summary");toggle.textContent="Technical data / Технические данные";fallback.append(toggle);
  const pre=document.createElement("pre");pre.textContent=String(item.metadata_json);fallback.append(pre);cell.append(fallback);
 }else{
  const empty=document.createElement("span");empty.className="audit-empty";empty.textContent="No additional details / Нет дополнительных сведений";cell.append(empty);
 }
}
async function loadAuditLog(){
 const section=document.getElementById('auditLogSection');
 const body=document.getElementById('auditLogTableBody');
 const message=document.getElementById('auditLogMessage');
 if(!section||section.hidden||!body)return;
 body.replaceChildren();
 const loading=document.createElement('tr');const cell=document.createElement('td');cell.colSpan=6;cell.textContent='Loading activity…';loading.append(cell);body.append(loading);
 setMessage(message,'');
 const params=new URLSearchParams({limit:'100'});
 const actor=document.getElementById('auditActorFilter').value.trim();
 const outcome=document.getElementById('auditOutcomeFilter').value;
 if(actor)params.set('actor',actor);
 if(outcome)params.set('outcome',outcome);
 try{
  const data=await readJson(await fetch('/api/admin/audit?'+params.toString(),{credentials:'same-origin',cache:'no-store'}));
  body.replaceChildren();
  const events=Array.isArray(data.events)?data.events:[];
  if(!events.length){const row=document.createElement('tr');const empty=document.createElement('td');empty.colSpan=6;empty.textContent='No matching administrator activity found.';row.append(empty);body.append(row);return}
  for(const item of events){
   const row=document.createElement('tr');
   const date=document.createElement('td');date.textContent=item.created_at||'—';
   const email=document.createElement('td');email.textContent=item.actor_email||'System / Система';
   const role=document.createElement('td');role.textContent=auditRoleLabel(item.actor_role);
   const action=document.createElement('td');
   const actionPair=auditActionLabel(item.action);
   const actionTitle=document.createElement('div');actionTitle.className='audit-action-title';actionTitle.textContent=actionPair[0];
   const actionSub=document.createElement('div');actionSub.className='audit-action-subtitle';actionSub.textContent=actionPair[1]+' · '+String(item.action||'').replaceAll('_',' ');
   action.append(actionTitle,actionSub);
   const outcomeCell=document.createElement('td');const badge=document.createElement('span');badge.className='audit-outcome '+String(item.outcome||'').toLowerCase();badge.textContent=auditStatusLabel(item.outcome);outcomeCell.append(badge);
   const details=document.createElement('td');details.className='audit-details';appendAuditDetails(details,item,actionPair);
   row.append(date,email,role,action,outcomeCell,details);body.append(row);
  }
 }catch(error){body.replaceChildren();setMessage(message,error.message,true)}
}

async function updateAdministrator(email,changes){
 await readJson(await fetch('/api/admin/administrators/'+encodeURIComponent(email),{method:'PATCH',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify(changes)}));
}

document.getElementById('refreshAdministrators').addEventListener('click',loadAdministrators);
document.getElementById('refreshAuditLog').addEventListener('click',loadAuditLog);
document.getElementById('applyAuditFilters').addEventListener('click',loadAuditLog);
document.getElementById('createAdministratorForm').addEventListener('submit',async event=>{
 event.preventDefault();const form=event.currentTarget;const button=form.querySelector('button[type=\"submit\"]');const message=document.getElementById('createAdministratorMessage');
 button.disabled=true;setMessage(message,'');
 try{const data=await readJson(await fetch('/api/admin/administrators',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify({email:document.getElementById('newAdminEmail').value.trim(),role:document.getElementById('newAdminRole').value})}));setMessage(message,data.message||'Administrator added.');form.reset();await loadAdministrators()}
 catch(error){setMessage(message,error.message,true)}finally{button.disabled=false}
});
requestCodeForm.addEventListener('submit',async event=>{
 event.preventDefault();setMessage(adminMessage,'');
 const button=requestCodeForm.querySelector('button[type="submit"]');button.disabled=true;
 try{
  const data=await readJson(await fetch('/api/admin/request-code',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify({email:adminEmail.value.trim()})}));
  codeNotice.textContent=data.message||'If authorised, a sign-in code has been sent.';
  requestCodeForm.hidden=true;verifyCodeForm.hidden=false;adminCode.focus();
 }catch(error){setMessage(adminMessage,error.message,true)}finally{button.disabled=false}
});
verifyCodeForm.addEventListener('submit',async event=>{
 event.preventDefault();setMessage(adminMessage,'');
 const button=verifyCodeForm.querySelector('button[type="submit"]');button.disabled=true;
 try{
  const data=await readJson(await fetch('/api/admin/verify-code',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify({email:adminEmail.value.trim(),code:adminCode.value.trim()})}));
  if(!data.admin)throw new Error('The server did not return an administrator session.');
  showWorkspace(data.admin);
 }catch(error){setMessage(adminMessage,error.message,true)}finally{button.disabled=false}
});
document.getElementById('changeEmail').addEventListener('click',()=>{verifyCodeForm.hidden=true;requestCodeForm.hidden=false;adminCode.value='';setMessage(adminMessage,'')});
document.getElementById('createExpertForm').addEventListener('submit',async event=>{
 event.preventDefault();
 const form=event.currentTarget;
 const button=form.querySelector('button[type="submit"]');
 const message=document.getElementById('createExpertMessage');
 const payload={
  full_name:document.getElementById('expertName').value.trim(),
  email:document.getElementById('expertEmail').value.trim(),
  phone:document.getElementById('expertPhone').value.trim(),
  specializations:document.getElementById('expertSpecializations').value.split(',').map(value=>value.trim()).filter(Boolean),
  qualification:document.getElementById('expertQualification').value.trim(),
  experience_years:document.getElementById('expertExperience').value,
  languages:document.getElementById('expertLanguages').value.split(',').map(value=>value.trim()).filter(Boolean),
  service_areas:document.getElementById('expertServiceAreas').value.split(',').map(value=>value.trim()).filter(Boolean),
  availability_status:document.getElementById('expertAvailability').value,
  workload_capacity:document.getElementById('expertWorkload').value
 };
 button.disabled=true;setMessage(message,'');
 try{
  const data=await readJson(await fetch('/api/admin/experts',{
   method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',
   body:JSON.stringify(payload)
  }));
  setMessage(message,'Expert profile created. You can now send an invitation from the expert registry.');
  form.reset();await loadExperts();
 }catch(error){setMessage(message,error.message,true)}
 finally{button.disabled=false}
});
document.getElementById('refreshExperts').addEventListener('click',loadExperts);

document.getElementById('assignRequestForm').addEventListener('submit',async event=>{
 event.preventDefault();
 const form=event.currentTarget;const button=form.querySelector('button[type="submit"]');const message=document.getElementById('assignmentMessage');
 const request_id=document.getElementById('assignmentRequest').value;
 const expert_id=document.getElementById('assignmentExpert').value;
 button.disabled=true;setMessage(message,'');
 try{
  const data=await readJson(await fetch('/api/admin/assignments',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify({request_id,expert_id})}));
  setMessage(message,'Request assigned to the expert.');
  await loadAssignments();
 }catch(error){setMessage(message,error.message,true)}
 finally{button.disabled=false}
});
document.getElementById('refreshAssignments').addEventListener('click',loadAssignments);
document.getElementById('refreshClientRequests').addEventListener('click',loadClientRequests);
document.getElementById('clientRequestReplyForm').addEventListener('submit',async event=>{
 event.preventDefault();const form=event.currentTarget;const requestId=form.dataset.requestId;const field=document.getElementById('clientRequestReply');const button=form.querySelector('button[type=\"submit\"]');const message=document.getElementById('clientRequestReplyMessage');
 if(!requestId)return;button.disabled=true;setMessage(message,'');
 try{await readJson(await fetch('/api/admin/requests/'+encodeURIComponent(requestId),{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify({message:field.value.trim()})}));field.value='';setMessage(message,'Reply sent to the client.');await showClientRequest(requestId);await loadClientRequests();}
 catch(error){setMessage(message,error.message,true)}finally{button.disabled=false}
});


document.getElementById('adminProjectUploadForm').addEventListener('submit',async event=>{
 event.preventDefault();
 const form=event.currentTarget;
 const requestId=form.dataset.requestId;
 const input=document.getElementById('adminProjectFile');
 const file=input.files&&input.files[0];
 const button=form.querySelector('button[type="submit"]');
 const message=document.getElementById('adminProjectUploadMessage');
 if(!requestId||!file)return;
 if(file.size>10*1024*1024){setMessage(message,'File exceeds the 10 MB limit.',true);return}
 const body=new FormData();body.append('file',file,file.name);
 button.disabled=true;setMessage(message,'Uploading and encrypting file…');
 try{
  await readJson(await fetch('/api/admin/requests/'+encodeURIComponent(requestId)+'/documents',{method:'POST',credentials:'same-origin',body}));
  input.value='';setMessage(message,'File uploaded to the project.');
  await showClientRequest(requestId);await loadClientRequests();
 }catch(error){setMessage(message,error.message,true)}
 finally{button.disabled=false}
});

document.getElementById('signOutButton').addEventListener('click',async()=>{
 const button=document.getElementById('signOutButton');button.disabled=true;
 try{await readJson(await fetch('/api/admin/logout',{method:'POST',credentials:'same-origin'}));showLogin();setMessage(adminMessage,'You have signed out.')}
 catch(error){setMessage(adminMessage,error.message,true)}finally{button.disabled=false}
});
(async()=>{
 try{const response=await fetch('/api/admin/session',{credentials:'same-origin',cache:'no-store'});if(response.ok){const data=await response.json();if(data.authenticated&&data.admin){showWorkspace(data.admin);return}}}catch{}
 showLogin();
})();
