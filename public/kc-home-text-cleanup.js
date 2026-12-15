(()=>{'use strict';
const root=()=>document.getElementById('app');
function clean(){
 const r=root();if(!r)return;
 const w=document.createTreeWalker(r,NodeFilter.SHOW_TEXT),gone=[];
 while(w.nextNode()){const n=w.currentNode,v=(n.nodeValue||'').replace(/\\s+/g,' ').trim();if(v==='ONaN'||v==='NaN'||v==='undefined'||v==='[object Object]')gone.push(n)}
 gone.forEach(n=>n.remove());
}
function addStyles(){
 if(document.getElementById('kc-home-weather-style'))return;
 const s=document.createElement('style');s.id='kc-home-weather-style';
 s.textContent=`
 .kc-runner-launch{display:none!important}
 body.kc-home-screen .kc-home-greeting-lead,body.kc-home-screen .kc-home-greeting-sub{display:none!important}
 .kc-weather-card{display:flex;align-items:center;justify-content:space-between;gap:14px;width:100%;box-sizing:border-box;margin:0 0 22px;padding:16px 18px;border:1px solid rgba(255,255,255,.12);border-radius:22px;background:radial-gradient(ellipse at 90% 0%,rgba(130,160,220,.16),transparent 45%),linear-gradient(135deg,rgba(36,42,53,.94),rgba(22,27,34,.96));box-shadow:inset 0 1px 0 rgba(255,255,255,.07),0 12px 28px rgba(0,0,0,.16);color:#f5f5f7}
 .kc-weather-main{display:flex;align-items:center;gap:12px;min-width:0}
 .kc-weather-icon{font-size:36px;line-height:1;filter:drop-shadow(0 3px 8px rgba(0,0,0,.18))}
 .kc-weather-copy{min-width:0}
 .kc-weather-eyebrow{display:block;margin-bottom:4px;color:#aeb9cd;font-size:9px;font-weight:850;letter-spacing:.17em}
 .kc-weather-temp{font-size:29px;font-weight:800;line-height:1;letter-spacing:-.055em}
 .kc-weather-condition{margin-top:5px;color:#d5d9e2;font-size:12px}
 .kc-weather-meta{display:flex;gap:12px;align-items:center;justify-content:flex-end;flex-wrap:wrap;color:#c5ccda;font-size:10px;text-align:right}
 .kc-weather-meta span{white-space:nowrap}
 .kc-weather-action{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:34px;padding:0 11px;border:1px solid rgba(255,255,255,.16);border-radius:999px;background:rgba(255,255,255,.07);color:#f4f2f7;font:700 10px system-ui,sans-serif;cursor:pointer}
 .kc-weather-action:disabled{opacity:.65;cursor:wait}
 .kc-weather-status{margin-top:5px;color:#aeb6c6;font-size:10px}
 html[data-theme="light"] .kc-weather-card{background:linear-gradient(135deg,#f7f8fb,#e9edf4);border-color:rgba(40,48,62,.12);color:#242a34;box-shadow:0 10px 24px rgba(35,45,65,.08)}
 html[data-theme="light"] .kc-weather-eyebrow,html[data-theme="light"] .kc-weather-condition,html[data-theme="light"] .kc-weather-meta,html[data-theme="light"] .kc-weather-status{color:#5d6675}
 html[data-theme="light"] .kc-weather-action{color:#303846;border-color:rgba(40,48,62,.15);background:rgba(255,255,255,.7)}
 @media(max-width:560px){.kc-weather-card{padding:14px;gap:8px}.kc-weather-main{gap:9px}.kc-weather-icon{font-size:31px}.kc-weather-temp{font-size:27px}.kc-weather-meta{gap:7px;font-size:9px}.kc-weather-action{padding:0 9px}}
 `;
 document.head.appendChild(s);
}
const codeInfo=code=>{
 const map={0:['Clear sky','☀️'],1:['Mainly clear','🌤️'],2:['Partly cloudy','⛅'],3:['Overcast','☁️'],45:['Fog','🌫️'],48:['Rime fog','🌫️'],51:['Light drizzle','🌦️'],53:['Drizzle','🌦️'],55:['Dense drizzle','🌧️'],56:['Freezing drizzle','🌧️'],57:['Freezing drizzle','🌧️'],61:['Light rain','🌦️'],63:['Rain','🌧️'],65:['Heavy rain','🌧️'],66:['Freezing rain','🌧️'],67:['Heavy freezing rain','🌧️'],71:['Light snow','🌨️'],73:['Snow','🌨️'],75:['Heavy snow','❄️'],77:['Snow grains','🌨️'],80:['Rain showers','🌦️'],81:['Rain showers','🌧️'],82:['Heavy showers','⛈️'],85:['Snow showers','🌨️'],86:['Heavy snow showers','❄️'],95:['Thunderstorm','⛈️'],96:['Thunderstorm with hail','⛈️'],99:['Thunderstorm with hail','⛈️']};
 return map[Number(code)]||['Current conditions','🌡️'];
};
function mountWeather(){
 const r=root();if(!r||!document.body.classList.contains('kc-home-screen'))return;
 const greeting=r.querySelector('.kc-home-greeting');if(!greeting||r.querySelector('.kc-weather-card'))return;
 const card=document.createElement('section');card.className='kc-weather-card';card.setAttribute('aria-label','Local weather');
 card.innerHTML='<div class="kc-weather-main"><div class="kc-weather-icon" data-weather-icon aria-hidden="true">🌤️</div><div class="kc-weather-copy"><span class="kc-weather-eyebrow">LOCAL WEATHER</span><div class="kc-weather-temp" data-weather-temp>--°</div><div class="kc-weather-condition" data-weather-condition>Enable location for current conditions</div><div class="kc-weather-status" data-weather-status>Weather updates from your device location</div></div></div><div class="kc-weather-meta"><span data-weather-humidity>Humidity --</span><span data-weather-wind>Wind --</span><button class="kc-weather-action" type="button" data-weather-action>Use my location ↗</button></div>';
 greeting.insertAdjacentElement('afterend',card);
 const $=sel=>card.querySelector(sel),btn=$('[data-weather-action]');
 async function loadWeather(){
  if(!navigator.geolocation){$('[data-weather-status]').textContent='Location is not supported by this device.';return}
  btn.disabled=true;btn.textContent='Locating…';$('[data-weather-status]').textContent='Waiting for location permission…';
  navigator.geolocation.getCurrentPosition(async pos=>{
   try{
    const {latitude,longitude}=pos.coords;
    const url='https://api.open-meteo.com/v1/forecast?latitude='+encodeURIComponent(latitude)+'&longitude='+encodeURIComponent(longitude)+'&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,wind_speed_10m&timezone=auto';
    const response=await fetch(url,{headers:{Accept:'application/json'}});
    if(!response.ok)throw new Error('Weather service unavailable');
    const data=await response.json(),c=data.current||{},info=codeInfo(c.weather_code);
    $('[data-weather-icon]').textContent=info[1];
    $('[data-weather-temp]').textContent=Math.round(Number(c.temperature_2m))+'°C';
    $('[data-weather-condition]').textContent=info[0]+(Number.isFinite(Number(c.apparent_temperature))?' · Feels like '+Math.round(Number(c.apparent_temperature))+'°':'');
    $('[data-weather-humidity]').textContent='Humidity '+Math.round(Number(c.relative_humidity_2m))+'%';
    $('[data-weather-wind]').textContent='Wind '+Math.round(Number(c.wind_speed_10m))+' km/h';
    $('[data-weather-status]').textContent='Updated just now';
    btn.textContent='Refresh ↻';btn.disabled=false;
   }catch(err){$('[data-weather-status]').textContent='Could not load weather. Tap to try again.';btn.textContent='Try again ↻';btn.disabled=false}
  },err=>{
   const msg=err.code===1?'Allow location access to see your local weather.':err.code===2?'Your location is unavailable right now.':'Location request timed out. Try again.';
   $('[data-weather-status]').textContent=msg;btn.textContent='Try again ↻';btn.disabled=false;
  },{enableHighAccuracy:false,timeout:12000,maximumAge:600000});
 }
 btn.addEventListener('click',loadWeather);
}
function start(){
 addStyles();clean();const r=root();
 if(r)new MutationObserver(()=>{clean();mountWeather()}).observe(r,{childList:true,subtree:true,characterData:true});
 mountWeather();setTimeout(mountWeather,250);setTimeout(mountWeather,1000);
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();