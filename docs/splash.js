(()=>{
  const splash=document.getElementById('bootSplash');
  if(!splash){window.tpulseBootReady=true;return}
  const status=document.getElementById('bootStatus'),retry=document.getElementById('bootRetry');
  const started=performance.now();let closed=false;
  window.tpulseBootReady=false;
  document.body.style.overflow='hidden';
  function reveal(){if(closed)return;closed=true;splash.classList.add('is-done');document.body.style.overflow='';setTimeout(()=>{splash.remove();window.tpulseBootReady=true;dispatchEvent(new Event('tpulse:ready'))},550)}
  retry.onclick=()=>location.reload();
  const timer=setInterval(()=>{
    if(closed){clearInterval(timer);return}
    const elapsed=performance.now()-started;
    const telegramSession=Boolean(window.Telegram?.WebApp?.initData);
    const dataReady=!online||!telegramSession||serverReady;
    const chartReady=chartHistory.length>0||elapsed>4500;
    if(dataReady&&chartReady&&elapsed>1050){clearInterval(timer);reveal();return}
    if(telegramSession&&!serverReady&&elapsed>8000){status.textContent='Не удалось подключиться к игре';retry.hidden=false;clearInterval(timer);return}
    status.textContent=!dataReady?'Подключаемся к игре…':'Загружаем график…';
  },120);
})();
