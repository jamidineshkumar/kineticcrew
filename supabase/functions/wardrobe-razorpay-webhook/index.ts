import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
async function hmacHex(secret:string,message:string){const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);const bytes=new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(message)));return [...bytes].map(b=>b.toString(16).padStart(2,"0")).join("");}
function safeEqual(a:string,b:string){if(a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0;}
Deno.serve(async(req:Request)=>{if(req.method!=="POST")return new Response("Method not allowed",{status:405});try{
 const secret=Deno.env.get("RAZORPAY_WEBHOOK_SECRET")||"",signature=req.headers.get("x-razorpay-signature")||"";if(!secret)return new Response("Webhook secret is not configured.",{status:503});const raw=await req.text();if(!signature||!safeEqual(await hmacHex(secret,raw),signature))return new Response("Invalid webhook signature.",{status:401});
 const event=JSON.parse(raw),kind=String(event.event||""),payment=event.payload?.payment?.entity;if(!payment?.order_id)return new Response("Ignored.",{status:200});
 const url=Deno.env.get("SUPABASE_URL")!,service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,admin=createClient(url,service,{auth:{persistSession:false}});
 const {data:order,error}=await admin.from("crew_wardrobe_orders").select("id,order_code,member_id,status,payment_status,total_paise").eq("razorpay_order_id",payment.order_id).maybeSingle();if(error)throw error;if(!order)return new Response("Unknown order.",{status:200});
 if(["payment.captured","order.paid"].includes(kind)){
  if(Number(payment.amount)!==Number(order.total_paise)||payment.currency!=="INR")return new Response("Amount mismatch.",{status:400});
  if(order.payment_status!=="paid"){
   const now=new Date().toISOString();const {data:updated,error:updateError}=await admin.from("crew_wardrobe_orders").update({payment_status:"paid",razorpay_payment_id:payment.id,paid_at:now,status:"payment_confirmed",updated_at:now}).eq("id",order.id).neq("payment_status","paid").select("id").maybeSingle();if(updateError)throw updateError;
   if(updated){const {error:eventError}=await admin.from("crew_wardrobe_order_events").insert({order_id:order.id,status:"payment_confirmed",note:"Razorpay payment captured and verified by webhook. Payment ID: "+payment.id,actor_id:order.member_id});if(eventError)console.error("Could not add payment event:",eventError);}
  }
 }else if(kind==="payment.failed"&&order.payment_status!=="paid"){
  const {error:updateError}=await admin.from("crew_wardrobe_orders").update({payment_status:"failed",updated_at:new Date().toISOString()}).eq("id",order.id).neq("payment_status","paid");if(updateError)throw updateError;
 }else if(kind==="refund.processed"){
  const {error:updateError}=await admin.from("crew_wardrobe_orders").update({payment_status:"refunded",updated_at:new Date().toISOString()}).eq("id",order.id);if(updateError)throw updateError;
 }
 return new Response("ok",{status:200});
 }catch(error){console.error("wardrobe-razorpay-webhook:",error);return new Response("Webhook processing failed.",{status:500});}});
