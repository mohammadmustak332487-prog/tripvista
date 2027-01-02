import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import { createClient } from '@supabase/supabase-js';
import crypto from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';

const required = ['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','APP_SECRET','ADMIN_EMAIL','ADMIN_PASSWORD'];
for (const k of required) if (!process.env[k]) console.warn(`Missing environment variable: ${k}`);
if ((process.env.APP_SECRET || '').length < 32) console.warn('APP_SECRET should be at least 32 characters.');

const supabase = createClient(process.env.SUPABASE_URL || '', process.env.SUPABASE_SERVICE_ROLE_KEY || '', {
  auth: { persistSession: false, autoRefreshToken: false }
});
const app = express();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PRIVATE_BUCKET = 'tripvista-private';
const PUBLIC_BUCKET = 'tripvista-public';
const PORT = Number(process.env.PORT || 10000);

app.set('trust proxy', 1);
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  contentSecurityPolicy: false
}));
  
  
app.use(cors({ origin: true }));
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));
app.use('/api', rateLimit({ windowMs: 60_000, limit: 180, standardHeaders: true, legacyHeaders: false }));
app.use(express.static(path.join(__dirname, 'public')));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    const ok = file.mimetype === 'application/pdf' || file.mimetype.startsWith('image/');
    cb(ok ? null : new Error('Only PDF or image files are allowed.'), ok);
  }
});

const fail = (res, status, message) => res.status(status).json({ ok:false, error:message });
async function q(p) {
  const { data, error } = await p;
  if (error) throw error;
  return data;
}
function tokenFor(user) {
  return jwt.sign({ sub:user.id, role:user.role, email:user.email }, process.env.APP_SECRET, { expiresIn:'7d' });
}
async function auth(req,res,next) {
  try {
    const h = req.headers.authorization || '';
    const token = h.startsWith('Bearer ') ? h.slice(7) : '';
    if (!token) return fail(res,401,'Login required.');
    const decoded = jwt.verify(token, process.env.APP_SECRET);
    const user = await q(supabase.from('tv_users').select('id,name,email,role,status').eq('id',decoded.sub).single());
    if (!user || user.status !== 'active') return fail(res,403,'Account unavailable.');
    req.user = user; next();
  } catch { return fail(res,401,'Session expired. Please login again.'); }
}
const admin = (req,res,next) => req.user?.role === 'admin' ? next() : fail(res,403,'Admin access only.');
const visitor = (req,res,next) => req.user?.role === 'visitor' ? next() : fail(res,403,'Visitor account required.');
const safeUser = u => ({ id:u.id,name:u.name,email:u.email,phone:u.phone || '',role:u.role,status:u.status });

async function ensureAdmin() {
  const email = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = String(process.env.ADMIN_PASSWORD || '');
  if (!email || !password) return;
  const { data } = await supabase.from('tv_users').select('id').eq('email',email).maybeSingle();
  const hash = await bcrypt.hash(password,12);
  if (data) await supabase.from('tv_users').update({ password_hash:hash, role:'admin', status:'active' }).eq('email',email);
  else await supabase.from('tv_users').insert({ name:'TripVista Admin',email,password_hash:hash,role:'admin' });
}
app.get('/health', (req,res)=>res.json({ok:true,app:'TripVista'}));

