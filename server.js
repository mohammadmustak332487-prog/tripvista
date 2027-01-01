import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import { createClient } from '@supabase/supabase-js';

const app=express();
app.set('trust proxy',1);
app.use(cors());
app.use(express.json({limit:'2mb'}));
app.use(express.static('public'));

const required=['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','APP_SECRET','ADMIN_EMAIL','ADMIN_PASSWORD'];
const missing=required.filter(k=>!process.env[k]);
if(missing.length) console.warn('Missing environment variables:',missing.join(', '));
const supabase=createClient(process.env.SUPABASE_URL||'https://example.supabase.co',process.env.SUPABASE_SERVICE_ROLE_KEY||'missing');
const bucket='tripvista-files';
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:12*1024*1024}});
const secret=process.env.APP_SECRET||'development-only-secret-change-me';

const fail=(res,e,status=400)=>res.status(status).json({error:e?.message||String(e)});
const sign=(payload)=>jwt.sign(payload,secret,{expiresIn:'7d'});
function auth(req,res,next){
  try{
    const token=(req.headers.authorization||'').replace(/^Bearer\s+/i,'');
    if(!token) return res.status(401).json({error:'Login required'});
    req.actor=jwt.verify(token,secret); next();
  }catch{return res.status(401).json({error:'Session expired. Please login again.'});}
}
const admin=(req,res,next)=>req.actor?.role==='admin'?next():res.status(403).json({error:'Admin access required'});
async function rows(query){const {data,error}=await query;if(error)throw error;return data;}
async function one(query){const d=await rows(query);return d?.[0]||null;}

app.get('/api/health',(req,res)=>res.json({ok:true,app:'TripVista'}));
app.get('/api/config',(req,res)=>res.json({upiQrUrl:process.env.UPI_QR_URL||'',gatewayEnabled:process.env.PAYMENT_GATEWAY_ENABLED==='true'}));

