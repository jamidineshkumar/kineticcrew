(()=>{
 'use strict';
 const hostSelector='[data-kc-weather]';
 const codeInfo=code=>{
  if(code===0)return ['☀️','Clear sky'];
  if([1,2].includes(code))return ['🌤️','Partly cloudy'];
  if(code===3)return ['☁️','Overcast'];
  if([45,48].includes(code))return ['🌫️','Foggy'];
  if([51,53,55,56,57].includes(code))return ['🌦️','Drizzle'];
  if([61,63,65,66,67,80,81,82].includes(code))return ['🌧️','Rain'];
  if([71,73,75,77,85,86].includes(code))return ['❄️','Snow'];
  if([95,96,99].includes(code))return ['⛈️','Thunderstorm'];
  return ['🌡️','Current conditions'];
 };
 const render=(host,icon,title,detail,extra)=>{
  if(!host||!host.isConnected)return;
  host.innerHTML='<span class="kc-weather-symbol" aria-hidden="true">'+icon+'</span><span class="kc-weather-reading"><strong>'+title+'</strong><small>'+detail+'</small><em>'+extra+'</em></span>';
 };
 let request=null,lastHost=null;
 async function load(host){
  if(!host)return;
  lastHost=host;
  if(request){render(host,'🌤️','--°C','Updating local weather…','');return request;}
  if(!navigator.geolocation){
   render(host,'🌤️','--°C','Weather unavailable','This device does not provide location access.');
   return;
  }
  render(host,'🌤️','--°C','Finding your location…','Weather is based on your device location.');
  request=new Promise(resolve=>{
   navigator.geolocation.getCurrentPosition(async pos=>{
    try{
     const {latitude,longitude}=pos.coords;
     const url='https://api.open-meteo.com/v1/forecast?latitude='+encodeURIComponent(latitude)+'&longitude='+encodeURIComponent(longitude)+'&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&timezone=auto';
     const response=await fetch(url,{headers:{Accept:'application/json'}});
     if(!response.ok)throw new Error('Weather service unavailable');
     const data=await response.json(),c=data.current;
     if(!c)throw new Error('No current conditions returned');
     const [icon,condition]=codeInfo(Number(c.weather_code));
     const temp=Math.round(Number(c.temperature_2m)),fahrenheit=Math.round(temp*9/5+32);
     const feels=Math.round(Number(c.apparent_temperature)),humidity=Math.round(Number(c.relative_humidity_2m));
     render(lastHost,icon,temp+'°C  <small class="kc-weather-fahrenheit">'+fahrenheit+'°F</small>',condition+' · Feels like '+feels+'°C','Humidity '+humidity+'% · Wind '+Math.round(Number(c.wind_speed_10m))+' km/h');
    }catch(error){render(lastHost,'🌤️','--°C','Weather unavailable','Check your connection and reopen Home to retry.');}
    resolve();
   },()=>{
    render(host,'📍','--°C','Location permission needed','Enable location access for live local weather.');
    resolve();
   },{enableHighAccuracy:false,timeout:12000,maximumAge:600000});
  }).finally(()=>{request=null;});
  return request;
 }
 const observe=()=>{
  const host=document.querySelector('#app '+hostSelector);
  if(host&&host!==lastHost&&!host.dataset.weatherRequested){host.dataset.weatherRequested='1';load(host);}
 };
 const observer=new MutationObserver(observe);
 const start=()=>{const app=document.getElementById('app');if(app)observer.observe(app,{childList:true,subtree:true});observe();};
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
 window.addEventListener('focus',()=>{const host=document.querySelector('#app '+hostSelector);if(host&&document.body.classList.contains('kc-home-screen')){host.dataset.weatherRequested='';observe();}});
})();