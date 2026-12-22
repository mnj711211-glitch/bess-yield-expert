/**
 * 台股大公園 Online — 多人連線伺服器
 *
 * 一個服務做三件事：
 *   1. 送出遊戲網頁（../park-online.html），Three.js 改由本機 node_modules 提供，不靠 CDN
 *   2. Socket.io 同步：玩家位置／動作、里民活動中心聊天、長椅佔位、競技場出拳
 *   3. 定時抓證交所行情，推給所有人改變大樓外觀
 *
 * 啟動：npm install → npm start → 開 http://localhost:3020
 */
const path = require('path');
const fs = require('fs');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');

const PORT = process.env.PORT || 3020;
const CLIENT = path.join(__dirname, '..', 'park-online.html');
const THREE_FILE = path.join(__dirname, 'node_modules', 'three', 'build', 'three.module.js');
const TAILWIND_FILE = path.join(__dirname, 'vendor', 'tailwind.js');   // 選用：放了就不走 CDN
const MAX_PLAYERS = 60;

/* ---------- 與前端共用的地圖常數（改地圖時兩邊一起改） ---------- */
const BOUNDS = { x0: -58, x1: 74, z0: -60, z1: 36 };
const ARENA = { x: 34, z: -20, h: 7 };
const BENCH_COUNT = 8;                     // 與前端 BENCHES 數量一致
const BOT_BENCH = 3;                         // 這張長椅固定給「套牢阿伯」睡
// 換裝選項（要和前端 park-online.html 一致）
const SHIRTS = [0xe53935, 0x1e88e5, 0xfdd835, 0x43a047, 0x8e24aa, 0x222222, 0xf5f5f5];
const STYLES = ['tee', 'suit', 'vest', 'pajama', 'hoodie', 'gold'];
const PRINTS = ['All-in', '套牢中', '2330'];
const HATS = ['none', 'helmet', 'leek', 'box', 'king', 'cloud', 'shades'];
const PROPS = ['none', 'paper', 'leek', 'box', 'noodle', 'phone', 'cash'];
const TITLES = ['少年股神', '公園首席', '信仰無價', '當沖賭徒', '無情韭菜', '救護車 VIP'];
const oneOf = (list, v, d) => (list.includes(v) ? v : d);
// 擂台武器：攻擊距離、打到玩家的傷害字（要和前端 WEAPONS 一致）
const WEAPONS = { chair: [2.7, '-1888'], saw: [2.6, '-299'], hammer: [2.8, '-3000'], bottle: [2.3, '-1200'], stool: [2.4, '-9999'] };
const BOT_NAMES = ['套牢阿伯', '台積電少年', '韭菜王', '當沖小妹', '存股阿姨'];
const BOT_LINES = [
  '早知道不追高了', '長椅還有空位嗎？我帶好紙箱了', '有人要來競技場單挑主力嗎？',
  '我的停損呢？', '存股才是王道啦', '外資又在倒貨了', '報紙攤阿姨今天好忙',
  '台積電穩穩的，我心不穩', '主力出來面對！', '當沖一時爽…',
];
const CODES = ['2330', '2317', '2454', '2603', '2382', '0050'];
const NAMES = { 2330: '台積電', 2317: '鴻海', 2454: '聯發科', 2603: '長榮', 2382: '廣達', '0050': '元大台灣50' };

/* ---------- 網頁 ---------- */
const app = express();
function clientHtml() {
  let s = fs.readFileSync(CLIENT, 'utf8');                 // 每次重讀，改前端不用重啟
  s = s.replace('https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js', '/vendor/three.module.js');
  if (fs.existsSync(TAILWIND_FILE)) s = s.replace('https://cdn.tailwindcss.com/3.4.16', '/vendor/tailwind.js');
  return s;
}
app.get('/', (req, res) => res.type('html').send(clientHtml()));
app.get('/vendor/three.module.js', (req, res) => res.sendFile(THREE_FILE));
app.get('/vendor/tailwind.js', (req, res) => fs.existsSync(TAILWIND_FILE) ? res.sendFile(TAILWIND_FILE) : res.sendStatus(404));
app.get('/health', (req, res) => res.json({ ok: true, players: players.size, market: { src: market.src, time: market.time } }));