app.post('/api/auth/register', async (req,res)=>{
  try {
    const name=String(req.body.name||'').trim(), email=String(req.body.email||'').trim().toLowerCase();
    const phone=String(req.body.phone||'').trim(), password=String(req.body.password||'');
    if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length<8) return fail(res,400,'Enter name, valid email and password of at least 8 characters.');
    const exists=await q(supabase.from('tv_users').select('id').eq('email',email).maybeSingle());
    if (exists) return fail(res,409,'Email already registered.');
    const user=await q(supabase.from('tv_users').insert({name,email,phone,password_hash:await bcrypt.hash(password,12),role:'visitor'}).select().single());
    res.json({ok:true,token:tokenFor(user),user:safeUser(user)});
  } catch(e){ res.status(500).json({ok:false,error:e.message}); }
});
app.post('/api/auth/login', async (req,res)=>{
  try {
    const email=String(req.body.email||'').trim().toLowerCase(), password=String(req.body.password||'');
    const user=await q(supabase.from('tv_users').select('*').eq('email',email).maybeSingle());
    if (!user || !(await bcrypt.compare(password,user.password_hash))) return fail(res,401,'Invalid email or password.');
    if (user.status!=='active') return fail(res,403,'Account suspended. Contact admin.');
    await q(supabase.from('tv_users').update({last_login_at:new Date().toISOString()}).eq('id',user.id));
    res.json({ok:true,token:tokenFor(user),user:safeUser(user)});
  } catch(e){ res.status(500).json({ok:false,error:e.message}); }
});
app.get('/api/me',auth,(req,res)=>res.json({ok:true,user:req.user}));

app.get('/api/trips', async (req,res)=>{
  try { const data=await q(supabase.from('tv_trips').select('*').eq('is_published',true).order('created_at',{ascending:false})); res.json({ok:true,trips:data}); }
  catch(e){res.status(500).json({ok:false,error:e.message});}
});
app.get('/api/trips/:id', async (req,res)=>{
  try { const trip=await q(supabase.from('tv_trips').select('*').eq('id',req.params.id).eq('is_published',true).single()); res.json({ok:true,trip}); }
  catch(e){fail(res,404,'Trip not found.');}
});

app.post('/api/bookings',auth,visitor,async(req,res)=>{
  try {
    const trip=await q(supabase.from('tv_trips').select('*').eq('id',req.body.trip_id).eq('is_published',true).single());
    const travellers=Array.isArray(req.body.travellers)?req.body.travellers:[];
    if (!travellers.length || travellers.length>20) return fail(res,400,'Add 1 to 20 traveller details.');
    if (travellers.some(t=>!String(t.name||'').trim() || !Number.isInteger(Number(t.age)) || Number(t.age)<0 || Number(t.age)>120)) return fail(res,400,'Each traveller needs a name and valid age.');
    if (Number(trip.seats)<travellers.length) return fail(res,409,'Not enough seats are available.');
    const code='TV-'+crypto.randomBytes(4).toString('hex').toUpperCase();
    const booking=await q(supabase.from('tv_bookings').insert({
      booking_code:code,user_id:req.user.id,trip_id:trip.id,traveller_count:travellers.length,
      travellers,total_price:Number(trip.price)*travellers.length,
      booking_status:'pending_admin',payment_status:'not_submitted'
    }).select().single());
    res.json({ok:true,booking});
  } catch(e){res.status(500).json({ok:false,error:e.message});}
});
app.get('/api/my/bookings',auth,visitor,async(req,res)=>{
  try {
    const bookings=await q(supabase.from('tv_bookings').select('*,tv_trips(*)').eq('user_id',req.user.id).order('created_at',{ascending:false}));
    const ids=bookings.map(b=>b.id);
    let tickets=[];
    if(ids.length) tickets=await q(supabase.from('tv_tickets').select('id,booking_id,ticket_number,file_name,created_at').in('booking_id',ids));
    res.json({ok:true,bookings:bookings.map(b=>({...b,ticket:tickets.find(t=>t.booking_id===b.id)||null}))});
  }catch(e){res.status(500).json({ok:false,error:e.message});}
});
app.post('/api/bookings/:id/cancel',auth,visitor,async(req,res)=>{
  try{
    const b=await q(supabase.from('tv_bookings').select('*').eq('id',req.params.id).eq('user_id',req.user.id).single());
    if(['cancelled_by_visitor','cancelled_by_admin','rejected'].includes(b.booking_status))return fail(res,409,'This booking is already cancelled or rejected.');
    await q(supabase.from('tv_bookings').update({booking_status:'cancelled_by_visitor',updated_at:new Date().toISOString()}).eq('id',b.id));
    res.json({ok:true,message:'Booking cancelled by visitor.'});
  }catch(e){res.status(500).json({ok:false,error:e.message});}
});