app.post('/api/register',async(req,res)=>{
 try{
  const {name,email,password,phone=''}=req.body;
  if(!name||!email||!password||password.length<8) return res.status(400).json({error:'Name, valid email and password (8+ characters) are required'});
  const normalized=email.trim().toLowerCase();
  const exists=await one(supabase.from('tv_users').select('id').eq('email',normalized));
  if(exists)return res.status(409).json({error:'Email is already registered'});
  const user=await one(supabase.from('tv_users').insert({name:name.trim(),email:normalized,phone,password_hash:await bcrypt.hash(password,12)}).select('id,name,email,status'));
  res.json({token:sign({id:user.id,role:'user'}),user});
 }catch(e){fail(res,e)}
});
app.post('/api/login',async(req,res)=>{
 try{
  const {email,password}=req.body;
  if(email?.toLowerCase()===process.env.ADMIN_EMAIL?.toLowerCase() && password===process.env.ADMIN_PASSWORD)
   return res.json({token:sign({id:'admin',role:'admin'}),user:{name:'Administrator',email,role:'admin'}});
  const user=await one(supabase.from('tv_users').select('*').eq('email',(email||'').trim().toLowerCase()));
  if(!user||!(await bcrypt.compare(password||'',user.password_hash)))return res.status(401).json({error:'Invalid email or password'});
  if(user.status!=='active')return res.status(403).json({error:'Your account is currently suspended'});
  res.json({token:sign({id:user.id,role:'user'}),user:{id:user.id,name:user.name,email:user.email}});
 }catch(e){fail(res,e)}
});
app.get('/api/trips',async(req,res)=>{
 try{res.json(await rows(supabase.from('tv_trips').select('*').eq('is_published',true).order('start_date')))}catch(e){fail(res,e)}
});
app.get('/api/trips/:id',async(req,res)=>{
 try{const trip=await one(supabase.from('tv_trips').select('*').eq('id',req.params.id).eq('is_published',true));if(!trip)return res.status(404).json({error:'Trip not found'});res.json(trip)}catch(e){fail(res,e)}
});
app.get('/api/me',auth,async(req,res)=>{
 if(req.actor.role==='admin')return res.json({role:'admin'});
 try{const user=await one(supabase.from('tv_users').select('id,name,email,phone,status,created_at').eq('id',req.actor.id));res.json(user)}catch(e){fail(res,e)}
});
app.get('/api/my/bookings',auth,async(req,res)=>{
 if(req.actor.role==='admin')return res.status(400).json({error:'User account required'});
 try{
  const bookings=await rows(supabase.from('tv_bookings').select('*,tv_trips(title,destination,start_date,end_date,image_url),tv_payments(status,method,transaction_ref),tv_tickets(id,file_name)').eq('user_id',req.actor.id).order('created_at',{ascending:false}));
  res.json(bookings);
 }catch(e){fail(res,e)}
});
app.post('/api/bookings',auth,async(req,res)=>{
 try{
  if(req.actor.role!=='user')return res.status(403).json({error:'User account required'});
  const {tripId,travellers=1}=req.body;
  const count=Math.max(1,Math.min(20,Number(travellers)||1));
  const trip=await one(supabase.from('tv_trips').select('*').eq('id',tripId).eq('is_published',true));
  if(!trip)return res.status(404).json({error:'Trip not found'});
  const already=await rows(supabase.from('tv_bookings').select('travellers').eq('trip_id',tripId).in('status',['payment_review','confirmed']));
  const reserved=already.reduce((n,b)=>n+Number(b.travellers),0);
  if(reserved+count>trip.seats_total)return res.status(409).json({error:'Not enough seats available'});
  const booking=await one(supabase.from('tv_bookings').insert({user_id:req.actor.id,trip_id:tripId,travellers:count,total_amount:Number(trip.price)*count}).select('*'));
  res.json(booking);
 }catch(e){fail(res,e)}
});
app.post('/api/bookings/:id/payment',auth,async(req,res)=>{
 try{
  const booking=await one(supabase.from('tv_bookings').select('*').eq('id',req.params.id).eq('user_id',req.actor.id));
  if(!booking)return res.status(404).json({error:'Booking not found'});
  const {method,transactionRef}=req.body;
  if(!['upi','gateway'].includes(method))return res.status(400).json({error:'Invalid payment method'});
  if(method==='gateway')return res.status(400).json({error:'Online gateway is not configured. Ask the site owner to enable an authorized merchant integration.'});
  if(!transactionRef?.trim())return res.status(400).json({error:'Enter your UPI transaction reference'});
  const payment=await one(supabase.from('tv_payments').insert({booking_id:booking.id,method,transaction_ref:transactionRef.trim(),amount:booking.total_amount}).select('*'));
  await supabase.from('tv_bookings').update({status:'payment_review'}).eq('id',booking.id);
  res.json(payment);
 }catch(e){fail(res,e)}
});
app.post('/api/contact',async(req,res)=>{
 try{const {name,email,message}=req.body;if(!name||!email||!message)return res.status(400).json({error:'All fields are required'});await supabase.from('tv_messages').insert({name,email,message});res.json({ok:true})}catch(e){fail(res,e)}
});