const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 10_000, cors: { origin: false } });

/* ---------- 小工具 ---------- */
const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, n);
const num = (v, a, b, d) => (Number.isFinite(+v) ? Math.min(b, Math.max(a, +v)) : d);
const r2 = v => Math.round(v * 100) / 100;
const pick = a => a[Math.floor(Math.random() * a.length)];
const inArena = p => Math.abs(p.x - ARENA.x) < ARENA.h && Math.abs(p.z - ARENA.z) < ARENA.h;
const pctTxt = v => (v > 0 ? '▲' : v < 0 ? '▼' : '') + Math.abs(v).toFixed(2) + '%';

/* ---------- 玩家與長椅 ---------- */
const players = new Map();                                // id → 玩家
const benchOwner = Array(BENCH_COUNT).fill(null);         // 每張長椅的佔用者 id
benchOwner[BOT_BENCH] = 'bot';
const pub = p => ({ id: p.id, name: p.name, shirt: p.shirt, style: p.style, print: p.print, hat: p.hat, prop: p.prop, title: p.title, weapon: p.weapon, car: p.car, rich: p.rich, x: p.x, y: p.y, z: p.z, yaw: p.yaw });
const benchNames = () => benchOwner.map(o => (o === 'bot' ? '套牢阿伯' : o ? players.get(o)?.name ?? null : null));
function freeBench(p) {
  if (p.bench >= 0 && benchOwner[p.bench] === p.id) benchOwner[p.bench] = null;
  p.bench = -1;                              // -1 站著、-2 睡地上、0 以上為長椅編號
}

/* ---------- 里民活動中心聊天 ---------- */
// 歷史只留真人發言與重要系統訊息（機器人閒聊、進出通知不佔位），後來進來的人看得到
const history = [];
let lastHuman = 0;                           // 最後一次真人發言時間：之後 2 分鐘機器人不閒聊
function pushChat(m, keep = !m.bot) {
  m.t = Date.now();
  if (keep) { history.push(m); if (history.length > 50) history.shift(); }
  io.emit('chat', m);
}
const sysMsg = (text, keep = true) => pushChat({ sys: true, text }, keep);

