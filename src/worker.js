import {DurableObject} from 'cloudflare:workers';
import {settleBet,settleDemoBet} from './settlement.mjs';
import {buildLeaderboard,BACKFILL_STATS_SQL,LEADERBOARD_SQL,RECORD_BET_SQL,SETTLE_BET_SQL} from './leaderboard.mjs';
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});
const fail=(message,status=400)=>json({error:message},status);
const enc=new TextEncoder();
async function hmac(key,data){const k=await crypto.subtle.importKey('raw',typeof key==='string'?enc.encode(key):key,{name:'HMAC',hash:'SHA-256'},false,['sign']);return new Uint8Array(await crypto.subtle.sign('HMAC',k,enc.encode(data)))}
async function auth(raw,token){
  if(!token||typeof raw!=='string'||raw.length>12000)throw Error('Открой игру через Telegram-бота.');
  const p=new URLSearchParams(raw),keys=[...p.keys()],hash=p.get('hash');
  if(!hash||!/^[0-9a-f]{64}$/i.test(hash)||new Set(keys).size!==keys.length)throw Error('Неверная подпись Telegram.');
  p.delete('hash');
  const secret=await hmac('WebAppData',token);
  const actual=await hmac(secret,[...p].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>k+'='+v).join('\n'));
  const expected=Uint8Array.from(hash.match(/../g),x=>parseInt(x,16));let difference=0;for(let i=0;i<32;i++)difference|=actual[i]^expected[i];
  if(difference)throw Error('Неверная подпись Telegram.');
  const age=Date.now()/1000-Number(p.get('auth_date'));if(!Number.isFinite(age)||age < -30||age>3600)throw Error('Сессия истекла. Открой игру заново.');
  const u=JSON.parse(p.get('user')||'null');if(!Number.isSafeInteger(u?.id)||u.id<=0)throw Error('Нет пользователя Telegram.');
  return {...u,start:p.get('start_param')||''};
}
const terms='Tinerex — виртуальные игровые монеты без вывода и обмена на деньги или призы. 50 бесплатных монет каждые 24 часа после нажатия «Забрать». Ставка от 10. Победа выплачивается по коэффициенту 1,85× от суммы ставки, даже если игрок в раунде один. При равной цене или отсутствии подтверждённых котировок — возврат. Покупка не гарантирует победу. По платежам обратитесь в поддержку проекта.';
const demoBots=[
  {id:-1,name:'ВОВАНАТАМАН',side:0,amount:1000},
  {id:-2,name:'LeraMoon',side:1,amount:2000},
  {id:-3,name:'KIRILL_77',side:0,amount:1000},
  {id:-4,name:'Мистер Лис',side:1,amount:1500},
  {id:-5,name:'NikaVolt',side:0,amount:2500},
];
async function telegram(env,method,data){
  const r=await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)});
  const result=await r.json();if(!r.ok||!result.ok)throw Error('Ошибка Telegram: '+method);return result.result;
}
export class Game extends DurableObject{
  constructor(ctx,env){super(ctx,env);this.db=ctx.storage.sql;this.env=env;this.marketAt=0;this.marketPending=null;this.latestQuote=null;this.leaderRows=null;this.leaderAt=0;this.roundCache=null;
    const exists=this.db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='users'").toArray().length>0;
    if(!exists)this.db.exec(`
    CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,name TEXT NOT NULL,username TEXT,balance INTEGER NOT NULL DEFAULT 0 CHECK(balance>=0),bonus_at INTEGER,referrer INTEGER);
    CREATE TABLE IF NOT EXISTS rounds(id INTEGER PRIMARY KEY,start INTEGER,finish INTEGER,status TEXT NOT NULL DEFAULT 'open',price INTEGER);
    CREATE TABLE IF NOT EXISTS bets(id TEXT PRIMARY KEY,uid INTEGER,round INTEGER,amount INTEGER,side INTEGER,price INTEGER,placed INTEGER,outcome TEXT,payout INTEGER,UNIQUE(uid,round));
    CREATE TABLE IF NOT EXISTS quotes(time INTEGER PRIMARY KEY,price INTEGER);
    CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY,uid INTEGER,coins INTEGER,stars INTEGER,created INTEGER,link TEXT,charge TEXT UNIQUE,checkout TEXT,refunded INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS ledger(id TEXT PRIMARY KEY,uid INTEGER,delta INTEGER,kind TEXT,created INTEGER);
    CREATE INDEX IF NOT EXISTS bets_round ON bets(round);CREATE INDEX IF NOT EXISTS users_referrer ON users(referrer);
  `);
    const columns=this.db.exec('PRAGMA table_info(users)').toArray().map(c=>c.name);
    if(!columns.includes('avatar_token'))this.db.exec('ALTER TABLE users ADD COLUMN avatar_token TEXT');
    if(!columns.includes('tutorial_seen'))this.db.exec('ALTER TABLE users ADD COLUMN tutorial_seen INTEGER NOT NULL DEFAULT 0');
    this.db.exec("CREATE INDEX IF NOT EXISTS rounds_pending ON rounds(status); CREATE INDEX IF NOT EXISTS bets_uid_placed ON bets(uid,placed DESC)");
    this.db.exec('CREATE TABLE IF NOT EXISTS player_stats(uid INTEGER PRIMARY KEY,games INTEGER NOT NULL DEFAULT 0,wins INTEGER NOT NULL DEFAULT 0,losses INTEGER NOT NULL DEFAULT 0,refunds INTEGER NOT NULL DEFAULT 0,active INTEGER NOT NULL DEFAULT 0,profit INTEGER NOT NULL DEFAULT 0,last_played INTEGER NOT NULL DEFAULT 0)');
    if(!this.db.exec('SELECT uid FROM player_stats LIMIT 1').toArray().length)this.db.exec(BACKFILL_STATS_SQL)}
  get(q,...v){return this.db.exec(q,...v).toArray()[0]}
  all(q,...v){return this.db.exec(q,...v).toArray()}
  run(q,...v){this.db.exec(q,...v)}
  tx(fn){return this.ctx.storage.transactionSync(fn)}
  credit(uid,delta,kind,id=crypto.randomUUID()){
    this.run('INSERT INTO ledger VALUES(?,?,?,?,?)',id,uid,delta,kind,Date.now());
    this.run('UPDATE users SET balance=balance+? WHERE id=?',delta,uid);
  }
  async market(){
    if(this.marketPending)return this.marketPending;
    const now=Date.now();if(now-this.marketAt<950)return;this.marketAt=now;
    this.marketPending=(async()=>{try{
      const r=await fetch('https://api-gcp.binance.com/api/v3/klines?symbol=BTCUSDT&interval=1s&limit=120');
      if(!r.ok)throw Error('Binance unavailable');const rows=await r.json();
      const observedAt=Date.now(),closed=rows.filter(row=>Number(row[6])<observedAt-100);
      const newest=closed.at(-1);if(newest)this.latestQuote={time:Number(newest[0]),price:Math.round(Number(newest[4])*100)};
      this.tx(()=>{for(const row of closed){const time=Number(row[0]);if(time%45000!==14000&&time%45000!==44000)continue;const price=Math.round(Number(row[4])*100);if(!Number.isSafeInteger(price)||price<=0||this.get('SELECT time FROM quotes WHERE time=?',time))continue;this.run('INSERT INTO quotes VALUES(?,?)',time,price)}});
    }catch{}})();
    try{return await this.marketPending}finally{this.marketPending=null}
  }
  fresh(){const q=this.latestQuote,age=q?Date.now()-q.time:Infinity;return age>=0&&age<5000?q:null}
  round(){const now=Date.now(),id=Math.floor(now/45000);this.run('INSERT OR IGNORE INTO rounds(id,start,finish) VALUES(?,?,?)',id,id*45000+15000,id*45000+45000);return this.get('SELECT * FROM rounds WHERE id=?',id)}
  settle(){
    this.tx(()=>{
      const now=Date.now();
      for(const r of this.all("SELECT * FROM rounds WHERE status IN ('open','run')")){
        const start=this.get('SELECT price FROM quotes WHERE time=?',r.start-1000),end=this.get('SELECT price FROM quotes WHERE time=?',r.finish-1000);
        if(!r.price&&now>=r.start&&start){r.price=start.price;this.run("UPDATE rounds SET price=?,status='run' WHERE id=?",r.price,r.id)}
        if(now<r.finish||(!(r.price&&end)&&now<r.finish+8000))continue;
        const bets=this.all('SELECT * FROM bets WHERE round=?',r.id);
        const pools=[0,0];if(this.demo)for(const b of bets)pools[b.side]+=b.amount;
        for(const b of bets){const {outcome,payout}=this.demo?settleDemoBet(b,r.price,end?.price,pools):settleBet(b,r.price,end?.price);
          this.run('UPDATE bets SET outcome=?,payout=? WHERE id=?',outcome,payout,b.id);
          if(b.uid>0){this.credit(b.uid,payout,'settlement','settle:'+b.id);
            this.run(SETTLE_BET_SQL,Number(outcome==='win'),Number(outcome==='loss'),Number(outcome==='refund'),outcome==='refund'?0:payout-b.amount,b.uid)}
          this.leaderRows=null}
        this.run("UPDATE rounds SET status='done' WHERE id=?",r.id)
        this.roundCache=null;
      }
      this.round();
    });
  }
  async alarm(){await this.market();this.settle();if(this.demo&&Date.now()<this.demoActiveUntil)this.seedBots();if(!this.demo||Date.now()<this.demoActiveUntil)await this.ctx.storage.setAlarm(this.nextAlarm())}
  nextAlarm(){const now=Date.now(),open=this.all("SELECT finish FROM rounds WHERE status IN ('open','run') AND finish<=? LIMIT 1",now-8000);return open.length?now+3000:Math.floor(now/45000)*45000+45000+1500}
  async startAlarm(){if(!await this.ctx.storage.getAlarm())await this.ctx.storage.setAlarm(this.nextAlarm())}
  session(user){this.tx(()=>{const old=this.get('SELECT id,name,username,avatar_token FROM users WHERE id=?',user.id);const name=String(user.first_name||'Игрок').slice(0,64),username=String(user.username||'').slice(0,64);
    if(old){if(old.name!==name||old.username!==username||!old.avatar_token)this.run('UPDATE users SET name=?,username=?,avatar_token=COALESCE(avatar_token,?) WHERE id=?',name,username,crypto.randomUUID(),user.id)}
    else{const ref=this.demo?null:Number(/^ref_(\d+)$/.exec(user.start||'')?.[1]);const owner=ref&&ref!==user.id?this.get('SELECT id FROM users WHERE id=?',ref):null;this.run('INSERT INTO users(id,name,username,balance,referrer,avatar_token) VALUES(?,?,?,?,?,?)',user.id,name,username,this.demo?5000:0,owner?.id||null,crypto.randomUUID());if(owner)this.credit(owner.id,500,'referral','ref:'+user.id)}})}
  seedBots(){
    const r=this.round(),q=this.fresh();if(!this.demo||!q||Date.now()>=r.start)return;
    if(this.botRound===r.id)return;
    if(this.get('SELECT id FROM bets WHERE uid=-5 AND round=?',r.id)){this.botRound=r.id;return}
    this.tx(()=>{for(const bot of demoBots){const id=`bot:${r.id}:${-bot.id}`;
      this.run('INSERT OR IGNORE INTO bets(id,uid,round,amount,side,price,placed) VALUES(?,?,?,?,?,?,?)',id,bot.id,r.id,bot.amount,bot.side,q.price,Date.now());
    }});this.botRound=r.id;this.roundCache=null;
  }
  stats(){
    const users=this.all('SELECT id,name,username,balance,referrer FROM users ORDER BY id');
    const paid=this.all("SELECT o.id,o.uid,o.coins,o.stars,o.charge,l.created paid_at FROM orders o LEFT JOIN ledger l ON l.id='stars:'||o.charge WHERE o.charge IS NOT NULL ORDER BY l.created DESC,o.created DESC");
    const names=new Map(users.map(u=>[u.id,u.name]));
    const invites=new Map(),purchases=new Map();
    for(const u of users)if(u.referrer)invites.set(u.referrer,(invites.get(u.referrer)||0)+1);
    for(const o of paid){const p=purchases.get(o.uid)||{coins:0,stars:0};p.coins+=o.coins;p.stars+=o.stars;purchases.set(o.uid,p)}
    const updatedAt=new Date().toISOString();
    return {updatedAt,
      players:users.map(u=>[String(u.id),u.name,u.username?'@'+u.username:'',u.balance/100,u.referrer?String(u.referrer):'',invites.get(u.id)||0,(purchases.get(u.id)?.coins||0)/100,purchases.get(u.id)?.stars||0,updatedAt]),
      referrals:users.filter(u=>u.referrer).map(u=>[String(u.id),u.name,String(u.referrer),names.get(u.referrer)||'',5]),
      purchases:paid.map(o=>[o.id,String(o.uid),names.get(o.uid)||'',o.coins/100,o.stars,o.paid_at?new Date(o.paid_at).toISOString():'',o.charge])};
  }
  leaderboard(uid){
    if(!this.leaderRows||Date.now()-this.leaderAt>30000){this.leaderRows=this.all(LEADERBOARD_SQL);this.leaderAt=Date.now()}
    return buildLeaderboard(this.leaderRows,uid,this.leaderAt);
  }
  state(uid){const u=this.get('SELECT * FROM users WHERE id=?',uid),r=this.round();if(!u)throw Error('Нет пользователя.');
    if(!this.roundCache||this.roundCache.id!==r.id){const pools=[0,0];for(const b of this.all('SELECT side,sum(amount) amount FROM bets WHERE round=? GROUP BY side',r.id))pools[b.side]=b.amount;
      const feed=this.all('SELECT b.*,u.name,u.avatar_token FROM bets b JOIN users u ON u.id=b.uid WHERE b.round=? ORDER BY b.placed DESC LIMIT 100',r.id);this.roundCache={id:r.id,pools,feed}}
    const pools=this.roundCache.pools,feed=this.roundCache.feed.map(b=>({...b,avatarToken:b.avatar_token,avatar_token:undefined,mine:b.uid===uid,bot:b.uid<0,uid:undefined}));
    const quote=this.fresh();
    return {demo:!!this.demo,now:Date.now(),user:{name:u.name,username:u.username,avatarToken:u.avatar_token},tutorialSeen:!!u.tutorial_seen,balance:u.balance,nextBonusAt:u.bonus_at===null?null:u.bonus_at+86400000,number:r.id,displayNumber:r.id-(this.ctx.storage.kv.get('roundOffset')??0),phase:Date.now()<r.start?'open':r.price?'run':'wait',end:Date.now()<r.start?r.start:r.finish,start:r.price,pools,bet:this.get('SELECT * FROM bets WHERE uid=? AND round=? AND outcome IS NULL',uid,r.id)||null,lastResult:this.get('SELECT * FROM bets WHERE uid=? AND outcome IS NOT NULL ORDER BY placed DESC LIMIT 1',uid)||null,feed,fresh:!!quote,quote:quote?.price??null,quoteTime:quote?.time??null,referrals:this.demo?[]:this.all('SELECT name FROM users WHERE referrer=? ORDER BY id DESC',uid),invite:this.demo?'':`https://t.me/${this.env.BOT_USERNAME}?start=ref_${uid}`,pack:{coinsPerStar:2,enabled:!this.demo&&this.env.PURCHASES_ENABLED==='1'&&!!this.env.PAY_SUPPORT},support:this.env.PAY_SUPPORT||'',terms};
  }
  bonus(uid){this.tx(()=>{const u=this.get('SELECT * FROM users WHERE id=?',uid);if(u.bonus_at!==null&&Date.now()<u.bonus_at+86400000)throw Error('Бонус пока недоступен.');this.credit(uid,5000,'daily');this.run('UPDATE users SET bonus_at=? WHERE id=?',Date.now(),uid)})}
  bet(uid,b){this.tx(()=>{const r=this.round(),u=this.get('SELECT balance FROM users WHERE id=?',uid),q=this.fresh();if(b.round!==r.id||Date.now()>=r.start)throw Error('Приём ставок на этот раунд завершён.');if(!q)throw Error('Нет свежей котировки Binance. Попробуй через секунду.');if(![0,1].includes(b.side)||!Number.isSafeInteger(b.amount)||b.amount<1000||b.amount>u.balance)throw Error('Ставка от 10 Tinerex в пределах баланса.');if(this.get('SELECT id FROM bets WHERE uid=? AND round=?',uid,r.id))throw Error('Ставка в этом раунде уже принята.');const id=crypto.randomUUID(),placed=Date.now();this.run('INSERT INTO bets(id,uid,round,amount,side,price,placed) VALUES(?,?,?,?,?,?,?)',id,uid,r.id,b.amount,b.side,q.price,placed);this.credit(uid,-b.amount,'bet','bet:'+id);this.run(RECORD_BET_SQL,uid,placed)});this.leaderRows=null;this.roundCache=null}
  refill(uid){if(!this.demo)throw Error('Не найдено.');this.tx(()=>{const u=this.get('SELECT balance FROM users WHERE id=?',uid);if(!u||u.balance>=1000)throw Error('Тестовые монеты доступны, когда баланс меньше 10.');this.credit(uid,5000-u.balance,'demo_refill')})}
  async invoice(uid,b){const quantity=b.quantity,price=Math.ceil(quantity/2);if(!Number.isSafeInteger(quantity)||quantity<1||quantity>20000)throw Error('Укажи целое количество от 1 до 20 000 монет.');if(b.acceptTerms!==true)throw Error('Подтверди условия покупки.');if(this.env.PURCHASES_ENABLED!=='1'||!this.env.PAY_SUPPORT)throw Error('Покупки пока не подключены.');
    let o=this.get('SELECT * FROM orders WHERE uid=? AND coins=? AND charge IS NULL AND checkout IS NULL AND created>? ORDER BY created DESC LIMIT 1',uid,quantity*100,Date.now()-60000);if(o){if(o.link)return {url:o.link};throw Error('Счёт создаётся, попробуй позже.')}
    const id=crypto.randomUUID();this.run('INSERT INTO orders(id,uid,coins,stars,created) VALUES(?,?,?,?,?)',id,uid,quantity*100,price,Date.now());
    try{const url=await telegram(this.env,'createInvoiceLink',{title:quantity+' Tinerex',description:'Виртуальные монеты для игры. Без вывода и обмена на деньги или призы.',payload:id,provider_token:'',currency:'XTR',prices:[{label:quantity+' Tinerex',amount:price}]});this.run('UPDATE orders SET link=? WHERE id=?',url,id);return {url}}
    catch(e){this.run('DELETE FROM orders WHERE id=? AND charge IS NULL',id);throw e}
  }
  match(p,uid){const o=this.get('SELECT * FROM orders WHERE id=?',p.invoice_payload);if(!o||o.uid!==uid||p.currency!=='XTR'||p.total_amount!==o.stars)throw Error('Параметры платежа не совпали.');return o}
  async update(u){const q=u.pre_checkout_query;if(q){let ok=true;try{this.tx(()=>{if(this.env.PURCHASES_ENABLED!=='1'||!this.env.PAY_SUPPORT)throw Error();const o=this.match(q,q.from.id);if(o.charge||Date.now()-o.created>3600000||(o.checkout&&o.checkout!==q.id))throw Error();this.run('UPDATE orders SET checkout=? WHERE id=?',q.id,o.id)})}catch{ok=false}await telegram(this.env,'answerPreCheckoutQuery',{pre_checkout_query_id:q.id,ok,...(!ok?{error_message:'Счёт недействителен. Создай новый счёт в игре.'}:{})});return}
    const m=u.message,p=m?.successful_payment;if(p)this.tx(()=>{const o=this.match(p,m.from.id),charge=p.telegram_payment_charge_id;if(!charge)throw Error('Нет идентификатора платежа.');if(o.charge){if(o.charge!==charge)throw Error('Повторный платёж.');return}this.run('UPDATE orders SET charge=? WHERE id=?',charge,o.id);this.credit(o.uid,o.coins,'stars','stars:'+charge)});
    if(m?.chat?.type==='private'&&/^\/start(?:@\w+)?(?:\s|$)/.test(m.text||'')){
      const start=String(m.text.split(/\s+/)[1]||'');this.session({...m.from,start});
      await telegram(this.env,'sendMessage',{chat_id:m.chat.id,text:'Добро пожаловать в T-Pulse! Забирай ежедневные Tinerex, следи за BTC и выбирай направление в игре.',reply_markup:{inline_keyboard:[[{text:'Открыть игру',web_app:{url:'https://timurmozgo.github.io/TinellPulse_v2/'}}]]}});
    }
    if(m?.text&&/^\/(paysupport|support|terms)(?:@\w+)?(?:\s|$)/.test(m.text)){
      const reply=m.text.startsWith('/terms')?terms:`Вопросы по покупкам Tinerex: ${this.env.PAY_SUPPORT||'контакт поддержки появится перед запуском покупок'}. Telegram не рассматривает обращения по платежам этого бота.`;
      await telegram(this.env,'sendMessage',{chat_id:m.chat.id,text:reply});
    }
  }
  async avatar(token){const user=this.get('SELECT id FROM users WHERE avatar_token=?',token);if(!user)return fail('Нет аватарки.',404);try{const photos=await telegram(this.env,'getUserProfilePhotos',{user_id:user.id,limit:1});const fileId=photos.photos?.[0]?.at(-1)?.file_id;if(!fileId)return fail('Нет аватарки.',404);const file=await telegram(this.env,'getFile',{file_id:fileId});const image=await fetch(`https://api.telegram.org/file/bot${this.env.BOT_TOKEN}/${file.file_path}`);if(!image.ok)return fail('Нет аватарки.',404);return new Response(image.body,{headers:{'content-type':image.headers.get('content-type')||'image/jpeg','cache-control':'public, max-age=3600'}})}catch{return fail('Нет аватарки.',404)}}
  async fetch(request){try{const originalPath=new URL(request.url).pathname,path=originalPath.replace(/^\/api\/demo\//,'/api/');if(request.method==='GET'&&/^\/(?:demo\/)?avatar\/[0-9a-f-]{36}$/.test(originalPath))return this.avatar(originalPath.split('/').at(-1));const b=await request.json();if(this.demo&&!originalPath.startsWith('/api/demo/'))return fail('Не найдено.',404);if(path==='/api/admin/stats'){if(!this.env.STATS_EXPORT_TOKEN||request.headers.get('authorization')!=='Bearer '+this.env.STATS_EXPORT_TOKEN)return fail('Запрещено.',403);return json(this.stats())}if(path==='/telegram/webhook'){await this.update(b);return json({ok:true})}const u=await auth(b.initData,this.env.BOT_TOKEN);this.session(u);if(this.demo)this.demoActiveUntil=Date.now()+120000;await this.startAlarm();await this.market();this.settle();if(this.demo)this.seedBots();
    if(path==='/api/state')return json(this.state(u.id));if(this.demo&&path==='/api/refill'){this.refill(u.id);return json(this.state(u.id))}if(this.demo&&path!=='/api/bet')return fail('Не найдено.',404);if(path==='/api/leaderboard')return json(this.leaderboard(u.id));if(path==='/api/tour-complete'){this.run('UPDATE users SET tutorial_seen=1 WHERE id=?',u.id);return json({ok:true})}if(path==='/api/bonus'){this.bonus(u.id);return json(this.state(u.id))}if(path==='/api/bet'){this.bet(u.id,b);return json(this.state(u.id))}if(path==='/api/invoice')return json(await this.invoice(u.id,b));return fail('Не найдено.',404)
  }catch(e){return fail(e.message,request.url.includes('/telegram/webhook')?500:400)}}
}
export class DemoGame extends Game{
  constructor(ctx,env){super(ctx,env);this.demo=true;this.demoActiveUntil=0;
    if(!this.get('SELECT id FROM users WHERE id=-1'))this.tx(()=>{for(const bot of demoBots)this.run('INSERT INTO users(id,name,username,balance) VALUES(?,?,?,0)',bot.id,bot.name,'')});
  }
}
export default {async fetch(request,env,ctx){
  const url=new URL(request.url),origin=request.headers.get('origin');
  const pages=env.GITHUB_PAGES_ORIGIN||'';
  const cors=origin===pages&&url.pathname.startsWith('/api/')&&url.pathname!=='/api/admin/stats';
  if(request.method==='OPTIONS'&&cors)return new Response(null,{status:204,headers:{'access-control-allow-origin':pages,'access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'content-type','access-control-max-age':'3600','vary':'Origin'}});
   if(request.method==='GET'&&/^\/(?:demo\/)?avatar\/[0-9a-f-]{36}$/.test(url.pathname)){
    const cache=caches.default,cached=await cache.match(request);if(cached)return cached;
     const namespace=url.pathname.startsWith('/demo/')?env.DEMO_GAME:env.GAME;
     const response=await namespace.get(namespace.idFromName('global')).fetch(request);
    if(response.ok)ctx.waitUntil(cache.put(request,response.clone()));return response;
  }
  if(request.method==='GET')return env.ASSETS.fetch(request);
  let response;
  if(request.method!=='POST'||!url.pathname.startsWith('/api/')&&url.pathname!=='/telegram/webhook')response=fail('Не найдено.',404);
  else if(request.headers.get('content-type')?.startsWith('application/json')!==true)response=fail('Ожидается JSON.',415);
  else if(url.pathname==='/telegram/webhook'&&(!env.WEBHOOK_SECRET||request.headers.get('x-telegram-bot-api-secret-token')!==env.WEBHOOK_SECRET))response=fail('Запрещено.',403);
  else if(url.pathname==='/api/admin/stats'&&(!env.STATS_EXPORT_TOKEN||request.headers.get('authorization')!=='Bearer '+env.STATS_EXPORT_TOKEN))response=fail('Запрещено.',403);
  else if(url.pathname.startsWith('/api/')&&url.pathname!=='/api/admin/stats'&&origin!==url.origin&&!cors)response=fail('Запрещено.',403);
   else {const namespace=url.pathname.startsWith('/api/demo/')?env.DEMO_GAME:env.GAME;
     try{response=await namespace.get(namespace.idFromName('global')).fetch(request)}
     catch(e){console.error('Game storage unavailable',e);
       const quota=/Exceeded allowed rows (?:read|written) in Durable Objects free tier/.test(String(e));
       response=fail(quota?'Cloudflare временно ограничил доступ к игровой базе. Баланс и бонус не загружены; попробуй позже.':'Сервер игры временно недоступен; попробуй позже.',503);
     }
   }
  if(cors){response=new Response(response.body,response);response.headers.set('access-control-allow-origin',pages);response.headers.set('vary','Origin')}
  return response;
}};
