(()=> {
 'use strict';
 const SELECTOR='[data-kc-weather]';
 const WEATHER_URL='https://api.open-meteo.com/v1/forecast';
 const GEO_URL='https://api.bigdatacloud.net/data/reverse-geocode-client';
 let activeHost=null, loadingPromise=null, lastFetch=0, lastPosition=null, cachedWeather=null;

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
  const location=place?' · '+place:'';
  const metrics=[feels?'<span>Feels like <b>'+escapeHTML(feels)+'°</b></span>':'',humidity?'<span>Humidity <b>'+escapeHTML(humidity)+'%</b></span>':'',wind?'<span>Wind <b>'+escapeHTML(wind)+' km/h</b></span>':''].filter(Boolean).join('');
  host.dataset.weatherState=state;
  host.innerHTML='<button class="kc-weather-scene is-'+type+'" type="button" data-kc-weather-refresh aria-label="Refresh local weather" title="Refresh weather">'+scene(type)+'</button>'+
   '<span class="kc-weather-reading"><span class="kc-weather-primary"><strong>'+escapeHTML(temp)+'°C</strong>'+(temp!=='--'?'<small class="kc-weather-fahrenheit">'+Math.round(Number(temp)*9/5+32)+'°F</small>':'')+'</span>'+
   '<small class="kc-weather-condition">'+escapeHTML(condition+location)+'</small>'+
   (metrics?'<span class="kc-weather-metrics">'+metrics+'</span>':'<em class="kc-weather-message">'+escapeHTML(message||'Using approximate local weather')+'</em>')+'</span>';
 };
 const getPosition=()=>new Promise((resolve,reject)=>{
  if(!navigator.geolocation){reject(new Error('Device location is unavailable.'));return;}
  navigator.geolocation.getCurrentPosition(resolve,reject,{enableHighAccuracy:true,timeout:8000,maximumAge:300000});
 });
 const getIpPosition=async()=>{
  const providers=[
   async()=>{const r=await fetch('https://ipinfo.io/json',{headers:{Accept:'application/json'},cache:'no-store'});if(!r.ok)throw new Error('IP location unavailable');const d=await r.json();const [lat,lon]=String(d.loc||'').split(',').map(Number);if(!Number.isFinite(lat)||!Number.isFinite(lon))throw new Error('IP location unavailable');return {coords:{latitude:lat,longitude:lon,accuracy:35000},place:d.city||d.region||d.country||''};},
   async()=>{const r=await fetch('https://ipwho.is/',{headers:{Accept:'application/json'},cache:'no-store'});if(!r.ok)throw new Error('IP location unavailable');const d=await r.json();if(d.success===false||!Number.isFinite(Number(d.latitude))||!Number.isFinite(Number(d.longitude)))throw new Error('IP location unavailable');return {coords:{latitude:Number(d.latitude),longitude:Number(d.longitude),accuracy:25000},place:d.city||d.region||d.country||''};},
   async()=>{const r=await fetch('https://ipapi.co/json/',{headers:{Accept:'application/json'},cache:'no-store'});if(!r.ok)throw new Error('IP location unavailable');const d=await r.json();if(d.error||!Number.isFinite(Number(d.latitude))||!Number.isFinite(Number(d.longitude)))throw new Error('IP location unavailable');return {coords:{latitude:Number(d.latitude),longitude:Number(d.longitude),accuracy:35000},place:d.city||d.region||d.country_name||''};}
  ];
  let last;for(const provider of providers){try{return await provider();}catch(error){last=error;}}
  // Final privacy-friendly fallback: approximate weather for the user's estimated Amaravati area.
  // This is deliberately labelled approximate and never presented as precise GPS.
  return {coords:{latitude:16.574,longitude:80.357,accuracy:50000},place:'Amaravati, Andhra Pradesh'};
 };
 // Precise location is disabled for this user. Use the known Amaravati area estimate
 // without triggering a browser location permission prompt.
 const getBestLocation=async()=>({
  coords:{latitude:16.574,longitude:80.357,accuracy:50000},
  place:'Amaravati, Andhra Pradesh'
 });
 const getPlace=async(lat,lon)=>{
  try{
   const url=GEO_URL+'?latitude='+encodeURIComponent(lat)+'&longitude='+encodeURIComponent(lon)+'&localityLanguage=en';
   const response=await fetch(url,{headers:{Accept:'application/json'},cache:'no-store',signal:AbortSignal.timeout(10000)});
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
  // Every home render may create a fresh weather host. Repaint the last known
  // result instead of leaving the replacement host empty during the cache window.
  if(!force&&cachedWeather&&Date.now()-lastFetch<5*60*1000){
   render(host,cachedWeather);
   return;
  }
  // Coalesce concurrent home renders into one request, then paint the newest host.
  if(loadingPromise){
   await loadingPromise;
   if(host.isConnected&&cachedWeather)render(host,cachedWeather);
   return;
  }
  render(host,{type:'partly',temp:'--',condition:'Finding local weather…',message:'Using approximate local weather'});
  loadingPromise=(async()=>{
   try{
    const position=await getBestLocation();
    const {latitude,longitude,accuracy}=position.coords;
    if(!Number.isFinite(latitude)||!Number.isFinite(longitude))throw new Error('Location coordinates are invalid.');
    const [current,reversePlace]=await Promise.all([getWeather(latitude,longitude),position.place?Promise.resolve(position.place):getPlace(latitude,longitude)]);
    const [type,condition]=weatherType(Number(current.weather_code));
    const temp=Math.round(Number(current.temperature_2m));
    const place=reversePlace||'Local area';
    const approximate=Number(accuracy)>10000||Boolean(position.place);
    cachedWeather={type,temp,condition,place:approximate?place+' · Approx. location':place,feels:Math.round(Number(current.apparent_temperature)),humidity:Math.round(Number(current.relative_humidity_2m)),wind:Math.round(Number(current.wind_speed_10m)),state:'ready'};
    lastPosition={latitude,longitude,accuracy};
    lastFetch=Date.now();
   }catch(error){
    cachedWeather={type:'cloudy',temp:'--',condition:'Weather temporarily unavailable',message:'Check your internet connection and tap the weather icon to retry.',state:'error'};
    console.warn('Kinetic Crew weather:',error);
   }
   const target=activeHost&&activeHost.isConnected?activeHost:host;
   if(target&&target.isConnected)render(target,cachedWeather);
  })();
  try{await loadingPromise;}finally{loadingPromise=null;}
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