io.on('connection', sock => {
  let p = null, lastChat = 0, lastPunch = 0; const lastFlex = {};

  sock.on('join', (d, ack) => {
    if (typeof ack !== 'function' || p) return;
    if (players.size >= MAX_PLAYERS) return ack({ ok: false, reason: 'full' });
    p = {
      id: sock.id,
      name: clean(d?.name, 10) || '無名股民',
      shirt: SHIRTS.includes(+d?.shirt) ? +d.shirt : SHIRTS[0],
      style: oneOf(STYLES, d?.style, 'tee'),
      print: oneOf(PRINTS, d?.print, PRINTS[0]),
      hat: oneOf(HATS, d?.hat, 'none'),
      prop: oneOf(PROPS, d?.prop, 'none'),
      title: oneOf(TITLES, d?.title, ''),
      x: 0, y: 0, z: 12, yaw: Math.PI, bench: -1, weapon: null, car: false, rich: false,
    };
    players.set(sock.id, p);
    ack({ ok: true, id: sock.id, players: [...players.values()].map(pub), benches: benchNames(), stocks: market, history });
    sock.broadcast.emit('player', pub(p));
    sysMsg(`${p.name} 進入台股大公園`, false);
  });

  // 位置：前端每 0.1 秒送一次
  sock.on('move', d => {
    if (!p) return;
    p.x = num(d?.x, BOUNDS.x0, BOUNDS.x1, p.x);
    p.y = num(d?.y, 0, 60, p.y);
    p.z = num(d?.z, BOUNDS.z0, BOUNDS.z1, p.z);
    p.yaw = num(d?.yaw, -10, 10, p.yaw);
  });

  sock.on('chat', d => {
    if (!p) return;
    const now = Date.now(); if (now - lastChat < 600) return; lastChat = now;
    const text = clean(d?.text, 50); if (!text) return;
    pushChat({ id: p.id, name: p.name, title: p.title, text }); lastHuman = now;
    // 提到股票就有人回報價
    const code = CODES.find(c => text.includes(c) || text.includes(NAMES[c]));
    const q = code && market.list.find(x => x.code === code);
    if (q) setTimeout(() => pushChat({ bot: true, name: '存股阿姨', text: `${NAMES[code]} 現在 ${q.price}，${pctTxt(q.pct)}` }), 1000);
  });

  // 長椅：伺服器決定誰先搶到
  sock.on('bench', (d, ack) => {
    if (!p || typeof ack !== 'function') return;
    const i = d?.i | 0;
    if (d?.on) {
      if (i < 0 || i >= BENCH_COUNT || (benchOwner[i] && benchOwner[i] !== p.id)) return ack({ ok: false });
      freeBench(p); benchOwner[i] = p.id; p.bench = i;
    } else freeBench(p);
    ack({ ok: true });
    io.emit('benches', benchNames());
  });

  // 睡地上：不佔長椅，bench 記為 -2
  sock.on('ground', d => {
    if (!p) return;
    if (d?.on) { const had = p.bench >= 0; freeBench(p); p.bench = -2; if (had) io.emit('benches', benchNames()); }
    else if (p.bench === -2) p.bench = -1;
  });

  // 超跑／暴發戶狀態：廣播給其他人看（擂台裡不能開車）
  sock.on('flags', d => {
    if (!p) return;
    p.car = !!d?.car && !inArena(p); p.rich = !!d?.rich;
    sock.broadcast.emit('flags', { id: p.id, car: p.car, rich: p.rich });
  });

  // 炫富：撒錢、請吃雞排（有冷卻，避免洗版）
  sock.on('flex', d => {
    if (!p) return;
    const kind = d?.kind, now = Date.now();
    const cd = { money: 3500, chicken: 3500, smoke: 14000, drink: 14000, shrimp: 2000, ski: 4000, sausage: 2500, garlic: 2500, flip: 4000, bless: 2500, laugh: 2500, zap: 4000 }[kind];
    if (!cd || now - (lastFlex[kind] ?? 0) < cd) return; lastFlex[kind] = now;
    if (kind === 'smoke' || kind === 'drink') {
      sock.broadcast.emit('flex', { id: p.id, kind });
      const sn = pick(['2330', '台積電', '鴻海', '聯發科', '長榮', '廣達', '0050']);
      const lines = kind === 'smoke'
        ? [`${p.name} 點了一支菸，望著 ${sn} 陷入沉思...`, `${p.name} 吐了一口煙：「這波是洗盤啦」`, `${p.name} 點了一支菸，回想當初 All-in 的那一刻...`, `${p.name} 抽著菸喃喃自語：「明天一定反彈」`]
        : [`${p.name} 在老李菸酒攤乾了一瓶冰啤酒，進入微醺狀態`, `${p.name} 喝了一口：「賠錢的酒特別苦」`, `${p.name} 灌了一瓶，說要去擂台找主力算帳！`];
      sysMsg(pick(lines), false);
    }
    if (['sausage', 'garlic', 'flip', 'bless', 'laugh', 'zap'].includes(kind)) {
      sock.broadcast.emit('flex', { id: p.id, kind });
      const sn = NAMES[d?.code] ?? '這檔股票';
      const text = {
        sausage: `[十八啦] ${p.name} 贏了香腸伯，拿到紅通通大香腸！`, garlic: `${p.name} 輸給香腸伯，被逼吃蒜頭配綠油精，嘴巴綠油油…`,
        flip: `[翻桌] ${p.name} 抓到香腸伯出老千，拿折疊椅扁老闆！`, bless: `[神明加持] ${p.name} 擲出聖杯，準備 All in ${sn}！`,
        laugh: `${p.name} 問 ${sn} 擲出笑杯，韭菜公：你買的時候就註定套牢了還問`, zap: `[雷劈] ${p.name} 問 ${sn} 擲出陰杯，被雷劈成爆炸頭！`,
      }[kind];
      sysMsg(text, kind === 'bless' || kind === 'zap' || kind === 'flip');
    }
    if (kind === 'shrimp') sysMsg(`[釣蝦] ${p.name} 在阿榮釣蝦場釣到黃金大蝦王！`);
    if (kind === 'ski') {
      const m = Math.floor(num(d?.m, 0, 99999, 0)), bonus = Math.floor(num(d?.bonus, 0, 999999, 0));
      if (m >= 300) sysMsg(`[滑雪] ${p.name} 在北海道滑了 ${m} 公尺，領到旅遊獎金 ${bonus} 元！`);
    }
    if (kind === 'money') {
      sock.broadcast.emit('flex', { id: p.id, kind: 'money' });
      sysMsg(`[炫富] ${p.name} 財富自由，正在${clean(d.area, 8) || '股市大道'}瘋狂撒錢！`);
    }
    if (kind === 'chicken') {
      sock.broadcast.emit('flex', { id: p.id, kind: 'chicken' });
      sysMsg(`[請客] ${p.name} 在財富自由雞排攤請大家吃雞排＋珍奶！`);
      const thanks = ['謝謝乾爹！', '乾爹發大財！', '謝謝乾爹！珍奶半糖少冰', '乾爹我可以加一份嗎', '謝謝乾爹！明天繼續漲停'];
      BOT_NAMES.slice(0, 4).forEach((name, i) => setTimeout(() => pushChat({ bot: true, name, text: pick(thanks) }), 500 + i * 450));
    }
  });

  // 換武器：只能在擂台裡拿，廣播給大家看
  sock.on('weapon', d => {
    if (!p) return;
    const w = WEAPONS[d?.w] && inArena(p) ? d.w : null;
    if (w === p.weapon) return;
    p.weapon = w; sock.broadcast.emit('weapon', { id: p.id, w });
  });

  // 出拳／武器攻擊：廣播動作；在競技場裡打到別人就送 hit（睡覺中的不能打也不會被打）
  sock.on('punch', d => {
    if (!p || p.bench !== -1) return;
    const now = Date.now(); if (now - lastPunch < 220) return; lastPunch = now;
    if (p.weapon && !inArena(p)) { p.weapon = null; io.emit('weapon', { id: p.id, w: null }); }
    const drunk = !!d?.drunk;
    io.emit('punch', { id: p.id, drunk });
    let [range, dmg] = WEAPONS[p.weapon] ?? [2.2, '-999'];
    if (drunk) dmg = '-' + (-dmg * 2);   // 醉拳 2 倍
    if (!inArena(p)) return;
    const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
    for (const q of players.values()) {
      if (q === p || q.bench !== -1 || !inArena(q)) continue;
      const dx = q.x - p.x, dz = q.z - p.z, dist = Math.hypot(dx, dz);
      if (dist > 0.01 && dist < range && (dx * fx + dz * fz) / dist > 0.25)
        io.emit('hit', { from: p.id, to: q.id, dx: r2(dx / dist), dz: r2(dz / dist), w: p.weapon, dmg });
    }
  });

  sock.on('disconnect', () => {
    if (!p) return;
    const hadBench = p.bench >= 0;
    freeBench(p); players.delete(p.id);
    io.emit('leave', { id: p.id });
    if (hadBench) io.emit('benches', benchNames());
    sysMsg(`${p.name} 離開了`, false);
  });
});