app.post('/api/bookings/:id/payment-reference',auth,visitor,async(req,res)=>{
  try {
    const ref=String(req.body.reference||'').trim();
    if(ref.length<5 || ref.length>100) return fail(res,400,'Enter a valid UPI transaction reference.');
    const b=await q(supabase.from('tv_bookings').select('*').eq('id',req.params.id).eq('user_id',req.user.id).single());
    if(String(b.booking_status).startsWith('cancelled')) return fail(res,409,'This booking is cancelled.');
    if(b.booking_status!=='pending_admin' && b.booking_status!=='payment_review') return fail(res,409,'This booking is not awaiting payment.');
    await q(supabase.from('tv_bookings').update({payment_reference:ref,payment_status:'submitted',booking_status:'payment_review',updated_at:new Date().toISOString()}).eq('id',b.id));
    res.json({ok:true,message:'Payment reference submitted for admin verification.'});
  }catch(e){res.status(500).json({ok:false,error:e.message});}
});
app.get('/api/tickets/:bookingId',auth,async(req,res)=>{
  try {
    const b=await q(supabase.from('tv_bookings').select('id,user_id,booking_status').eq('id',req.params.bookingId).single());
    if(req.user.role!=='admin' && b.user_id!==req.user.id) return fail(res,403,'Not allowed.');
    if(String(b.booking_status).startsWith('cancelled')) return fail(res,410,'This booking is cancelled; its ticket is invalid.');
    const t=await q(supabase.from('tv_tickets').select('*').eq('booking_id',b.id).single());
    const signed=await q(supabase.storage.from(PRIVATE_BUCKET).createSignedUrl(t.storage_path,60*5));
    res.json({ok:true,url:signed.signedUrl,ticket_number:t.ticket_number,file_name:t.file_name});
  }catch(e){fail(res,404,'Ticket not found or unavailable.');}
});

/* Visitor messaging and consent-based location sharing */
app.get('/api/messages',auth,visitor,async(req,res)=>{
  try{const messages=await q(supabase.from('tv_messages').select('*').eq('user_id',req.user.id).order('created_at',{ascending:false}));res.json({ok:true,messages});}
  catch(e){res.status(500).json({ok:false,error:e.message});}
});
app.post('/api/messages',auth,visitor,async(req,res)=>{
  try{const message=String(req.body.message||'').trim();if(!message||message.length>4000)return fail(res,400,'Message must be 1 to 4000 characters.');const row=await q(supabase.from('tv_messages').insert({user_id:req.user.id,name:req.user.name,email:req.user.email,message}).select().single());res.json({ok:true,message:row});}
  catch(e){res.status(500).json({ok:false,error:e.message});}
});
app.post('/api/admin/messages/to-user',auth,admin,async(req,res)=>{
  try{const user_id=String(req.body.user_id||'');const message=String(req.body.message||'').trim();if(!user_id)return fail(res,400,'Visitor is required.');if(!message||message.length>4000)return fail(res,400,'Message must be 1 to 4000 characters.');const user=await q(supabase.from('tv_users').select('id,name,email').eq('id',user_id).single());const row=await q(supabase.from('tv_messages').insert({user_id:user.id,name:user.name,email:user.email,message,sender_role:'admin'}).select().single());res.json({ok:true,message:row});}
  catch(e){res.status(500).json({ok:false,error:e.message});}
});
app.get('/api/admin/messages',auth,admin,async(req,res)=>{
  try{const messages=await q(supabase.from('tv_messages').select('*').order('created_at',{ascending:false}));res.json({ok:true,messages});}
  catch(e){res.status(500).json({ok:false,error:e.message});}
});
app.post('/api/admin/messages/:id/reply',auth,admin,async(req,res)=>{
  try{const reply=String(req.body.reply||'').trim();if(!reply||reply.length>4000)return fail(res,400,'Reply must be 1 to 4000 characters.');await q(supabase.from('tv_messages').update({reply}).eq('id',req.params.id));res.json({ok:true});}
  catch(e){res.status(500).json({ok:false,error:e.message});}
});
app.post('/api/location',auth,visitor,async(req,res)=>{
  try{const latitude=Number(req.body.latitude),longitude=Number(req.body.longitude),accuracy=Number(req.body.accuracy||0);if(!Number.isFinite(latitude)||latitude < -90||latitude>90||!Number.isFinite(longitude)||longitude < -180||longitude>180)return fail(res,400,'Invalid location coordinates.');await q(supabase.from('tv_locations').upsert({user_id:req.user.id,latitude,longitude,accuracy,updated_at:new Date().toISOString()}));res.json({ok:true});}
  catch(e){res.status(500).json({ok:false,error:e.message});}
});
app.get('/api/admin/locations',auth,admin,async(req,res)=>{
  try{const locations=await q(supabase.from('tv_locations').select('*,tv_users(name,email)').order('updated_at',{ascending:false}));res.json({ok:true,locations});}
  catch(e){res.status(500).json({ok:false,error:e.message});}
});

