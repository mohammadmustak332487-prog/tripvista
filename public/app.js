let token=localStorage.getItem('tv_token')||'', me=null, tripsCache=[];
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function api(url,opts={}){const h={...(opts.headers||{})};if(token)h.Authorization='Bearer '+token;if(!(opts.body instanceof FormData)&&opts.body)h['Content-Type']='application/json';const r=await fetch(url,{...opts,headers:h});let d={};try{d=await r.json()}catch{}if(!r.ok)throw Error(d.error||'Request failed');return d}
function toast(s){const el=$('toast');if(!el){alert(String(s));return}el.textContent=String(s);el.style.display='block';clearTimeout(window.__tvToastTimer);window.__tvToastTimer=setTimeout(()=>{el.style.display='none'},4000)}
function closeModal(){const m=$('modal');if(!m)return;m.classList.add('hidden');m.style.display='none'}
function modal(html){const m=$('modal'),b=$('modalBody');if(!m||!b){toast('Login window is unavailable. Refresh the page and try again.');return}b.innerHTML=html;m.classList.remove('hidden');m.style.display='flex';m.style.visibility='visible';m.style.opacity='1'}
async function boot(){try{if(token){const d=await api('/api/me');me=d.user}}catch{token='';localStorage.removeItem('tv_token')}nav();home()}
function nav(){
  const n=$('nav');
  if(!n)return;
  if(!me){
    n.innerHTML=`<button type="button" class="secondary" data-tv-action="login">Login</button>
      <button type="button" data-tv-action="register">Register</button>
      <button type="button" class="secondary" data-tv-action="admin">Admin Login</button>`;
  }else{
    n.innerHTML=`<span class="small">Hi, ${esc(me.name)}</span>
      <button type="button" data-tv-action="dashboard">Dashboard</button>
      <button type="button" class="secondary" data-tv-action="logout">Logout</button>`;
  }
}
function logout(){token='';me=null;localStorage.removeItem('tv_token');nav();home()}
function authForm(mode){
  const adminMode=mode==='admin';
  modal(`<div class="auth-card" style="box-shadow:none;border:0;margin:0">
    <h2>${adminMode?'Admin Login':mode==='register'?'Create Visitor Account':'Welcome Back'}</h2>
    ${mode==='register'?'<label>Full name</label><input id="an" autocomplete="name" placeholder="Your name">':''}
    <label>Email</label><input id="ae" type="email" autocomplete="email" placeholder="Email address">
    <label>Password</label><input id="ap" type="password" autocomplete="${mode==='register'?'new-password':'current-password'}" placeholder="Password">
    ${mode==='register'?'<label>Phone (optional)</label><input id="aph" type="tel" autocomplete="tel" placeholder="Phone number">':''}
    <button type="button" id="tvAuthSubmit" data-tv-submit="${mode}" style="width:100%">${adminMode?'Login as Admin':mode==='register'?'Create Account':'Login'}</button>
    <p class="small">${adminMode?'Admin credentials are configured in Render environment variables.':`<a href="#" data-tv-switch="${mode==='register'?'login':'register'}">${mode==='register'?'Already registered? Login':'New visitor? Register'}</a>`}</p>
  </div>`);
}
document.addEventListener('click',function(event){
  const action=event.target.closest('[data-tv-action]');
  if(action){
    const a=action.dataset.tvAction;
    if(a==='login'||a==='register'||a==='admin')authForm(a);
    else if(a==='dashboard'){me&&me.role==='admin'?adminHome():customerHome()}
    else if(a==='logout')logout();
    return;
  }
  const submit=event.target.closest('[data-tv-submit]');
  if(submit){submitAuth(submit.dataset.tvSubmit);return}
  const sw=event.target.closest('[data-tv-switch]');
  if(sw){event.preventDefault();authForm(sw.dataset.tvSwitch);return}
});

