(()=> {
 'use strict';
 const SELECTOR='[data-kc-weather]';
 const WEATHER_URL='https://api.open-meteo.com/v1/forecast';
 const GEO_URL='https://api.bigdatacloud.net/data/reverse-geocode-client';
 let activeHost=null, loading=false, lastFetch=0, lastPosition=null;

 const weatherType=code=>{
  if(code===0)return ['sunny','Clear sky'];
  if(code===1)return ['sunny','Mainly clear'];
  if(code===2)return ['partly','Partly cloudy'];
  if(code===3)return ['cloudy','Overcast'];
  if(code===45||code===48)return ['fog','Foggy'];
  if([51,53,55,56,57].includes(code))return ['drizzle','Drizzle'];
  if([61,63,65,66,67,80,81,82].includes(code))return ['rain','Rain'];
  if([71,73,75,77,85,86].includes(code))return ['snow','Snow'];
  if([95,96,99].includes(code))return ['storm','Thunderstorm'];
  return ['cloudy','Current conditions'];
 };
 const scene=(type)=>{
  const sun='<span class="kc-weather-sun"><i class="kc-weather-rays"></i><i class="kc-weather-core"></i></span>';
  const cloud='<span class="kc-weather-cloud"><i></i><b></b></span>';
  const drops='<span class="kc-weather-drops"><i></i><i></i><i></i><i></i><i></i></span>';
  const bolt='<span class="kc-weather-bolt">ϟ</span>';
  if(type==='sunny')return sun;
  if(type==='partly')return sun+cloud;
  if(type==='cloudy')return cloud+'<span class="kc-weather-cloud kc-weather-cloud-back"><i></i><b></b></span>';
  if(type==='fog')return cloud+'<span class="kc-weather-fog-lines"><i></i><i></i><i></i></span>';
  if(type==='drizzle')return cloud+drops;
  if(type==='rain')return cloud+drops;
  if(type==='snow')return cloud+'<span class="kc-weather-snowflakes"><i>✦</i><i>✧</i><i>✦</i><i>✧</i></span>';
  if(type==='storm')return cloud+drops+bolt;
  return cloud;
 };
 const escapeHTML=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const render=(host,{type='cloudy',temp='--',condition='Getting your local weather…',place='',feels='',humidity='',wind='',state='loading',message='' }={})=>{
  if(!host||!host.isConnected)return;
  const extra=[feels?('Feels like '+feels+'°C'):'',humidity?('Humidity '+humidity+'%'):'',wind?('Wind '+wind+' km/h'):''].filter(Boolean).join(' · ');
  const location=place?' · '+place:'';
  host.dataset.weatherState=state;
  host.innerHTML='<button class="kc-weather-scene is-'+type+'" type="button" data-kc-weather-refresh aria-label="Refresh local weather" title="Refresh weather">'+scene(type)+'</button>'+
   '<span class="kc-weather-reading"><strong>'+escapeHTML(temp)+'°C'+(temp!=='--'?'<small class="kc-weather-fahrenheit">'+Math.round(Number(temp)*9/5+32)+'°F</small>':'')+'</strong>'+
   '<small>'+escapeHTML(condition+location)+'</small><em>'+(extra?escapeHTML(extra):escapeHTML(message||'Using your device location'))+'</em></span>';
 };
 const getPosition=()=>new Promise((resolve,reject)=>{
  if(!navigator.geolocation){reject(new Error('Location is not available in this browser.'));return;}
  navigator.geolocation.getCurrentPosition(resolve,reject,{enableHighAccuracy:true,timeout:20000,maximumAge:0});
 });
 const getPlace=async(lat,lon)=>{
  try{
   const url=GEO_URL+'?latitude='+encodeURIComponent(lat)+'&longitude='+encodeURIComponent(lon)+'&localityLanguage=en';
   const response=await fetch(url,{headers:{Accept:'application/json'},cache:'no-store'});
   if(!response.ok)return '';
   const d=await response.json();
   return d.city||d.locality||d.principalSubdivision||d.localityInfo?.administrative?.[0]?.name||'';
  }catch(_){return '';}
 };
 const getWeather=async(lat,lon)=>{
  const url=WEATHER_URL+'?latitude='+encodeURIComponent(lat)+'&longitude='+encodeURIComponent(lon)+'&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&temperature_unit=celsius&wind_speed_unit=kmh&timezone=auto';
  const response=await fetch(url,{headers:{Accept:'application/json'},cache:'no-store'});
  if(!response.ok)throw new Error('Weather service returned '+response.status);
  const data=await response.json(),c=data.current;
  if(!c||!Number.isFinite(Number(c.temperature_2m))||!Number.isFinite(Number(c.weather_code)))throw new Error('Weather data is incomplete.');
  const age=Date.now()-new Date(c.time).getTime();
  if(Number.isFinite(age)&&age>3*60*60*1000)throw new Error('Weather data is too old. Please refresh.');
  return c;
 };
 async function load(host,{force=false}={}){
  if(!host)return;
  activeHost=host;
  if(loading)return;
  if(!force&&lastPosition&&Date.now()-lastFetch<5*60*1000){
   return;
  }
  loading=true;
  render(host,{type:'partly',temp:'--',condition:'Finding your location…',message:'Getting a fresh GPS reading'});
  try{
   const position=await getPosition();
   const {latitude,longitude,accuracy}=position.coords;
   if(!Number.isFinite(latitude)||!Number.isFinite(longitude))throw new Error('Your device did not return valid coordinates.');
   const [current,place]=await Promise.all([getWeather(latitude,longitude),getPlace(latitude,longitude)]);
   const [type,condition]=weatherType(Number(current.weather_code));
   const temp=Math.round(Number(current.temperature_2m));
   render(host,{type,temp,condition,place,feels:Math.round(Number(current.apparent_temperature)),humidity:Math.round(Number(current.relative_humidity_2m)),wind:Math.round(Number(current.wind_speed_10m)),state:'ready'});
   lastPosition={latitude,longitude,accuracy};
   lastFetch=Date.now();
  }catch(error){
   const denied=error&&error.code===1;
   const timeout=error&&error.code===3;
   render(host,{type:'cloudy',temp:'--',condition:denied?'Location permission needed':timeout?'GPS is taking too long':'Weather unavailable',message:denied?'Allow location access in your browser or app settings, then tap to retry.':timeout?'Move to an area with a clearer GPS signal and tap to retry.':'Check your connection and tap the weather icon to try again.',state:'error'});
  }finally{loading=false;}
 }
 const observe=()=>{
  const host=document.querySelector('#app '+SELECTOR);
  if(host&&host!==activeHost){activeHost=host;load(host);}
 };
 document.addEventListener('click',event=>{
  const button=event.target.closest('[data-kc-weather-refresh]');
  if(!button)return;
  const host=button.closest(SELECTOR);
  if(host){lastFetch=0;load(host,{force:true});}
 });
 const start=()=>{
  const app=document.getElementById('app');
  if(app)new MutationObserver(observe).observe(app,{childList:true,subtree:true});
  observe();
 };
 document.addEventListener('visibilitychange',()=>{
  if(!document.hidden&&activeHost&&document.body.classList.contains('kc-home-screen')&&Date.now()-lastFetch>10*60*1000)load(activeHost,{force:true});
 });
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();