app.get('/api/admin/overview',auth,admin,async(req,res)=>{
 try{
  const [users,bookings,payments,trips]=await Promise.all([
   rows(supabase.from('tv_users').select('id',{count:'exact',head:true})),
   rows(supabase.from('tv_bookings').select('id,status,total_amount')),
   rows(supabase.from('tv_payments').select('id,status,amount')),
   rows(supabase.from('tv_trips').select('id'))
  ]);
  res.json({users:users.length,bookings:bookings.length,payments:payments.length,trips:trips.length,paid:payments.filter(p=>p.status==='verified').reduce((a,p)=>a+Number(p.amount),0),pending:payments.filter(p=>p.status==='pending').length});
 }catch(e){fail(res,e)}
});
app.get('/api/admin/users',auth,admin,async(req,res)=>{try{res.json(await rows(supabase.from('tv_users').select('id,name,email,phone,status,created_at').order('created_at',{ascending:false})))}catch(e){fail(res,e)}});
app.patch('/api/admin/users/:id',auth,admin,async(req,res)=>{try{const status=req.body.status;if(!['active','suspended'].includes(status))return res.status(400).json({error:'Invalid status'});res.json(await one(supabase.from('tv_users').update({status}).eq('id',req.params.id).select('id,name,status')))}catch(e){fail(res,e)}});
app.get('/api/admin/bookings',auth,admin,async(req,res)=>{try{res.json(await rows(supabase.from('tv_bookings').select('*,tv_users(name,email,phone),tv_trips(title,destination),tv_payments(*),tv_tickets(*)').order('created_at',{ascending:false})))}catch(e){fail(res,e)}});
app.patch('/api/admin/payments/:id',auth,admin,async(req,res)=>{
 try{const status=req.body.status;if(!['verified','rejected'].includes(status))return res.status(400).json({error:'Invalid status'});const p=await one(supabase.from('tv_payments').update({status}).eq('id',req.params.id).select('*'));await supabase.from('tv_bookings').update({status:status==='verified'?'confirmed':'pending_payment'}).eq('id',p.booking_id);res.json(p)}catch(e){fail(res,e)}
});
app.post('/api/admin/trips',auth,admin,async(req,res)=>{
 try{const t=req.body;if(!t.title||!t.destination)return res.status(400).json({error:'Trip title and destination required'});res.json(await one(supabase.from('tv_trips').insert({...t,price:Number(t.price||0),seats_total:Number(t.seats_total||20),is_published:true}).select('*')))}catch(e){fail(res,e)}
});
app.put('/api/admin/trips/:id',auth,admin,async(req,res)=>{try{res.json(await one(supabase.from('tv_trips').update(req.body).eq('id',req.params.id).select('*')))}catch(e){fail(res,e)}});
app.delete('/api/admin/trips/:id',auth,admin,async(req,res)=>{try{await supabase.from('tv_trips').delete().eq('id',req.params.id);res.json({ok:true})}catch(e){fail(res,e)}});
app.post('/api/admin/trips/:id/image',auth,admin,upload.single('file'),async(req,res)=>{
 try{if(!req.file)return res.status(400).json({error:'Choose an image'});const path=`trips/${req.params.id}/${Date.now()}-${req.file.originalname.replace(/[^a-z0-9._-]/gi,'_')}`;const {error}=await supabase.storage.from(bucket).upload(path,req.file.buffer,{contentType:req.file.mimetype,upsert:true});if(error)throw error;const {data}=supabase.storage.from(bucket).getPublicUrl(path);await supabase.from('tv_trips').update({image_url:data.publicUrl}).eq('id',req.params.id);res.json({url:data.publicUrl})}catch(e){fail(res,e)}
});
app.get('/api/admin/messages',auth,admin,async(req,res)=>{try{res.json(await rows(supabase.from('tv_messages').select('*').order('created_at',{ascending:false})))}catch(e){fail(res,e)}});
app.patch('/api/admin/messages/:id',auth,admin,async(req,res)=>{try{res.json(await one(supabase.from('tv_messages').update({reply:req.body.reply||''}).eq('id',req.params.id).select('*')))}catch(e){fail(res,e)}});
app.post('/api/admin/bookings/:id/ticket',auth,admin,upload.single('file'),async(req,res)=>{
 try{
  if(!req.file||req.file.mimetype!=='application/pdf')return res.status(400).json({error:'Upload a PDF ticket'});
  const path=`tickets/${req.params.id}/${Date.now()}-${req.file.originalname.replace(/[^a-z0-9._-]/gi,'_')}`;
  const {error}=await supabase.storage.from(bucket).upload(path,req.file.buffer,{contentType:'application/pdf',upsert:true});if(error)throw error;
  const ticket=await one(supabase.from('tv_tickets').upsert({booking_id:req.params.id,file_path:path,file_name:req.file.originalname},{onConflict:'booking_id'}).select('*'));
  res.json(ticket);
 }catch(e){fail(res,e)}
});
app.get('/api/tickets/:bookingId',auth,async(req,res)=>{
 try{
  let q=supabase.from('tv_tickets').select('*').eq('booking_id',req.params.bookingId);
  if(req.actor.role!=='admin'){const b=await one(supabase.from('tv_bookings').select('id').eq('id',req.params.bookingId).eq('user_id',req.actor.id));if(!b)return res.status(404).json({error:'Ticket not found'});}
  const t=await one(q);if(!t)return res.status(404).json({error:'Ticket not uploaded yet'});
  const {data,error}=await supabase.storage.from(bucket).createSignedUrl(t.file_path,60*5);if(error)throw error;res.json({url:data.signedUrl,fileName:t.file_name});
 }catch(e){fail(res,e)}
});

app.listen(process.env.PORT||10000,()=>console.log(`TripVista running on ${process.env.PORT||10000}`));
