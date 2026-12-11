import { createClient } from "npm:@supabase/supabase-js@2";
import nodemailer from "npm:nodemailer@6.9.16";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
const esc=(v:unknown)=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json({error:"POST required."},405);
 const url=Deno.env.get("SUPABASE_URL")!,anon=Deno.env.get("SUPABASE_ANON_KEY")!,service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
 const userClient=createClient(url,anon,{global:{headers:{Authorization:req.headers.get("Authorization")||""}}});
 const {data:authData,error:authError}=await userClient.auth.getUser();
 if(authError||!authData.user)return json({error:"Sign in required."},401);
 const admin=createClient(url,service);
 try{
  const body=await req.json(),orderId=String(body.orderId||"");
  if(!/^[0-9a-f-]{36}$/i.test(orderId))return json({error:"A valid wardrobe order is required."},400);
  const [{data:actor,error:actorError},{data:order,error:orderError}]=await Promise.all([
   admin.from("crew_profiles").select("auth_id,role,approval_status").eq("auth_id",authData.user.id).maybeSingle(),
   admin.from("crew_wardrobe_orders").select("id,order_code,item_id,member_id,quantity,size,status,tracking_token,delivery_otp,delivery_otp_expires_at").eq("id",orderId).maybeSingle()
  ]);
  if(actorError)throw actorError;if(orderError)throw orderError;
  if(!actor||actor.approval_status!=="approved"||!["admin","super_admin"].includes(actor.role))return json({error:"Approved wardrobe admin access required."},403);
  if(!order)return json({error:"Wardrobe order not found."},404);
  if(!["out_for_delivery","collect_from_admin"].includes(order.status)||!order.delivery_otp||!order.delivery_otp_expires_at||new Date(order.delivery_otp_expires_at).getTime()<=Date.now())return json({error:"The order does not have an active delivery OTP."},409);
  const [{data:member,error:memberError},{data:item,error:itemError}]=await Promise.all([
   admin.from("crew_profiles").select("auth_id,name,email").eq("auth_id",order.member_id).maybeSingle(),
   admin.from("crew_wardrobe_items").select("title,category").eq("id",order.item_id).maybeSingle()
  ]);
  if(memberError)throw memberError;if(itemError)throw itemError;
  if(!member)return json({error:"Order member profile not found."},404);
  const email=String(member.email||"").trim().toLowerCase();
  if(!/^\S+@\S+\.\S+$/.test(email))return json({error:"The member does not have a valid email address."},400);
  const key="wardrobe-delivery-otp:"+order.id;
  const stale=new Date(Date.now()-15*60*1000).toISOString();
  await admin.from("crew_email_delivery_log").delete().eq("idempotency_key",key).eq("recipient_email",email).eq("status","sending").lt("created_at",stale);
  const {data:claim,error:claimError}=await admin.from("crew_email_delivery_log").insert({idempotency_key:key,recipient_email:email,status:"sending"}).select("recipient_email").maybeSingle();
  if(claimError?.code==="23505")return json({ok:true,alreadySent:true,sent:false,message:"The delivery OTP email has already been sent."});
  if(claimError)throw claimError;
  if(!claim)return json({ok:true,alreadySent:true,sent:false,message:"The delivery OTP email is already being sent."});
  const smtpUser=Deno.env.get("SMTP_USER")||"kineticcreww@gmail.com",smtpPass=Deno.env.get("SMTP_PASS");
  if(!smtpPass){await admin.from("crew_email_delivery_log").delete().eq("idempotency_key",key).eq("recipient_email",email);return json({error:"SMTP_PASS is not configured in Supabase Edge Function secrets."},503);}
  const appOrigin=(Deno.env.get("KC_APP_ORIGIN")||"https://kineticcrew.vercel.app").replace(/\/+$/,"");
  const trackingUrl=appOrigin+"/app?wardrobe_track="+encodeURIComponent(String(order.tracking_token));
  const product=String(item?.title||"Kinetic Crew wardrobe item"),expiry=new Date(order.delivery_otp_expires_at).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"});
  const subject="Your Kinetic Crew delivery OTP · "+order.order_code;
  const mailer=nodemailer.createTransport({host:"smtp.gmail.com",port:465,secure:true,auth:{user:smtpUser,pass:smtpPass}});
  try{
   await mailer.sendMail({
    from:'"KINETIC CREW" <'+smtpUser+'>',to:email,subject,
    text:"Hi "+String(member.name||"Crew member")+",\n\nYour "+product+" is out for delivery.\nOrder: "+order.order_code+"\nDelivery OTP: "+order.delivery_otp+"\nThis code expires: "+expiry+"\n\nShow this code to the Kinetic Crew admin to verify handover. Keep it private and do not share it before collection.\n\nView your live order and OTP in My Orders: "+trackingUrl+"\n\nKinetic Crew",
    html:'<div style="margin:0;padding:32px 14px;background:#090910;color:#f8f5fa;font-family:Arial,sans-serif"><div style="max-width:560px;margin:auto;padding:26px;border:1px solid #ffffff24;border-radius:22px;background:linear-gradient(145deg,#24202e,#12131a)"><p style="color:#e9a1cb;font-size:10px;letter-spacing:3px;font-weight:bold">KINETIC CREW · WARDROBE</p><h1 style="font-size:25px">Your order is out for delivery.</h1><p style="color:#e5e1e8;line-height:1.65">Hi '+esc(member.name||"Crew member")+', your '+esc(product)+' is on its way to the Kinetic Crew collection point.</p><div style="padding:20px;border-radius:14px;background:#ffffff0b;line-height:1.8"><small style="color:#c9a6dc;letter-spacing:2px">YOUR SIX-DIGIT DELIVERY OTP</small><div style="font-size:38px;font-weight:bold;letter-spacing:9px;padding:10px 0;color:#fff">'+esc(order.delivery_otp)+'</div><b>Order</b> · '+esc(order.order_code)+'<br><b>Item</b> · '+esc(product)+'<br><b>Expires</b> · '+esc(expiry)+'</div><p style="color:#d6c9dc;line-height:1.6">Show this code to the Kinetic Crew admin when handing over your order. Keep it private and do not share it before collection. You can also view the same OTP in My Orders.</p><p style="margin-top:24px"><a href="'+esc(trackingUrl)+'" style="display:inline-block;padding:14px 20px;border-radius:12px;background:#e9a0d0;color:#19121c;text-decoration:none;font-weight:bold">Open My Orders ↗</a></p><p style="margin-top:25px;color:#928a9a;font-size:11px">Move as one · Kinetic Crew</p></div></div>'
   });
  }catch(error){
   await admin.from("crew_email_delivery_log").delete().eq("idempotency_key",key).eq("recipient_email",email);
   throw error;
  }
  const {error:logError}=await admin.from("crew_email_delivery_log").update({status:"sent",sent_at:new Date().toISOString()}).eq("idempotency_key",key).eq("recipient_email",email);
  if(logError)console.error("OTP email sent; delivery log update failed:",logError);
  return json({ok:true,sent:true,logWarning:!!logError,message:"Delivery OTP email sent."});
 }catch(error){console.error("notify-wardrobe-delivery-otp:",error);return json({error:error instanceof Error?error.message:"Delivery OTP email failed."},500);}
});