/* ---------- 每 0.1 秒廣播所有人位置 ---------- */
setInterval(() => {
  if (!players.size) return;
  io.volatile.emit('state', [...players.values()].map(p => [p.id, r2(p.x), r2(p.y), r2(p.z), r2(p.yaw), p.bench]));
}, 100);

/* ---------- 模擬股民在 里民活動中心聊天（有真人在線才講；真人聊天時讓話 2 分鐘） ---------- */
function botTalk() {
  if (players.size && Date.now() - lastHuman > 120000) {
    let text = pick(BOT_LINES);
    if (market.list.length && Math.random() < 0.5) {
      const q = pick(market.list), n = NAMES[q.code], a = Math.abs(q.pct).toFixed(1);
      text = q.pct >= 9.5 ? `${n}漲停！頂樓風好大` : q.pct <= -9.5 ? `${n}跌停…今晚睡公園`
        : q.pct > 2 ? `${n}噴了 ${a}%！` : q.pct < -2 ? `${n}又跌 ${a}%，長椅幫我留一張` : `${n} ${pctTxt(q.pct)}，沒感覺`;
    }
    pushChat({ bot: true, name: pick(BOT_NAMES), text });
  }
  setTimeout(botTalk, 15000 + Math.random() * 10000);
}
setTimeout(botTalk, 5000);

