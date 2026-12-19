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
function showWorkspace(admin){
 requestCodeForm.hidden=true;verifyCodeForm.hidden=true;adminWorkspace.hidden=false;
 document.getElementById('adminIntro').hidden=true;
 document.getElementById('adminIdentity').textContent=admin.email;
 document.getElementById('adminRole').textContent='Role: '+admin.role;
 setMessage(adminMessage,'');
 loadExperts();
 loadAssignments();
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
   option.textContent=item.title+' · '+item.status+' · '+item.created_at;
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
  specializations:document.getElementById('expertSpecializations').value.split(',').map(value=>value.trim()).filter(Boolean)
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

document.getElementById('signOutButton').addEventListener('click',async()=>{
 const button=document.getElementById('signOutButton');button.disabled=true;
 try{await readJson(await fetch('/api/admin/logout',{method:'POST',credentials:'same-origin'}));showLogin();setMessage(adminMessage,'You have signed out.')}
 catch(error){setMessage(adminMessage,error.message,true)}finally{button.disabled=false}
});
(async()=>{
 try{const response=await fetch('/api/admin/session',{credentials:'same-origin',cache:'no-store'});if(response.ok){const data=await response.json();if(data.authenticated&&data.admin){showWorkspace(data.admin);return}}}catch{}
 showLogin();
})();
