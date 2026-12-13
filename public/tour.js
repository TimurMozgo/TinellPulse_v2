(()=>{
  const seenKey='tpulse-tour-v1';
  const steps=[
    {tab:'market',target:'#plot',title:'Рынок',text:'Здесь живой график BTC. Приём ставок длится 15 секунд — это перерыв между раундами. Затем 30 секунд идёт раунд. Выбирай «Вверх» или «Вниз» до его начала.'},
    {tab:'profile',target:'#profilePage .person',title:'Мой профиль',text:'В личном кабинете видны твоя аватарка, имя и баланс Tinerex. Здесь же находятся приглашения, ежедневный бонус и настройки.'},
    {tab:'profile',target:'#invite',title:'Приглашай друзей',text:'Поделись своей ссылкой. Когда новый игрок откроет игру по ней, ты получишь 5 Tinerex. Приглашённые друзья появятся в профиле.'},
    {tab:'profile',target:'#profilePage .bonus-card',title:'Ежедневный бонус',text:'Забирай 50 бесплатных Tinerex раз в 24 часа. Таймер следующего бонуса начинается после получения текущего.'},
    {tab:'profile',target:'#balanceShop',title:'Tinerex за звёзды',text:'Нажми на баланс, выбери количество монет и увидишь цену: 2 Tinerex = 1 звезда. Оплата откроется в инвойсе Telegram; монеты поступят после подтверждения платежа.'}
  ];
  let index=0,typing=null,active=false,started=false;
  const shield=document.createElement('div');shield.id='tourShield';shield.hidden=true;
  const focus=document.createElement('div');focus.id='tourFocus';focus.hidden=true;
  const card=document.createElement('section');card.id='tourCard';card.setAttribute('role','dialog');card.setAttribute('aria-modal','true');card.setAttribute('aria-label','Обучение T-Pulse');card.hidden=true;
  card.innerHTML='<div class="tourTop"><span id="tourStep"></span><span>Обучение T-Pulse</span></div><h2 id="tourTitle"></h2><p id="tourText"></p><div class="tourActions"><button id="tourClose" type="button">Закрыть</button><button id="tourNext" type="button">Далее</button></div><div id="tourConfirm" hidden><p>Ты действительно хочешь пропустить обучение?</p><div class="tourActions"><button id="tourResume" type="button">Продолжить</button><button id="tourSkip" type="button">Пропустить</button></div></div>';
  document.body.append(shield,focus,card);
  const by=id=>document.getElementById(id);
  function position(){if(!active)return;const target=document.querySelector(steps[index].target);if(!target)return;const r=target.getBoundingClientRect(),pad=7;Object.assign(focus.style,{top:Math.max(5,r.top-pad)+'px',left:Math.max(5,r.left-pad)+'px',width:Math.min(innerWidth-10,r.width+pad*2)+'px',height:Math.min(innerHeight-10,r.height+pad*2)+'px'})}
  function type(message){clearInterval(typing);const node=by('tourText'),chars=Array.from(message);node.textContent='';if(matchMedia('(prefers-reduced-motion: reduce)').matches){node.textContent=message;return}let cursor=0;typing=setInterval(()=>{node.textContent+=chars[cursor++]||'';if(cursor>=chars.length)clearInterval(typing)},22)}
  function step(next){if(next>=steps.length){finish();return}clearInterval(typing);card.style.opacity='0';focus.style.opacity='0';setTimeout(()=>{index=next;const item=steps[index];selectTab(item.tab);const target=document.querySelector(item.target);target?.scrollIntoView({block:'center',behavior:'auto'});by('tourStep').textContent=`${index+1} / ${steps.length}`;by('tourTitle').textContent=item.title;by('tourNext').textContent=index===steps.length-1?'Готово':'Далее';by('tourConfirm').hidden=true;setTimeout(()=>{position();focus.style.opacity='1';card.style.opacity='1';type(item.text)},110)},220)}
  function finish(){clearInterval(typing);active=false;card.style.opacity='0';focus.style.opacity='0';try{localStorage.setItem(seenKey,'1')}catch{}setTimeout(()=>{shield.hidden=focus.hidden=card.hidden=true},240)}
  by('tourNext').onclick=()=>step(index+1);
  by('tourClose').onclick=()=>{by('tourConfirm').hidden=false;by('tourResume').focus()};
  by('tourResume').onclick=()=>{by('tourConfirm').hidden=true;by('tourNext').focus()};
  by('tourSkip').onclick=finish;
  addEventListener('resize',position);addEventListener('scroll',position,{passive:true});
  const poll=setInterval(()=>{if(started)return;let seen=false;try{seen=localStorage.getItem(seenKey)==='1'}catch{}if(seen){clearInterval(poll);return}if(!serverReady||!tg?.initData)return;started=true;clearInterval(poll);active=true;shield.hidden=focus.hidden=card.hidden=false;step(0)},500);
})();