async function submitAuth(mode){
  const button=$('tvAuthSubmit');
  try{
    const email=$('ae')?.value.trim()||'';
    const password=$('ap')?.value||'';
    if(!email||!password)throw Error('Enter your email and password.');
    const body={email,password};
    if(mode==='register'){
      body.name=$('an')?.value.trim()||'';
      body.phone=$('aph')?.value.trim()||'';
      if(!body.name)throw Error('Enter your full name.');
      if(password.length<8)throw Error('Password must be at least 8 characters.');
    }
    if(button){button.disabled=true;button.textContent='Please wait...'}
    let d;
    if(mode==='register')d=await api('/api/auth/register',{method:'POST',body:JSON.stringify(body)});
    else d=await api('/api/auth/login',{method:'POST',body:JSON.stringify(body)});
    if(!d||!d.token||!d.user)throw Error('Server response is incomplete. Check the authentication API.');
    if(mode==='admin'&&d.user.role!=='admin')throw Error('This account is not an admin.');
    token=d.token;me=d.user;localStorage.setItem('tv_token',token);
    closeModal();nav();
    me.role==='admin'?await adminHome():await customerHome();
    toast(mode==='register'?'Account created successfully.':'Login successful.');
  }catch(e){
    toast(e.message||'Unable to complete request. Check your connection and try again.');
  }finally{
    if(button){button.disabled=false;button.textContent=mode==='admin'?'Login as Admin':mode==='register'?'Create Account':'Login'}
  }
}