/* ---------- 證交所行情 ---------- */
let market = { src: 'none', time: null, open: false, list: [] };

/** 台北時間是否在盤中（週一～五 09:00–13:35；國定假日不判斷） */
function taipeiOpen() {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Taipei', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false })
    .formatToParts(new Date()).map(x => [x.type, x.value]));
  const hm = (+parts.hour % 24) * 60 + +parts.minute;
  return !['Sat', 'Sun'].includes(parts.weekday) && hm >= 540 && hm <= 815;
}

/** 即時報價（MIS）：z 成交價、y 昨收；尚未成交時用最佳買價或昨收 */
async function fetchMIS() {
  const url = 'https://mis.twse.com.tw/stock/api/getStockInfo.jsp?json=1&delay=0&ex_ch=' + CODES.map(c => `tse_${c}.tw`).join('|');
  const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0', Referer: 'https://mis.twse.com.tw/stock/index.jsp' }, signal: AbortSignal.timeout(10_000) });
  const j = await r.json();
  const list = []; let time = null;
  for (const m of j.msgArray || []) {
    const y = parseFloat(m.y); if (!(y > 0)) continue;
    let z = parseFloat(m.z);
    if (!(z > 0)) z = parseFloat(m.pz);
    if (!(z > 0)) z = parseFloat(String(m.b || '').split('_')[0]);
    if (!(z > 0)) z = y;
    list.push({ code: m.c, price: z, pct: r2((z - y) / y * 100) });
    if (m.d && m.t) time = `${m.d.slice(4, 6)}/${m.d.slice(6, 8)} ${m.t.slice(0, 5)}`;
  }
  if (!list.length) throw new Error('MIS 沒有資料');
  return { src: 'twse-mis', time, list };
}
/** 備援：OpenAPI 每日收盤 */
async function fetchDaily() {
  const r = await fetch('https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL', { signal: AbortSignal.timeout(20_000) });
  const all = await r.json();
  const list = [];
  for (const row of all) {
    if (!CODES.includes(row.Code)) continue;
    const close = parseFloat(row.ClosingPrice), ch = parseFloat(row.Change);
    if (!(close > 0) || !Number.isFinite(ch)) continue;
    list.push({ code: row.Code, price: close, pct: r2(ch / (close - ch) * 100) });
  }
  const d = all[0]?.Date || '';   // 民國年 1151218
  if (!list.length) throw new Error('OpenAPI 沒有資料');
  return { src: 'twse-daily', time: d ? `${d.slice(-4, -2)}/${d.slice(-2)} 收盤` : '收盤', list };
}
async function refreshMarket() {
  const open = taipeiOpen();
  try {
    let m;
    try { m = await fetchMIS(); } catch (e) { console.warn('MIS 失敗，改抓每日收盤：', e.message); m = await fetchDaily(); }
    market = { ...m, open };
    io.emit('stocks', market);
    console.log(`[行情] ${market.src} ${market.time} ${market.list.map(q => `${q.code}:${q.pct}%`).join(' ')}`);
  } catch (e) {
    console.warn('[行情] 抓取失敗：', e.message);
  }
  setTimeout(refreshMarket, open ? 20_000 : 10 * 60_000);   // 盤中 20 秒，盤後 10 分鐘
}
refreshMarket();

server.listen(PORT, () => console.log(`台股大公園 Online 伺服器：http://localhost:${PORT}`));