/* Admin overview and management */
app.get('/api/admin/overview',auth,admin,async(req,res)=>{
  try {
    const [users,trips,bookings,pending,paid]=await Promise.all([
      q(supabase.from('tv_users').select('id',{count:'exact',head:true})),
      q(supabase.from('tv_trips').select('id',{count:'exact',head:true})),
      q(supabase.from('tv_bookings').select('id',{count:'exact',head:true})),
      q(supabase.from('tv_bookings').select('id',{count:'exact',head:true}).in('booking_status',['pending_admin','payment_review'])),
      q(supabase.from('tv_bookings').select('total_price').eq('payment_status','verified'))
    ]);
    const countQuery=async p=>{const {count,error}=await p;if(error)throw error;return count||0;};
    const [userCount,tripCount,bookingCount,pendingCount]=await Promise.all([
      countQuery(supabase.from('tv_users').select('id',{count:'exact',head:true}).eq('role','visitor')),
      countQuery(supabase.from('tv_trips').select('id',{count:'exact',head:true})),
      countQuery(supabase.from('tv_bookings').select('id',{count:'exact',head:true})),
      countQuery(supabase.from('tv_bookings').select('id',{count:'exact',head:true}).in('booking_status',['pending_admin','payment_review']))
    ]);
    res.json({ok:true,stats:{users:userCount,trips:tripCount,bookings:bookingCount,pending:pendingCount,verified_amount:(paid||[]).reduce((s,b)=>s+Number(b.total_price||0),0)}});
  }catch(e){res.status(500).json({ok:false,error:e.message});}
});
app.get('/api/admin/users',auth,admin,async(req,res)=>{
  try{const users=await q(supabase.from('tv_users').select('id,name,email,phone,status,last_login_at,created_at').eq('role','visitor').order('created_at',{ascending:false}));res.json({ok:true,users});}
  catch(e){res.status(500).json({ok:false,error:e.message});}
});
app.patch('/api/admin/users/:id/status',auth,admin,async(req,res)=>{
  try{const status=req.body.status;if(!['active','suspended'].includes(status))return fail(res,400,'Invalid status.');
    await q(supabase.from('tv_users').update({status}).eq('id',req.params.id).eq('role','visitor'));res.json({ok:true});}
  catch(e){res.status(500).json({ok:false,error:e.message});}
});
app.get('/api/admin/bookings',auth,admin,async(req,res)=>{
  try{const bookings=await q(supabase.from('tv_bookings').select('*,tv_users(id,name,email,phone),tv_trips(id,title,price)').order('created_at',{ascending:false}));
    const ids=bookings.map(b=>b.id);let tickets=[];if(ids.length)tickets=await q(supabase.from('tv_tickets').select('id,booking_id,ticket_number,file_name').in('booking_id',ids));
    res.json({ok:true,bookings:bookings.map(b=>({...b,ticket:tickets.find(t=>t.booking_id===b.id)||null}))});}
  catch(e){res.status(500).json({ok:false,error:e.message});}
});
app.get('/api/admin/bookings/:id',auth,admin,async(req,res)=>{
  try{const booking=await q(supabase.from('tv_bookings').select('*,tv_users(*),tv_trips(*)').eq('id',req.params.id).single());
    const ticket=await supabase.from('tv_tickets').select('*').eq('booking_id',booking.id).maybeSingle();
    res.json({ok:true,booking,ticket:ticket.data||null});}
  catch(e){fail(res,404,'Booking not found.');}
});
app.post('/api/admin/bookings/:id/approve',auth,admin,async(req,res)=>{
  try{
    const mode=req.body.mode;
    if(!['with_payment','without_payment'].includes(mode))return fail(res,400,'Choose an approval type.');
    const b=await q(supabase.from('tv_bookings').select('*').eq('id',req.params.id).single());
    if(mode==='with_payment' && b.payment_status!=='submitted' && b.payment_status!=='verified')return fail(res,400,'Payment reference must be submitted and checked first.');
    const update=mode==='with_payment'
      ? {booking_status:'approved_paid',payment_status:'verified',approval_type:mode,updated_at:new Date().toISOString()}
      : {booking_status:'approved_free',payment_status:'waived',approval_type:mode,updated_at:new Date().toISOString()};
    await q(supabase.from('tv_bookings').update(update).eq('id',b.id));
    res.json({ok:true,message:mode==='with_payment'?'Approved with verified payment.':'Approved without payment.'});
  }catch(e){res.status(500).json({ok:false,error:e.message});}
});
app.post('/api/admin/bookings/:id/reject',auth,admin,async(req,res)=>{
  try{await q(supabase.from('tv_bookings').update({booking_status:'rejected',admin_note:String(req.body.note||'').slice(0,500)}).eq('id',req.params.id));res.json({ok:true});}
  catch(e){res.status(500).json({ok:false,error:e.message});}
});
app.post('/api/admin/bookings/:id/cancel',auth,admin,async(req,res)=>{
  try{
    const b=await q(supabase.from('tv_bookings').select('*').eq('id',req.params.id).single());
    if(['cancelled_by_visitor','cancelled_by_admin','rejected'].includes(b.booking_status))return fail(res,409,'This booking is already cancelled or rejected.');
    await q(supabase.from('tv_bookings').update({booking_status:'cancelled_by_admin',admin_note:String(req.body.reason||'Cancelled by admin').slice(0,500),updated_at:new Date().toISOString()}).eq('id',b.id));
    res.json({ok:true,message:'Booking cancelled by admin.'});
  }catch(e){res.status(500).json({ok:false,error:e.message});}
});