async function home(){ $('app').innerHTML=`<section class="hero"><div><span class="eyebrow">DISCOVER • EXPLORE • EXPERIENCE</span><h1>Your next journey<br><em>starts here.</em></h1><p>Explore memorable trips, discover new places and book your next adventure with TripVista.</p><button onclick="showTrips()">Explore Trips</button></div></section><section class="wrap"><div class="section-head"><div><small>CURATED JOURNEYS</small><h2>Explore Trips</h2></div></div><div id="trips" class="cards"></div></section>`;await showTrips()}
async function showTrips(){try{const d=await api('/api/trips');tripsCache=d.trips;const el=$('trips');if(!el)return;el.innerHTML=d.trips.length?d.trips.map(t=>`<article class="trip-card"><img src="${esc(t.photos?.[0]||'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?w=800')}" alt=""><div class="pad"><h3>${esc(t.title)}</h3><p class="muted">${esc(t.description.slice(0,115))}</p><div class="price">₹${Number(t.price).toLocaleString('en-IN')} <span class="small">/ traveller</span></div><button onclick="tripDetails('${t.id}')">View Details</button></div></article>`).join(''):'<div class="empty">No trips published yet.</div>'}catch(e){toast(e.message)}}
async function tripDetails(id){try{const {trip:t}=await api('/api/trips/'+id);modal(`<img class="photo" src="${esc(t.photos?.[0]||'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?w=800')}"><h2>${esc(t.title)}</h2><p>${esc(t.description)}</p><div class="price">₹${Number(t.price).toLocaleString('en-IN')} / traveller</div><div class="grid"><div><b>Dates</b><p>${esc(t.start_date||'Not set')} – ${esc(t.end_date||'Not set')}</p></div><div><b>Available seats</b><p>${esc(t.seats)}</p></div><div><b>Hotel</b><p>${esc(t.hotel||'Details on request')}</p></div><div><b>Food</b><p>${esc(t.food||'Details on request')}</p></div><div><b>Transport</b><p>${esc(t.transport||'Details on request')}</p></div></div><h3>Itinerary</h3><p>${esc(t.itinerary||'To be announced')}</p><button onclick="bookTrip('${t.id}')">Book This Trip</button>`)}catch(e){toast(e.message)}}
function bookTrip(id){if(!me){closeModal();authForm('login');toast('Login or register to book a trip.');return}if(me.role!=='visitor'){toast('Use visitor account to book.');return}modal(`<h2>Book Trip</h2><p class="muted">Add each traveller name and age.</p><div id="travellerRows"><div class="form-grid"><input class="tn" placeholder="Traveller name"><input class="ta" type="number" min="0" max="120" placeholder="Age"></div></div><button class="secondary" onclick="addTraveller()">+ Add traveller</button><div class="actions"><button onclick="submitBooking('${id}')">Confirm Booking</button></div>`)}
function addTraveller(){const d=document.createElement('div');d.className='form-grid';d.innerHTML='<input class="tn" placeholder="Traveller name"><input class="ta" type="number" min="0" max="120" placeholder="Age">';$('travellerRows').appendChild(d)}
async function submitBooking(id){try{const travellers=[...document.querySelectorAll('.tn')].map((e,i)=>({name:e.value,age:Number(document.querySelectorAll('.ta')[i].value)}));const d=await api('/api/bookings',{method:'POST',body:JSON.stringify({trip_id:id,travellers})});closeModal();toast('Booking created: '+d.booking.booking_code);customerHome()}catch(e){toast(e.message)}}
async function customerHome(){try{const d=await api('/api/my/bookings');$('app').innerHTML=`<div class="page"><small>✦ YOUR TRIPVISTA ACCOUNT</small><h1>My Travel Dashboard</h1><div class="panel"><h2>Welcome, ${esc(me.name)}</h2><p class="muted">Manage your bookings, payment references and tickets here.</p></div><div class="panel"><h2>My Bookings</h2>${d.bookings.length?`<div class="table-wrap"><table><tr><th>Booking ID</th><th>Trip</th><th>Amount</th><th>Status</th><th>Ticket</th><th>Action</th></tr>${d.bookings.map(b=>`<tr><td>${esc(b.booking_code)}</td><td>${esc(b.tv_trips?.title)}</td><td>₹${Number(b.total_price).toLocaleString('en-IN')}</td><td><span class="pill">${esc(b.booking_status)}</span></td><td>${b.ticket?`<span class="pill green">${esc(b.ticket.ticket_number)}</span>`:'Not uploaded'}</td><td><button class="secondary" onclick="customerBooking('${b.id}')">Details</button></td></tr>`).join('')}</table></div>`:'<div class="empty">You have no bookings yet. Explore trips to get started.</div>'}</div><button onclick="home()">Explore More Trips</button></div>`}catch(e){toast(e.message)}}
async function customerBooking(id){try{const d=await api('/api/my/bookings');const b=d.bookings.find(x=>x.id===id);if(!b)return;modal(`<h2>${esc(b.tv_trips?.title)}</h2><p>Booking ID: ${esc(b.booking_code)}</p><p>Booking status: <b>${esc(b.booking_status)}</b></p><p>Payment status: ${esc(b.payment_status)}</p><p>Total: ₹${Number(b.total_price).toLocaleString('en-IN')}</p><h3>Traveller Details</h3>${(b.travellers||[]).map(t=>`<p>${esc(t.name)} — Age ${esc(t.age)}</p>`).join('')}<div class="actions">${['pending_admin','payment_review'].includes(b.booking_status)?`<button onclick="paymentForm('${id}')">Submit UPI Payment Reference</button>`:''}${b.ticket?`<button onclick="downloadTicket('${id}')">View / Download Ticket</button>`:''}</div><p class="small">Payment is manually verified by the administrator. Do not treat a submitted reference as confirmed payment.</p>`)}catch(e){toast(e.message)}}
function paymentForm(id){const qr=window.UPI_QR_URL||'';modal(`<h2>Payment Details</h2><p>Pay ₹ as shown in your booking total using the UPI details provided by the admin.</p>${qr?`<img class="photo" style="max-width:220px" src="${esc(qr)}">`:''}<p><b>UPI ID:</b> ${esc(window.UPI_ID||'Ask admin for UPI ID')}</p><label>UPI transaction reference / UTR</label><input id="pref" placeholder="Enter transaction reference"><button onclick="submitPayment('${id}')">Submit Reference</button><p class="small">Only submit after payment. Admin will verify it before approval.</p>`)}
async function submitPayment(id){try{await api('/api/bookings/'+id+'/payment-reference',{method:'POST',body:JSON.stringify({reference:$('pref').value})});closeModal();toast('Reference submitted for admin review.');customerHome()}catch(e){toast(e.message)}}
async function downloadTicket(id){try{const d=await api('/api/tickets/'+id);window.open(d.url,'_blank','noopener');}catch(e){toast(e.message)}}

