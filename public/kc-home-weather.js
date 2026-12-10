(()=> {
 'use strict';
 const selector='[data-kc-weather]';
 const WEATHER_ENDPOINT='https://api.open-meteo.com/v1/forecast';
 const IP_ENDPOINT='https://ipwho.is/';
 const REVERSE_ENDPOINT='https://api.bigdatacloud.net/data/reverse-geocode-client';
 const cacheMs=10*60*1000;
 let pending=null,lastSuccess=0,lastHost=null,lastData=null;
 const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
 const weatherInfo=code=>{
  if(code===0)return ['☀️','Sunny','sunny'];
  if([1,2].includes(code))return ['🌤️','Partly cloudy','partly'];
  if(code===3)return ['☁️','Overcast','cloudy'];
  if([45,48].includes(code))return ['🌫️','Foggy','fog'];
  if([51,53,55,56,57].includes(code))return ['🌦️','Drizzle','rain'];
  if([61,63,65,66,67,80,81,82].includes(code))return ['🌧️','Rain','rain'];
  if([71,73,75,77,85,86].includes(code))return ['❄️','Snow','snow'];
  if([95,96,99].includes(code))return ['⛈️','Thunderstorm','storm'];
  return ['🌡️','Current conditions','sunny'];
 };
 async function getJson(url,timeout=9000){
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),timeout);
  try{
   const response=await fetch(url,{headers:{Accept:'application/json'},signal:controller.signal,cache:'no-store'});
   if(!response.ok)throw new Error('Request failed');
   return await response.json();
  }finally{clearTimeout(timer);}
 }
 function render(host,state){
  if(!host||!host.isConnected)return;
  const icon=state.icon||'🌤️';
  host.dataset.weatherState=state.status||'ready';
  host.innerHTML='<span class="kc-weather-symbol kc-weather-symbol--'+esc(state.kind||'partly')+'" role="img" aria-label="'+esc(state.condition||'Weather')+'">'+icon+'</span>'+
   '<span class="kc-weather-reading">'+
    '<strong>'+esc(state.temp||'--°C')+' <span class="kc-weather-fahrenheit">'+esc(state.fahrenheit||'')+'</span></strong>'+
    '<small>'+esc(state.condition||'Getting local weather…')+(state.city?' · '+esc(state.city):'')+'</small>'+
    '<em>'+esc(state.detail||'')+'</em>'+
    (state.retry?'<button type="button" class="kc-weather-retry" data-kc-weather-refresh aria-label="Refresh local weather">Refresh weather ↻</button>':'')+
   '</span>';
 }
 function cityFromReverse(data){
  return data?.city||data?.locality||data?.principalSubdivision||data?.localityInfo?.administrative?.[0]?.name||'Your area';
 }
 async function lookupCity(lat,lon){
  try{
   const data=await getJson(REVERSE_ENDPOINT+'?latitude='+encodeURIComponent(lat)+'&longitude='+encodeURIComponent(lon)+'&localityLanguage=en',5000);
   return cityFromReverse(data);
  }catch(_){return 'Your area';}
 }
 async function fetchWeather(lat,lon,city){
  const url=WEATHER_ENDPOINT+'?latitude='+encodeURIComponent(lat)+'&longitude='+encodeURIComponent(lon)+
   '&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&timezone=auto';
  const data=await getJson(url);
  const current=data?.current;
  if(!current)throw new Error('No current weather data');
  const [icon,condition,kind]=weatherInfo(Number(current.weather_code));
  const temp=Math.round(Number(current.temperature_2m));
  const feels=Math.round(Number(current.apparent_temperature));
  const humidity=Math.round(Number(current.relative_humidity_2m));
  const wind=Math.round(Number(current.wind_speed_10m));
  return {icon,condition,kind,temp:temp+'°C',fahrenheit:Math.round(temp*9/5+32)+'°F',
   city:city||'Your area',detail:'Feels like '+feels+'° · Humidity '+humidity+'%',wind};
 }
 function locateBrowser(){
  return new Promise((resolve,reject)=>{
   if(!navigator.geolocation){reject(new Error('Geolocation unavailable'));return;}
   navigator.geolocation.getCurrentPosition(
    position=>resolve({lat:position.coords.latitude,lon:position.coords.longitude,source:'device'}),
    error=>reject(error),
    {enableHighAccuracy:false,timeout:9000,maximumAge:600000}
   );
  });
 }
 async function locateByNetwork(){
  const data=await getJson(IP_ENDPOINT,7000);
  if(data?.success===false||!Number.isFinite(Number(data?.latitude))||!Number.isFinite(Number(data?.longitude)))throw new Error('Approximate location unavailable');
  return {lat:Number(data.latitude),lon:Number(data.longitude),city:[data.city,data.region].filter(Boolean).join(', ')||'Nearby',source:'network'};
 }
 async function load(host,force=false){
  if(!host)return;
  lastHost=host;
  if(!force&&lastData&&Date.now()-lastSuccess<cacheMs){render(host,lastData);return;}
  if(pending){render(host,{status:'loading',icon:'🌤️',kind:'partly',temp:'--°C',condition:'Updating local weather…',detail:'Checking current conditions'});return pending;}
  render(host,{status:'loading',icon:'🌤️',kind:'partly',temp:'--°C',condition:'Finding your weather…',detail:'Checking your local forecast'});
  pending=(async()=>{
   try{
    let place;
    try{place=await locateBrowser();}
    catch(_){place=await locateByNetwork();}
    const city=place.city||await lookupCity(place.lat,place.lon);
    const result=await fetchWeather(place.lat,place.lon,city);
    if(place.source==='network')result.detail+=' · Approximate location';
    lastData=result;lastSuccess=Date.now();render(host,result);
   }catch(_){
    render(host,{status:'error',icon:'🌤️',kind:'partly',temp:'--°C',condition:'Weather unavailable',detail:'Check your connection or enable location access.',retry:true});
   }
  })().finally(()=>{pending=null;});
  return pending;
 }
 document.addEventListener('click',event=>{
  const button=event.target.closest('[data-kc-weather-refresh]');
  if(!button)return;
  const host=button.closest(selector)||document.querySelector('#app '+selector);
  if(host)load(host,true);
 });
 function observe(){
  const host=document.querySelector('#app '+selector);
  if(host&&host!==lastHost){lastHost=host;load(host);}
  else if(host&&lastSuccess&&Date.now()-lastSuccess>cacheMs)load(host);
 }
 function start(){
  const app=document.getElementById('app');
  if(!app)return;
  new MutationObserver(observe).observe(app,{childList:true,subtree:true});
  observe();
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
 window.addEventListener('focus',()=>{const host=document.querySelector('#app '+selector);if(host&&document.body.classList.contains('kc-home-screen')&&Date.now()-lastSuccess>cacheMs)load(host,true);});
})();