app.post('/api/admin/trips',auth,admin,async(req,res)=>{
  try{
    const body=req.body;
    if(!String(body.title||'').trim()||!String(body.description||'').trim())return fail(res,400,'Trip name and description are required.');
    const trip=await q(supabase.from('tv_trips').insert({
      title:String(body.title).trim(),description:String(body.description).trim(),
      photos:Array.isArray(body.photos)?body.photos.filter(x=>typeof x==='string').slice(0,12):[],
      price:Number(body.price||0),start_date:body.start_date||null,end_date:body.end_date||null,
      seats:Number(body.seats||0),itinerary:body.itinerary||'',hotel:body.hotel||'',food:body.food||'',
      transport:body.transport||'',is_published:body.is_published!==false
    }).select().single());res.json({ok:true,trip});
  }catch(e){res.status(500).json({ok:false,error:e.message});}
});
app.put('/api/admin/trips/:id',auth,admin,async(req,res)=>{
  try{const b={...req.body,updated_at:new Date().toISOString()};delete b.id;delete b.created_at;
    const trip=await q(supabase.from('tv_trips').update(b).eq('id',req.params.id).select().single());res.json({ok:true,trip});}
  catch(e){res.status(500).json({ok:false,error:e.message});}
});
app.delete('/api/admin/trips/:id',auth,admin,async(req,res)=>{
  try{
    const linked=await q(supabase.from('tv_bookings').select('id').eq('trip_id',req.params.id));
    const ids=linked.map(x=>x.id);
    if(ids.length){
      const tickets=await q(supabase.from('tv_tickets').select('storage_path').in('booking_id',ids));
      const paths=tickets.map(x=>x.storage_path).filter(Boolean);
      if(paths.length){const removed=await supabase.storage.from(PRIVATE_BUCKET).remove(paths);if(removed.error)throw removed.error;}
      await q(supabase.from('tv_tickets').delete().in('booking_id',ids));
      await q(supabase.from('tv_payments').delete().in('booking_id',ids));
      await q(supabase.from('tv_bookings').delete().in('id',ids));
    }
    await q(supabase.from('tv_trips').delete().eq('id',req.params.id));res.json({ok:true,deleted_bookings:ids.length});
  }catch(e){res.status(500).json({ok:false,error:e.message});}
});
app.post('/api/admin/tickets/:bookingId',auth,admin,upload.single('ticket'),async(req,res)=>{
  try{
    if(!req.file)return fail(res,400,'Select a PDF or image ticket.');
    const b=await q(supabase.from('tv_bookings').select('id,booking_status').eq('id',req.params.bookingId).single());
    if(!['approved_paid','approved_free'].includes(b.booking_status))return fail(res,409,'Approve the booking before uploading a ticket.');
    const ticketNumber=String(req.body.ticket_number||'').trim();
    if(!ticketNumber)return fail(res,400,'Ticket number is required.');
    const old=await supabase.from('tv_tickets').select('*').eq('booking_id',b.id).maybeSingle();
    if(old.data) await supabase.storage.from(PRIVATE_BUCKET).remove([old.data.storage_path]);
    const ext=req.file.mimetype==='application/pdf'?'pdf':(req.file.originalname.split('.').pop()||'img').replace(/[^a-z0-9]/gi,'').toLowerCase();
    const storagePath=`tickets/${b.id}/${crypto.randomUUID()}.${ext}`;
    const stored=await supabase.storage.from(PRIVATE_BUCKET).upload(storagePath,req.file.buffer,{contentType:req.file.mimetype,upsert:false});
    if(stored.error)throw stored.error;
    const record={booking_id:b.id,storage_path:storagePath,file_name:req.file.originalname,ticket_number:ticketNumber,uploaded_by:req.user.id};
    if(old.data) await q(supabase.from('tv_tickets').update(record).eq('booking_id',b.id));
    else await q(supabase.from('tv_tickets').insert(record));
    res.json({ok:true,message:'Ticket uploaded.'});
  }catch(e){res.status(500).json({ok:false,error:e.message});}
});
app.delete('/api/admin/tickets/:bookingId',auth,admin,async(req,res)=>{
  try{
    const t=await q(supabase.from('tv_tickets').select('*').eq('booking_id',req.params.bookingId).single());
    const removed=await supabase.storage.from(PRIVATE_BUCKET).remove([t.storage_path]);
    if(removed.error)throw removed.error;
    await q(supabase.from('tv_tickets').delete().eq('booking_id',req.params.bookingId));
    res.json({ok:true,message:'Ticket deleted. It is no longer available in the customer dashboard.'});
  }catch(e){fail(res,404,'Ticket not found or could not be deleted.');}
});

app.use((err,req,res,next)=>{
  console.error(err);
  res.status(400).json({ok:false,error:err.message||'Request failed.'});
});
app.get('*',(req,res)=>res.sendFile(path.join(__dirname,'public','index.html')));

await ensureAdmin().catch(e=>console.error('Admin bootstrap failed:',e.message));
app.listen(PORT,()=>console.log(`TripVista running on ${PORT}`));