async function adminHome(){try{const [o,u,b,t]=await Promise.all([api('/api/admin/overview'),api('/api/admin/users'),api('/api/admin/bookings'),api('/api/trips')]);$('app').innerHTML=`<div class="page"><div class="row between"><div><small>✦ TRIPVISTA · CONTROL CENTER</small><h1>Admin Dashboard</h1></div><button onclick="adminHome()">Refresh</button></div><div class="grid"><div class="stat"><b>${o.stats.users}</b><span>Registered visitors</span></div><div class="stat"><b>${o.stats.trips}</b><span>Total trips</span></div><div class="stat"><b>${o.stats.bookings}</b><span>Total bookings</span></div><div class="stat"><b>${o.stats.pending}</b><span>Pending review</span></div><div class="stat"><b>₹${Number(o.stats.verified_amount).toLocaleString('en-IN')}</b><span>Verified payments</span></div></div>
<section class="panel"><h2>Create New Trip</h2><div class="form-grid"><div><label>Trip name</label><input id="tt" placeholder="e.g. Kashmir Valley Tour"></div><div><label>Price per traveller (₹)</label><input id="tp" type="number" min="0"></div><div><label>Start date</label><input id="ts" type="date"></div><div><label>End date</label><input id="te" type="date"></div><div><label>Available seats</label><input id="tseat" type="number" min="0"></div><div><label>Trip photo URLs (one per line)</label><textarea id="tphotos" placeholder="https://..."></textarea></div></div><label>Description</label><textarea id="td"></textarea><div class="form-grid"><div><label>Itinerary</label><textarea id="ti"></textarea></div><div><label>Hotel facilities</label><textarea id="th"></textarea></div><div><label>Food facilities</label><textarea id="tf"></textarea></div><div><label>Transport facilities</label><textarea id="tr"></textarea></div></div><button onclick="createTrip()">Publish Trip</button></section>
<section class="panel"><h2>Manage Trips</h2>${t.trips.length?`<div class="table-wrap"><table><tr><th>Trip</th><th>Price</th><th>Seats</th><th>Action</th></tr>${t.trips.map(x=>`<tr><td>${esc(x.title)}</td><td>₹${Number(x.price)}</td><td>${x.seats}</td><td><button class="danger" onclick="deleteTrip('${x.id}')">Delete</button></td></tr>`).join('')}</table></div>`:'No trips created.'}</section>
<section class="panel"><h2>Registered Users</h2><div class="table-wrap"><table><tr><th>Name</th><th>Email</th><th>Last login</th><th>Status</th><th>Action</th></tr>${u.users.map(x=>`<tr><td>${esc(x.name)}</td><td>${esc(x.email)}</td><td>${esc(x.last_login_at||'—')}</td><td>${esc(x.status)}</td><td><button class="secondary" onclick="toggleUser('${x.id}','${x.status==='active'?'suspended':'active'}')">${x.status==='active'?'Suspend':'Activate'}</button></td></tr>`).join('')}</table></div></section>
<section class="panel"><h2>Booking Management</h2><div class="table-wrap"><table><tr><th>Booking</th><th>Customer</th><th>Trip</th><th>Price</th><th>Payment</th><th>Status</th><th>Details</th></tr>${b.bookings.map(x=>`<tr><td>${esc(x.booking_code)}</td><td>${esc(x.tv_users?.name)}</td><td>${esc(x.tv_trips?.title)}</td><td>₹${Number(x.total_price)}</td><td>${esc(x.payment_status)}</td><td>${esc(x.booking_status)}</td><td><button onclick="adminBooking('${x.id}')">Open</button></td></tr>`).join('')}</table></div></section></div>`}catch(e){toast(e.message)}}
async function createTrip(){try{const body={title:$('tt').value,description:$('td').value,price:Number($('tp').value),start_date:$('ts').value||null,end_date:$('te').value||null,seats:Number($('tseat').value),photos:$('tphotos').value.split('\n').map(x=>x.trim()).filter(Boolean),itinerary:$('ti').value,hotel:$('th').value,food:$('tf').value,transport:$('tr').value};await api('/api/admin/trips',{method:'POST',body:JSON.stringify(body)});toast('Trip published.');adminHome()}catch(e){toast(e.message)}}
async function deleteTrip(id){if(!confirm('Delete this trip? Trips with bookings cannot be deleted.'))return;try{await api('/api/admin/trips/'+id,{method:'DELETE'});adminHome()}catch(e){toast(e.message)}}
async function toggleUser(id,status){try{await api('/api/admin/users/'+id+'/status',{method:'PATCH',body:JSON.stringify({status})});adminHome()}catch(e){toast(e.message)}}
async function adminBooking(id){try{const d=await api('/api/admin/bookings/'+id),b=d.booking,t=d.ticket;modal(`<h2>Booking ${esc(b.booking_code)}</h2><p><b>Customer:</b> ${esc(b.tv_users?.name)} · ${esc(b.tv_users?.email)} · ${esc(b.tv_users?.phone)}</p><p><b>Trip:</b> ${esc(b.tv_trips?.title)}</p><p><b>Total:</b> ₹${Number(b.total_price).toLocaleString('en-IN')}</p><p><b>Payment:</b> ${esc(b.payment_status)} · <b>Reference:</b> ${esc(b.payment_reference||'Not submitted')}</p><p><b>Booking:</b> ${esc(b.booking_status)}</p><h3>Travellers</h3>${(b.travellers||[]).map(x=>`<p>${esc(x.name)} — Age ${esc(x.age)}</p>`).join('')}<div class="actions">${b.booking_status!=='approved_paid'&&b.booking_status!=='approved_free'?`<button onclick="approve('${id}','without_payment')">Approve Without Payment</button><button onclick="approve('${id}','with_payment')">Approve With Payment</button><button class="danger" onclick="rejectBooking('${id}')">Reject</button>`:''}</div><hr><h3>Ticket Management</h3>${t?`<p><span class="pill green">${esc(t.ticket_number)}</span> ${esc(t.file_name)}</p><button class="secondary" onclick="downloadTicket('${id}')">View Ticket</button><button class="danger" onclick="deleteTicket('${id}')">Delete Uploaded Ticket</button>`:'<p class="muted">No ticket uploaded yet.</p>'}<label>Ticket number</label><input id="ticketNo" placeholder="TV-TICKET-001" value="${esc(t?.ticket_number||'')}"><label>Ticket PDF / image</label><input id="ticketFile" type="file" accept="application/pdf,image/*"><button onclick="uploadTicket('${id}')">${t?'Replace Ticket':'Upload Ticket'}</button><p class="small">Only Admin can approve, upload, replace or delete tickets. Deleting removes the file and the customer's ticket entry.</p>`)}catch(e){toast(e.message)}}
async function approve(id,mode){try{await api('/api/admin/bookings/'+id+'/approve',{method:'POST',body:JSON.stringify({mode})});toast('Booking approved.');adminBooking(id);adminHome()}catch(e){toast(e.message)}}
async function rejectBooking(id){try{await api('/api/admin/bookings/'+id+'/reject',{method:'POST',body:JSON.stringify({note:'Rejected by admin'})});closeModal();adminHome()}catch(e){toast(e.message)}}
async function uploadTicket(id){try{const f=$('ticketFile').files[0];if(!f)throw Error('Choose a ticket file.');const fd=new FormData();fd.append('ticket',f);fd.append('ticket_number',$('ticketNo').value);await api('/api/admin/tickets/'+id,{method:'POST',body:fd});toast('Ticket uploaded.');adminBooking(id)}catch(e){toast(e.message)}}
async function deleteTicket(id){if(!confirm('Delete this ticket? Customer will no longer be able to access it.'))return;try{await api('/api/admin/tickets/'+id,{method:'DELETE'});toast('Ticket deleted.');adminBooking(id)}catch(e){toast(e.message)}}
boot();
document.addEventListener('keydown',function(event){
  if(event.key==='Enter' && (event.target.id==='ae'||event.target.id==='ap'||event.target.id==='an'||event.target.id==='aph')){
    const submit=$('tvAuthSubmit');if(submit)submitAuth(submit.dataset.tvSubmit);
  }
});
