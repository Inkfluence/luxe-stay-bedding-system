const icons = {
  washer:'<rect x="4" y="3" width="16" height="18" rx="3"/><circle cx="12" cy="13" r="4"/><path d="M8 6h1m3 0h1m-5 7c2 2 5-2 8 0"/>',
  grid:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  layers:'<path d="m12 3 9 5-9 5-9-5zm-9 9 9 5 9-5M3 16l9 5 9-5"/>',
  plus:'<path d="M12 5v14M5 12h14"/>', history:'<path d="M3 12a9 9 0 1 1 2.6 6.4M3 5v7h7m2-5v5l3 2"/>',
  code:'<path d="m8 6-6 6 6 6m8-12 6 6-6 6m-3-15-2 18"/>',
  check:'<rect x="3" y="3" width="18" height="18" rx="4"/><path d="m7 12 3 3 7-7"/>',
  wind:'<path d="M3 8h12a2.5 2.5 0 1 0-2.5-2.5M3 12h16a2.5 2.5 0 1 1-2.5 2.5M3 16h7a2.5 2.5 0 1 1-2.5 2.5"/>',
  menu:'<path d="M4 6h16M4 12h16M4 18h16"/>'
};
const icon = name => '<svg viewBox="0 0 24 24" aria-hidden="true">'+icons[name]+'</svg>';
document.querySelectorAll('[data-icon]').forEach(el=>el.innerHTML=icon(el.dataset.icon));
const labels = ['Waiting for washing','Washing','Drying','Completed'];
const actions = ['Start washing','Start drying','Mark dried'];
const statusIcons = ['layers','washer','wind','check'];
const pages = {dashboard:'Dashboard',active:'Active laundry',register:'Register bedding',manage:'Manage records',history:'Laundry history',returns:'Return tasks',plan:'Project plan',checklist:'Implementation checklist'};
const phases = [
  ['Foundation',['Create React + TypeScript and ASP.NET Core Web API projects','Set up SQL Server and configure EF Core migrations','Create the six core tables','Configure authentication and define staff and admin permissions']],
  ['Registration and images',['Create the properties and bedding registration endpoints','Build and validate the mobile bedding form','Set up a private Azure Blob container and upload validation','Save image metadata and handle broken or retried uploads']],
  ['Laundry workflow',['Implement the three allowed status transitions and audit entries','Build active list filters and dashboard counts','Add completed history with completion dates and image access','Create a return task when drying finishes and record when bedding reaches the unit']],
  ['Verification and rollout',['Test registration, uploads, invalid transitions and concurrent updates','Verify a completed item disappears from active and persists in history','Test at phone widths with a small set of pilot properties','Deploy the API, apply database migrations and verify backups','Verify repeated drying updates create only one return task and that return completion persists']]
];
const schema = [
 ['Users','UserId (PK), DisplayName, Email (unique), Role, IsActive','Staff identity and permissions.'],
 ['Properties','PropertyId (PK), Name, PropertyCode (unique), IsActive','Each property can have multiple bedding records.'],
 ['BeddingItems','BeddingItemId (PK), PropertyId (FK), RegisteredByUserId (FK), LaundryBatchId (nullable FK), ItemType, Quantity, Description, Status, CreatedAt, CompletedAt, RowVersion','Status belongs to the bedding record. Index status and completion date for active and history queries.'],
 ['ReturnTasks','BeddingItemId (PK and FK), CreatedAt, ReturnedAt','One task per dried bedding record. Get the destination from the linked property.'],
 ['LaundryBatches','LaundryBatchId (PK), Label, CreatedByUserId (FK), CreatedAt, ClosedAt','Optional grouping for items washed or dried together.'],
 ['Images','ImageId (PK), BeddingItemId (FK), BlobKey (unique), ContentType, ByteSize, UploadedAt','Store image bytes in Azure Blob Storage.'],
 ['AuditLog','AuditLogId (PK), BeddingItemId (FK), ActorUserId (FK), Action, FromStatus, ToStatus, OccurredAt','Append an entry for registration and every status change.']
];
const api = [
 ['GET','/api/dashboard','Counts for all four stages.'],
 ['GET','/api/properties','List selectable properties.'],
 ['POST','/api/bedding-items','Register bedding and return its ID.'],
 ['GET','/api/bedding-items?view=active','Search and filter items awaiting completion.'],
 ['GET','/api/bedding-items?view=history','List completed items by completion date.'],
 ['GET','/api/bedding-items/{id}','Retrieve item, images and status history.'],
 ['PATCH','/api/bedding-items/{id}/status','Advance one stage using the current row version.'],
 ['GET','/api/return-tasks','List pending and completed return tasks.'],
 ['PATCH','/api/return-tasks/{beddingItemId}','Record that bedding has been returned to its unit.'],
 ['POST','/api/bedding-items/{id}/images','Accept validated multipart uploads.'],
 ['GET','/api/bedding-items/{id}/images/{imageId}','Authorize and serve an image or issue a short-lived link.'],
 ['POST','/api/laundry-batches','Create a grouping for machine loads.']
];
const main = document.querySelector('#main');
const safe = value => String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const request = indexedDB.open('laundry-workspace');
const database = new Promise((resolve,reject)=>{
  request.onupgradeneeded = ()=>{
    const db = request.result;
    db.createObjectStore('items',{keyPath:'id'});
    db.createObjectStore('tasks',{keyPath:'id'});
  };
  request.onsuccess=()=>{
    const db = request.result;
    db.onversionchange=()=>db.close();

    // Remove only the five built-in demo records before rendering the app.
    const cleanup = db.transaction('items','readwrite');
    const items = cleanup.objectStore('items');
    for(let i=0;i<5;i++)items.delete('sample-'+i);
    cleanup.oncomplete=()=>resolve(db);
    cleanup.onabort=()=>reject(cleanup.error || new Error('Could not remove sample records'));
  };
  request.onerror=()=>reject(request.error);
});
async function operation(store,mode,fn){
  const db = await database;
  return new Promise((resolve,reject)=>{
    const tx = db.transaction(store,mode);
    const result = fn(tx.objectStore(store));
    tx.oncomplete=()=>resolve(result.result);
    tx.onabort=()=>reject(tx.error || new Error('Transaction cancelled'));
  });
}
const all = store => operation(store,'readonly',s=>s.getAll());
const put = (store,value) => operation(store,'readwrite',s=>s.put(value));
const format = ts => new Intl.DateTimeFormat('en-NZ',{dateStyle:'medium',timeStyle:'short',timeZone:'Pacific/Auckland'}).format(ts);
const register = '<a class="btn primary" href="#register">'+icon('plus')+' Register bedding</a>';
const heading = (title,detail,extra='') => '<div class="heading"><div><h1>'+title+'</h1><p>'+detail+'</p></div>'+extra+'</div>';
let urls = [];
function photo(blob){
  const url = URL.createObjectURL(blob); urls.push(url);
  return '<a href="'+url+'" target="_blank" rel="noopener" aria-label="Open bedding photo"><img class="thumb" src="'+url+'" alt="Bedding photo"></a>';
}
function table(items,history){
  if(!items.length) return '<p class="empty">No '+(history?'completed records':'active records')+' match this view.</p>';
  return '<div class="table-wrap responsive"><table><thead><tr><th>Bedding</th><th>Property</th><th>Status</th><th>'+(history?'Completed on':'Next action')+'</th></tr></thead><tbody>'+items.map(item=>
    '<tr><td><div class="item"><div><strong>'+safe(item.type)+'</strong><small>'+item.quantity+' × · '+safe(item.description)+'</small><div class="photos">'+item.photos.map(photo).join('')+'</div></div></div></td><td>'+safe(item.property)+'</td><td><span class="badge s'+item.status+'">'+labels[item.status]+'</span></td><td>'+(history?format(item.completedAt):'<button class="btn" data-advance="'+item.id+'" data-status="'+item.status+'">'+actions[item.status]+'</button>')+'</td></tr>'
  ).join('')+'</tbody></table></div>';
}
function dashboard(items){
  const active=items.filter(item=>item.status<3);
  const pending=items.filter(item=>item.returnTask && !item.returnTask.returnedAt).length;
  return heading('Luxe Stay Bedding System','Track bedding from property collection to completion.',register)+
    '<section class="hero"><div><h2>Laundry workflow</h2><p>Waiting for washing → Washing → Drying → Completed</p></div><div class="motif" aria-hidden="true">'+statusIcons.map(i=>'<span>'+icon(i)+'</span>').join('')+'</div></section>'+
    '<section class="stats" aria-label="Status counts">'+labels.map((label,i)=>'<a class="stat" href="'+(i===3?'#history':'#active/'+i)+'"><div class="stat-top">'+label+'<i>'+icon(statusIcons[i])+'</i></div><strong>'+items.filter(x=>x.status===i).length+'</strong></a>').join('')+'</section>'+
    '<section class="panel"><div class="section-head"><h2>Bedding ready to return ('+pending+')</h2><a class="btn" href="#returns">View return tasks</a></div></section>'+
    '<section class="panel"><div class="section-head"><h2>Active laundry</h2><a class="btn" href="#active">View active list</a></div>'+table(active.slice(0,5),false)+'</section>';
}
function returnTasks(items){
  const tasks=items.filter(item=>item.returnTask).sort((a,b)=>b.returnTask.createdAt-a.returnTask.createdAt);
  function section(title,returned){
    const rows=tasks.filter(item=>Boolean(item.returnTask.returnedAt)===returned);
    return '<section class="panel"><h2>'+title+'</h2>'+
      (rows.length?'<div class="table-wrap responsive"><table><thead><tr><th>Destination</th><th>Bedding</th><th>'+
        (returned?'Returned on':'Next action')+'</th></tr></thead><tbody>'+rows.map(item=>
          '<tr><td><strong>'+safe(item.property)+'</strong></td><td>'+item.quantity+' × '+safe(item.type)+
          '<small>'+safe(item.description)+'</small></td><td>'+
          (returned?format(item.returnTask.returnedAt):'<button class="btn" data-return="'+safe(item.id)+'">Mark returned</button>')+
          '</td></tr>').join('')+'</tbody></table></div>':'<p class="empty">'+
        (returned?'No bedding has been marked returned yet.':'No bedding is waiting to go back to its unit.')+'</p>')+'</section>';
  }
  return heading('Return tasks','Take dried bedding back to its original unit, then mark it returned.')+
    section('Ready to return',false)+section('Returned',true);
}
function list(items,history,status){
  return heading(history?'Laundry history':'Active laundry',history?'Review completed bedding by property, item or description.':'Find registered bedding and move it through each stage.',history?'':register)+
    '<section class="panel"><div class="filters"><input id="search" type="search" aria-label="Search laundry" placeholder="Search property, bedding or description">'+
    (history?'':'<select id="status" aria-label="Filter by status"><option value="">All active statuses</option>'+labels.slice(0,3).map((label,i)=>'<option value="'+i+'" '+(String(i)===status?'selected':'')+'>'+label+'</option>').join('')+'</select>')+'</div><div id="results"></div></section>';
}
function beddingForm(item){
  const title=item?'Edit bedding':'Register bedding';
  const value=key=>safe(item?.[key]??'');
  return heading(title,item?'Update the details for this bedding record.':'Record what was collected and where it came from.',
    item?'<a class="btn" href="#manage">Back to records</a>':'')+
    '<section class="panel"><form class="form-fields" id="registration" data-edit="'+value('id')+'">'+
    '<div class="grid"><label class="field">Property<input name="property" maxlength="100" required value="'+value('property')+'"></label>'+
    '<label class="field">Bedding type<input name="type" maxlength="100" required value="'+value('type')+'"></label></div>'+
    '<label class="field">Quantity<input name="quantity" type="number" min="1" max="9999" value="'+(item?.quantity??1)+'" required></label>'+
    '<label class="field">Description<textarea name="description" maxlength="1000" rows="4" required>'+value('description')+'</textarea></label>'+
    (item?.photos.length?'<div>Current photos<div class="photos">'+item.photos.map(photo).join('')+'</div></div>'+
      '<label><input name="replacePhotos" type="checkbox"> Replace or remove all current photos</label>':'')+
    '<label class="field">Bedding photos<input name="photos" type="file" accept="image/jpeg,image/png,image/webp" multiple>'+
    '<span class="hint">Optional. Up to 5 JPG, PNG or WebP photos per record, 8 MB each.</span></label>'+
    '<button class="btn primary">'+(item?'Save changes':'Save bedding')+'</button></form></section>';
}
function manageRecords(items,id){
  const item=items.find(row=>row.id===id);
  if(item)return beddingForm(item);

  return heading('Manage records','Edit or delete active and completed bedding records.',register)+
    '<section class="panel">'+(items.length?
      '<div class="table-wrap responsive"><table><thead><tr><th>Bedding</th><th>Property</th><th>Status</th><th>Actions</th></tr></thead><tbody>'+
      items.map(row=>'<tr><td><strong>'+safe(row.type)+'</strong><small>'+row.quantity+' × · '+safe(row.description)+'</small></td>'+
      '<td>'+safe(row.property)+'</td><td><span class="badge s'+row.status+'">'+labels[row.status]+'</span></td>'+
      '<td><div class="record-actions"><a class="btn" href="#manage/'+encodeURIComponent(row.id)+'">Edit</a>'+
      '<button class="btn" data-delete="'+safe(row.id)+'" data-label="'+safe(row.type+' at '+row.property)+'">Delete</button></div></td></tr>').join('')+
      '</tbody></table></div>':'<p class="empty">No bedding records yet.</p>')+'</section>';
}
const escapeRows = rows => rows.map(row=>'<tr>'+row.map((v,i)=>'<td>'+(i===1?'<code>'+safe(v)+'</code>':safe(v))+'</td>').join('')+'</tr>').join('');
function plan(){
  const stack=[
    ['React + TypeScript','Responsive routes for dashboard, active queue, registration, history and return tasks. Use typed API models and loading, empty and error states.'],
    ['ASP.NET Core Web API','Validate requests and identity, control status transitions and expose pagination and filtering. Return 409 for stale updates.'],
    ['SQL Server','Use EF Core migrations and store timestamps in UTC. Commit status, completion timestamp, return task and audit event in one transaction. Filter active records by status and retain completed rows.'],
    ['Azure Blob Storage','Use a private container and managed identity for the API. Validate file signatures and limits, store blob keys in SQL Server and authorize reads. Clean up unlinked uploads after failures.']
  ];
  return heading('Project plan','Architecture, data model and API design for the production system.','<a class="btn" href="#checklist">Open checklist</a>')+
  '<div class="plan"><section class="panel"><h2>Architecture</h2><p>The hosted prototype saves records, photos, return tasks and checklist progress in this browser’s IndexedDB. The production stack below is the implementation plan.</p><div class="grid">'+stack.map(([title,desc])=>'<article class="panel"><h3>'+title+'</h3><p>'+desc+'</p></article>').join('')+'</div></section>'+
  '<section class="panel"><div class="section-head"><h2>SQL Server tables</h2></div><div class="table-wrap" tabindex="0"><table><thead><tr><th>Table</th><th>Core columns</th><th>Purpose</th></tr></thead><tbody>'+escapeRows(schema)+'</tbody></table></div></section>'+
  '<section class="panel"><div class="section-head"><h2>Suggested API endpoints</h2></div><div class="table-wrap" tabindex="0"><table><thead><tr><th>Method</th><th>Endpoint</th><th>Purpose</th></tr></thead><tbody>'+escapeRows(api)+'</tbody></table></div></section>'+
  '<section class="panel"><h2>Implementation phases</h2><ol>'+phases.map(([title,tasks])=>'<li><strong>'+title+'</strong> · '+tasks.length+' steps</li>').join('')+'</ol><a class="btn" href="#checklist">Track phase progress</a></section></div>';
}
function checklist(tasks){
  const checked=new Set(tasks.filter(x=>x.done).map(x=>x.id));
  const total=phases.reduce((sum,[,items])=>sum+items.length,0);
  return heading('Implementation checklist','Update each step as development progresses.')+
    '<section class="panel"><div class="section-head"><h2>Overall progress</h2><strong id="task-count">'+checked.size+' of '+total+' complete</strong></div><progress aria-label="Implementation progress" id="progress" max="'+total+'" value="'+checked.size+'"></progress></section>'+
    phases.map(([title,items],phase)=>'<section class="panel"><h2>'+title+'</h2>'+items.map((item,i)=>{const id=phase+'-'+i;return '<label class="task"><input type="checkbox" data-task="'+id+'" '+(checked.has(id)?'checked':'')+'><span>'+item+'</span></label>';}).join('')+'</section>').join('');
}
let renderVersion = 0;
async function render(){
  const version = ++renderVersion;
  const [key,status] = location.hash.slice(1).split('/');
  const page=Object.hasOwn(pages,key)?key:'dashboard';
  const data=page==='checklist'?await all('tasks'):['dashboard','active','history','returns','manage'].includes(page)?await all('items'):[];
  if(version!==renderVersion)return;
  urls.forEach(URL.revokeObjectURL); urls=[];
  const items=page==='checklist'?[]:data.sort((a,b)=>(page==='history'?b.completedAt-a.completedAt:b.createdAt-a.createdAt));
  document.querySelector('#breadcrumb').textContent=pages[page];
  document.querySelectorAll('[data-nav]').forEach(el=>el.dataset.nav===page?el.setAttribute('aria-current','page'):el.removeAttribute('aria-current'));
  if(page==='dashboard')main.innerHTML=dashboard(items);
  if(page==='returns')main.innerHTML=returnTasks(items);
  if(page==='register')main.innerHTML=beddingForm();
  if(page==='manage')main.innerHTML=manageRecords(items,status);
  if(page==='plan')main.innerHTML=plan();
  if(page==='checklist')main.innerHTML=checklist(data);
  if(page==='active'||page==='history'){
    const history=page==='history';
    main.innerHTML=list(items,history,status);
    const search=main.querySelector('#search');
    const select=main.querySelector('#status');
    const results=main.querySelector('#results');
    function filter(){
      urls.forEach(URL.revokeObjectURL); urls=[];
      const query=search.value.trim().toLowerCase();
      results.innerHTML=table(items.filter(x=>(history?x.status===3:x.status<3)&&(!select?.value||String(x.status)===select.value)&&[x.type,x.property,x.description].join(' ').toLowerCase().includes(query)),history);
    }
    search.addEventListener('input',filter);
    select?.addEventListener('change',filter);
    filter();
  }
}
let toastTimer;
function notify(message){
  const toast=document.querySelector('#toast');
  toast.textContent=message; toast.style.display='block';
  clearTimeout(toastTimer); toastTimer=setTimeout(()=>toast.style.display='none',4500);
}
function refresh(){render().catch(()=>notify('Could not open this browser’s laundry database.'));}
function setMenu(open){
  document.body.classList.toggle('nav-open',open);
  document.querySelector('#menu').setAttribute('aria-expanded',String(open));
}
document.querySelector('#menu').onclick=()=>setMenu(!document.body.classList.contains('nav-open'));
document.querySelector('aside').addEventListener('click',e=>{if(e.target.closest('a'))setMenu(false);});
window.addEventListener('hashchange',()=>{setMenu(false);window.scrollTo(0,0);refresh();});
main.addEventListener('submit',async e=>{
  if(e.target.id!=='registration')return;
  e.preventDefault();
  const form=e.target;
  const data=new FormData(form);
  const photos=data.getAll('photos').filter(file=>file.size>0);
  const [property,type,description]=['property','type','description'].map(key=>data.get(key).trim());
  if(!property||!type||!description){notify('Enter a property, bedding type and description.');return;}
  if(photos.length>5||photos.some(file=>!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>8*1024*1024)){
    notify('Choose up to five JPG, PNG or WebP photos under 8 MB each.');return;
  }
  const button=form.querySelector('button');button.disabled=true;
  try{
    const id=form.dataset.edit;
    const details={property,type,description,quantity:Number(data.get('quantity'))};
    if(id){
      let error;
      await operation('items','readwrite',store=>{
        const read=store.get(id);
        read.onsuccess=()=>{
          const item=read.result;
          if(!item){error='This record was deleted.';return;}
          const nextPhotos=data.has('replacePhotos')?photos:[...item.photos,...photos];
          if(nextPhotos.length>5){error='Keep up to five photos per record.';return;}
          store.put({...item,...details,photos:nextPhotos});
        };
        return read;
      });
      if(error){notify(error);return;}
      notify('Bedding record updated.');
      location.hash='manage';
    }else{
      await put('items',{id:crypto.randomUUID(),...details,photos,status:0,createdAt:Date.now(),completedAt:null});
      notify('Bedding registered.');
      location.hash='active';
    }
  }catch{notify('Could not save the bedding. Try again or choose smaller photos.');}
  finally{button.disabled=false;}
});
main.addEventListener('click',async e=>{
  const deleteButton=e.target.closest('[data-delete]');
  if(deleteButton){
    if(!window.confirm('Delete '+deleteButton.dataset.label+'? This permanently removes the bedding record, its photos and any linked return task.'))return;
    deleteButton.disabled=true;
    try{
      await operation('items','readwrite',store=>store.delete(deleteButton.dataset.delete));
      await render();
      notify('Bedding record deleted.');
    }catch{notify('Could not delete the bedding record. Try again.');}
    finally{deleteButton.disabled=false;}
    return;
  }
  const returnButton=e.target.closest('[data-return]');
  if(returnButton){
    returnButton.disabled=true;
    try{
      await operation('items','readwrite',store=>{
        const read=store.get(returnButton.dataset.return);
        read.onsuccess=()=>{
          const item=read.result;
          if(!item?.returnTask || item.returnTask.returnedAt)return;
          item.returnTask.returnedAt=Date.now();
          store.put(item);
        };
        return read;
      });
      await render();
      notify('Bedding marked returned.');
    }catch{notify('Could not update the return task. Try again.');}
    finally{returnButton.disabled=false;}
    return;
  }
  const button=e.target.closest('[data-advance]');
  if(!button)return;
  button.disabled=true;
  let updated=false;
  try{
    await operation('items','readwrite',store=>{
      const read=store.get(button.dataset.advance);
      read.onsuccess=()=>{
        const item=read.result;
        if(!item||item.status!==Number(button.dataset.status)||item.status>=3)return;
        item.status++;
        if(item.status===3){
          item.completedAt=Date.now();
          item.returnTask={createdAt:item.completedAt,returnedAt:null};
        }
        store.put(item);updated=true;
      };
      return read;
    });
    const search=main.querySelector('#search')?.value;
    const status=main.querySelector('#status')?.value;
    await render();
    const currentSearch=main.querySelector('#search');
    const currentStatus=main.querySelector('#status');
    if(currentSearch&&search!==undefined)currentSearch.value=search;
    if(currentStatus&&status!==undefined)currentStatus.value=status;
    currentSearch?.dispatchEvent(new Event('input'));
    const message=button.dataset.status==='2'?'Bedding marked dried. Return task created.':'Laundry status updated.';
    notify(updated?message:'This record changed. The list has been refreshed.');
  }catch{button.disabled=false;notify('Could not update the status. Try again.');}
});
main.addEventListener('change',async e=>{
  const box=e.target;
  if(!box.dataset.task)return;
  const done=box.checked;
  box.disabled=true;
  try{
    await put('tasks',{id:box.dataset.task,done});
    const progress=main.querySelector('#progress');
    if(progress){
      progress.value=main.querySelectorAll('[data-task]:checked').length;
      main.querySelector('#task-count').textContent=progress.value+' of '+progress.max+' complete';
    }
  }catch{box.checked=!done;notify('Could not save checklist progress.');}
  finally{box.disabled=false;}
});
refresh();
