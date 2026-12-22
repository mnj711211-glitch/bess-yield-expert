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
const HTM_FILE = path.join(__dirname, 'node_modules', 'htm', 'preact', 'standalone.module.js');   // 直播間用的 Preact＋htm
const TAILWIND_FILE = path.join(__dirname, 'vendor', 'tailwind.js');   // 選用：放了就不走 CDN
const MAX_PLAYERS = 60;

/* ---------- 與前端共用的地圖常數（改地圖時兩邊一起改） ---------- */
const BOUNDS = { x0: -58, x1: 74, z0: -60, z1: 36 };
const ARENA = { x: 34, z: -20, h: 7 };
const PARK = { x: 34, z: 10, w: 30, d: 30 };      // 睡公園區（閃綠棒、搶紙箱都在這）
const BENCHES = [[30, 4], [38, 4], [30, 16], [38, 16], [31.4, 7], [36.6, 7], [31.4, 13], [36.6, 13]];   // 長椅 [x, z]，順序與前端 BENCHES 一致
const BENCH_COUNT = BENCHES.length;
// 睡公園掛網：每秒津貼、裝備倍率、單次上限（要和前端 8f 節一致）
const SLEEP_RATE = 0.2, SLEEP_MAX = 8 * 3600, GEAR = { grass: 1, paper: 1.2, box: 1.5, tent: 2 }, TIP = 5;
const BOT_BENCH = 3;                         // 這張長椅固定給「套牢阿伯」睡
// 換裝選項（要和前端 park-online.html 一致）
const SHIRTS = [0xe53935, 0x1e88e5, 0xfdd835, 0x43a047, 0x8e24aa, 0x222222, 0xf5f5f5];
const STYLES = ['tee', 'shirt', 'tank', 'dress', 'suit', 'vest', 'pajama', 'hoodie', 'gold'];
const PRINTS = ['All-in', '套牢中', '2330'];
const HATS = ['none', 'helmet', 'leek', 'box', 'king', 'cloud', 'shades'];
const PROPS = ['none', 'paper', 'leek', 'box', 'noodle', 'phone', 'cash'];
const ANIMALS = ['panda', 'capybara', 'golden', 'sloth', 'reindeer', 'blackbear'];
const HAIRS = { m: ['short', 'buzz', 'side'], f: ['pony', 'bob', 'long'] };
const TITLES = ['少年股神', '公園首席', '信仰無價', '當沖賭徒', '無情韭菜', '救護車 VIP'];
const oneOf = (list, v, d) => (list.includes(v) ? v : d);
// 擂台武器：攻擊距離、打到玩家的傷害字（要和前端 WEAPONS 一致）
const WEAPONS = { chair: [2.7, '-1888'], saw: [2.6, '-299'], hammer: [2.8, '-3000'], bottle: [2.3, '-1200'], stool: [2.4, '-9999'], paint: [0, '0'] };
// 漆彈：可用範圍（競技場＋公園＋中間走道）、初速、重力要和前端 8e 節一致
const PAINT_ZONE = { x0: 19, x1: 49, z0: -27, z1: 25 }, PAINT_SPEED = 24, PAINT_G = 14, PAINT_LIFE = 3;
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
  s = s.replace('https://cdn.jsdelivr.net/npm/htm@3.1.1/preact/standalone.module.js', '/vendor/htm-preact.js');
  if (fs.existsSync(TAILWIND_FILE)) s = s.replace('https://cdn.tailwindcss.com/3.4.16', '/vendor/tailwind.js');
  return s;
}
app.get('/', (req, res) => res.type('html').send(clientHtml()));
app.get('/vendor/three.module.js', (req, res) => res.sendFile(THREE_FILE));
app.get('/vendor/htm-preact.js', (req, res) => res.type('js').sendFile(HTM_FILE));
app.get('/vendor/tailwind.js', (req, res) => fs.existsSync(TAILWIND_FILE) ? res.sendFile(TAILWIND_FILE) : res.sendStatus(404));
app.get('/health', (req, res) => res.json({ ok: true, players: players.size, market: { src: market.src, time: market.time } }));

const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 10_000, cors: { origin: false } });

/* ---------- 小工具 ---------- */
const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, n);
const num = (v, a, b, d) => (Number.isFinite(+v) ? Math.min(b, Math.max(a, +v)) : d);
const r2 = v => Math.round(v * 100) / 100;
const pick = a => a[Math.floor(Math.random() * a.length)];
const inPark = p => Math.abs(p.x - PARK.x) < PARK.w / 2 && Math.abs(p.z - PARK.z) < PARK.d / 2;
const inArena = p => Math.abs(p.x - ARENA.x) < ARENA.h && Math.abs(p.z - ARENA.z) < ARENA.h;
const inPaint = (p, m = 2) => p.x > PAINT_ZONE.x0 - m && p.x < PAINT_ZONE.x1 + m && p.z > PAINT_ZONE.z0 - m && p.z < PAINT_ZONE.z1 + m;   // m：容許位置延遲
const pctTxt = v => (v > 0 ? '▲' : v < 0 ? '▼' : '') + Math.abs(v).toFixed(2) + '%';

/** 外觀設定（avatarConfig）：全部白名單檢查 */
function avatarOf(d) {
  const gender = oneOf(['m', 'f'], d?.gender, 'm');
  return {
    name: clean(d?.name, 10) || '無名股民',
    shirt: SHIRTS.includes(+d?.shirt) ? +d.shirt : SHIRTS[0],
    style: oneOf(STYLES, d?.style, 'tee'), print: oneOf(PRINTS, d?.print, PRINTS[0]),
    hat: oneOf(HATS, d?.hat, 'none'), prop: oneOf(PROPS, d?.prop, 'none'), title: oneOf(TITLES, d?.title, ''),
    type: oneOf(['human', 'animal'], d?.type, 'human'), gender, animal: oneOf(ANIMALS, d?.animal, 'panda'),
    hair: oneOf(HAIRS[gender], d?.hair, HAIRS[gender][0]), orange: d?.orange !== false,
  };
}

/* ---------- 玩家與長椅 ---------- */
const players = new Map();                                // id → 玩家
const benchOwner = Array(BENCH_COUNT).fill(null);         // 每張長椅的佔用者 id
benchOwner[BOT_BENCH] = 'bot';
const LOOK_KEYS = ['name', 'shirt', 'style', 'print', 'hat', 'prop', 'title', 'type', 'gender', 'animal', 'hair', 'orange'];
const lookOf = p => Object.fromEntries(LOOK_KEYS.map(k => [k, p[k]]));
const pub = p => ({ id: p.id, ...lookOf(p), sleep: p.sleep && { gear: p.sleep.gear, sec: Math.floor((Date.now() - p.sleep.sleepStartTime) / 1000) }, weapon: p.weapon, car: p.car, rich: p.rich, wanted: p.wanted, x: p.x, y: p.y, z: p.z, yaw: p.yaw });
const benchNames = () => benchOwner.map(o => (o === 'bot' ? '套牢阿伯' : o ? players.get(o)?.name ?? null : null));
function freeBench(p) {
  if (p.bench >= 0 && benchOwner[p.bench] === p.id) benchOwner[p.bench] = null;
  p.bench = -1;                              // -1 站著、-2 睡地上、0 以上為長椅編號
}

/** 結算睡眠：只看伺服器的時間戳記，不受玩家分頁休眠影響 */
function settleSleep(p) {
  const s = p.sleep; if (!s) return null; p.sleep = null;
  const raw = Math.floor((Date.now() - s.sleepStartTime) / 1000), sec = Math.max(0, Math.min(SLEEP_MAX, raw));
  return { sec, coins: Math.floor(sec * SLEEP_RATE * GEAR[s.gear]), gear: s.gear, tips: s.tips, capped: raw >= SLEEP_MAX };
}
// 睡到一半斷線：先結算存著，同一台裝置（sk 隨機代碼）重連時補發；保留 24 小時、最多 500 筆，伺服器重啟就清空
const sleepOwed = new Map();
function oweSleep(sk, pay) {
  if (!sk || !pay || pay.sec < 5) return;
  const old = sleepOwed.get(sk); if (old) { pay.sec += old.sec; pay.coins += old.coins; pay.tips += old.tips; }
  sleepOwed.delete(sk); sleepOwed.set(sk, { ...pay, t: Date.now() });
  if (sleepOwed.size > 500) sleepOwed.delete(sleepOwed.keys().next().value);
}
function takeOwed(sk) { const o = sleepOwed.get(sk); if (!o) return null; sleepOwed.delete(sk); if (Date.now() - o.t > 86_400_000) return null; const { t, ...pay } = o; return pay; }
let lastTipMsg = 0;

/* ---------- 台味載具：誰在開由伺服器決定；NPC 開的車照固定路線走（位置只跟時間有關，不必廣播） ---------- */
// path 橢圓路線 [中心x, 中心z, 半徑x, 半徑z, 一圈秒數]；home 停車位 [x, z, yaw]。要和前端 VEHICLES 一致
const VEHICLES = [
  { name: '阿嬤的資源回收三輪車', npc: '回收阿嬤', path: [0, -20, 2.6, 18, 50] },
  { name: '買菜小綿羊', home: [6.5, 7, -0.6] },
  { name: '粉紅外送機車', npc: '外送小哥', path: [4, 18, 8, 12, 18] },
  { name: '綠色外送機車', home: [-7.5, -3, 1.2] },
  { name: '公園巡邏高爾夫球車', npc: '公園管理員', path: [34, 10, 12, 10, 30] },
];
const VEH_BACK = 25_000;                     // 棄車 25 秒後自動回原位
function vehHome(i, t = Date.now()) {
  const c = VEHICLES[i]; if (c.home) return { x: c.home[0], z: c.home[1], yaw: c.home[2] };
  const [cx, cz, rx, rz, T] = c.path, a = (t / 1000 / T % 1) * Math.PI * 2;
  return { x: cx + rx * Math.cos(a), z: cz + rz * Math.sin(a), yaw: Math.atan2(-rx * Math.sin(a), rz * Math.cos(a)) };
}
const vehs = VEHICLES.map((c, i) => ({ o: null, npc: !!c.npc, ...vehHome(i), t: 0 }));   // o 駕駛 id、t 棄車時間
const vehPub = (v, i) => ({ i, o: v.o, npc: v.npc, x: r2(v.x), z: r2(v.z), yaw: r2(v.yaw) });
const vehOf = p => vehs.findIndex(v => v.o === p.id);
function vehReset(i) { Object.assign(vehs[i], { o: null, npc: !!VEHICLES[i].npc, ...vehHome(i), t: 0 }); io.emit('veh', vehPub(vehs[i], i)); }
function vehLeave(p, d) {                     // 下車：車留在原地；home = 被拖吊，直接回原位
  const i = vehOf(p); if (i < 0) return; const v = vehs[i];
  if (d?.home) return vehReset(i);
  const x = num(d?.x, BOUNDS.x0, BOUNDS.x1, p.x), z = num(d?.z, BOUNDS.z0, BOUNDS.z1, p.z), near = Math.hypot(x - p.x, z - p.z) < 6;
  Object.assign(v, { o: null, npc: false, x: near ? x : p.x, z: near ? z : p.z, yaw: num(d?.yaw, -10, 10, p.yaw), t: Date.now() });
  io.emit('veh', vehPub(v, i));
}
setInterval(() => vehs.forEach((v, i) => { if (!v.o && v.t && Date.now() - v.t > VEH_BACK) vehReset(i); }), 1000);

const paintScore = { r: 0, g: 0 };           // 漆彈命中：r 多（紅）、g 空（綠）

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
  let p = null, sleepKey = '', lastTip = 0, lastChat = 0, lastPunch = 0; const lastFlex = {};

  sock.on('join', (d, ack) => {
    if (typeof ack !== 'function' || p) return;
    // 換網路重連：伺服器還沒發現舊連線斷了，先把同一個頁面的舊連線收掉（順便結算睡眠、讓出長椅）
    const sk = /^[0-9a-f]{32}$/.test(d?.sk) ? d.sk : '', ghost = sk && d.prev !== sock.id && players.get(d?.prev)?.sk === sk && io.sockets.sockets.get(d.prev);
    if (ghost) ghost.disconnect(true);
    if (players.size >= MAX_PLAYERS) return ack({ ok: false, reason: 'full' });
    p = {
      id: sock.id,
      ...avatarOf(d),
      x: 0, y: 0, z: 12, yaw: Math.PI, bench: -1, sleep: null, weapon: null, car: false, rich: false, wanted: 0,
    };
    sleepKey = p.sk = sk;                      // 只留在伺服器，pub() 不會送出去
    players.set(sock.id, p);
    ack({ ok: true, id: sock.id, players: [...players.values()].map(pub), benches: benchNames(), stocks: market, history, evt: evtSnapshot(), paint: paintScore, sleepPay: takeOwed(sleepKey), vehs: vehs.map(vehPub), now: Date.now() });
    sock.broadcast.emit('player', pub(p));
    sysMsg(`${p.name} 進入台股大公園`, false);
  });

  // 遊戲中換裝：avatarConfig 同步給其他人
  let lastLook = 0;
  sock.on('look', d => {
    if (!p) return; const now = Date.now(); if (now - lastLook < 1000) return; lastLook = now;
    Object.assign(p, avatarOf(d)); sock.broadcast.emit('look', { id: p.id, ...lookOf(p) });
  });

  // 位置：前端每 0.1 秒送一次
  sock.on('move', d => {
    if (!p || p.sleep) return;                 // 睡覺中位置鎖住，不能邊走邊領津貼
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

  // 😴 睡公園：bench 為長椅編號（伺服器決定誰先搶到），-1 睡地上（bench 記為 -2）
  sock.on('start_sleep', (d, ack) => {
    if (!p || typeof ack !== 'function') return;
    if (p.sleep) return ack({ ok: false, reason: 'asleep' });
    const i = Number.isInteger(d?.bench) ? d.bench : -1, had = p.bench >= 0;
    if (i >= 0) {
      if (!BENCHES[i] || Math.hypot(BENCHES[i][0] - p.x, BENCHES[i][1] - p.z) > 12) return ack({ ok: false, reason: 'far' });
      if (benchOwner[i] && benchOwner[i] !== p.id) return ack({ ok: false, reason: 'taken' });
      freeBench(p); benchOwner[i] = p.id; p.bench = i; [p.x, p.z] = BENCHES[i];
    } else {
      if (!inPark(p)) return ack({ ok: false, reason: 'far' });
      freeBench(p); p.bench = -2;
    }
    vehLeave(p); p.y = 0; p.sleep = { sleepStartTime: Date.now(), gear: Object.hasOwn(GEAR, d?.gear ?? '') ? d.gear : 'grass', tips: 0 };
    ack({ ok: true, x: p.x, z: p.z });
    sock.broadcast.emit('sleep', { id: p.id, on: true, gear: p.sleep.gear, sec: 0 });
    if (i >= 0 || had) io.emit('benches', benchNames());
  });
  sock.on('wake_up', (d, ack) => {
    if (!p?.sleep) return typeof ack === 'function' && ack({ ok: false });
    const had = p.bench >= 0, pay = settleSleep(p); freeBench(p);
    if (typeof ack === 'function') ack({ ok: true, ...pay });
    sock.broadcast.emit('sleep', { id: p.id, on: false });
    if (had) io.emit('benches', benchNames());
  });
  // 🪙 路人接濟：醒著的人丟 $5 給附近睡著的玩家（to = 'bot' 是 NPC 套牢阿伯）
  sock.on('tip', (d, ack) => {
    if (!p || typeof ack !== 'function') return;
    const now = Date.now(); if (now - lastTip < 2000) return ack({ ok: false, reason: 'cd' });
    const npc = d?.to === 'bot', q = npc ? { name: BOT_NAMES[0], x: BENCHES[BOT_BENCH][0], z: BENCHES[BOT_BENCH][1] } : players.get(d?.to);
    if (p.sleep || !q || q === p || !(npc || q.sleep) || Math.hypot(q.x - p.x, q.z - p.z) > 7) return ack({ ok: false, reason: 'gone' });
    lastTip = now; if (!npc) q.sleep.tips += TIP;
    ack({ ok: true });
    io.emit('tip', { from: p.id, name: p.name, to: npc ? 'bot' : q.id, n: TIP });
    if (now - lastTipMsg > 4000) { lastTipMsg = now; sysMsg(`[接濟] ${p.name} 丟了 $${TIP} 給睡公園的 ${q.name}`, false); }
  });

  // 超跑／暴發戶狀態：廣播給其他人看（擂台裡不能開車）
  sock.on('flags', d => {
    if (!p) return;
    p.car = !!d?.car && !inArena(p); p.rich = !!d?.rich;
    sock.broadcast.emit('flags', { id: p.id, car: p.car, rich: p.rich });
  });

  // 🛵 搶車／上車、跳車
  sock.on('ride', (d, ack) => {
    if (!p || typeof ack !== 'function') return;
    const i = d?.i, v = Number.isInteger(i) ? vehs[i] : null;
    if (!v || p.sleep || p.bench !== -1 || inArena(p) || vehOf(p) >= 0) return ack({ ok: false, reason: 'no' });
    if (v.o) return ack({ ok: false, reason: 'taken' });
    if (v.npc) Object.assign(v, vehHome(i));                       // NPC 開著的車：位置照時間算
    if (Math.hypot(v.x - p.x, v.z - p.z) > 8) return ack({ ok: false, reason: 'far' });
    const stolen = v.npc; Object.assign(v, { o: p.id, npc: false, t: 0 });
    ack({ ok: true, stolen, ...vehPub(v, i) });
    sock.broadcast.emit('veh', { ...vehPub(v, i), stolen });
    const now = Date.now();
    if (stolen && now - (lastFlex.steal ?? 0) > 8000) { lastFlex.steal = now; sysMsg(`[搶車] ${p.name} 搶走了${VEHICLES[i].npc}的${VEHICLES[i].name.replace('阿嬤的', '')}！`, false); }
  });
  sock.on('unride', d => { if (p) vehLeave(p, d); });
  sock.on('honk', () => { const now = Date.now(); if (!p || vehOf(p) < 0 || now - (lastFlex.honk ?? 0) < 250) return; lastFlex.honk = now; sock.broadcast.emit('honk', { id: p.id }); });
  // 開車撞到其他玩家：伺服器確認真的在開車、真的靠得很近，同一個人 2.5 秒內只算一次
  const bumped = new Map();
  sock.on('bump', d => {
    const q = players.get(d?.to), i = p ? vehOf(p) : -1, now = Date.now();
    if (i < 0 || !q || q === p || q.bench !== -1 || vehOf(q) >= 0 || now - (bumped.get(q.id) ?? 0) < 2500) return;
    const dx = q.x - p.x, dz = q.z - p.z, dist = Math.hypot(dx, dz); if (dist > 5) return;
    bumped.set(q.id, now); if (bumped.size > 200) bumped.delete(bumped.keys().next().value);
    io.emit('hit', { from: p.id, to: q.id, dx: r2(dist > 0.01 ? dx / dist : 1), dz: r2(dist > 0.01 ? dz / dist : 0), car: i === 0 ? 2 : 1, dmg: '叭！' });
  });
  // ⭐ 通緝星數：讓別人看得到有人在被追；結果（被捕／逃脫）公告
  sock.on('wanted', d => {
    if (!p) return; const now = Date.now(), n = Math.floor(num(d?.n, 0, 5, 0));
    if (n !== p.wanted && now - (lastFlex.star ?? 0) > 150) { lastFlex.star = now; p.wanted = n; sock.broadcast.emit('wanted', { id: p.id, n }); }
    else if (!n) { p.wanted = 0; sock.broadcast.emit('wanted', { id: p.id, n: 0 }); }
    if (!['busted', 'escaped'].includes(d?.end) || now - (lastFlex.end ?? 0) < 6000) return; lastFlex.end = now;
    sysMsg(d.end === 'busted' ? `[逮捕] ${p.name} 飆車被公園管理員抓到，開單 $50！` : `[車神] ${p.name} 甩開公園管理員，榮登大公園車神！`, false);
  });

  // 炫富：撒錢、請吃雞排（有冷卻，避免洗版）
  sock.on('flex', d => {
    if (!p) return;
    const kind = d?.kind, now = Date.now();
    const cd = { money: 3500, chicken: 3500, smoke: 14000, drink: 14000, shrimp: 2000, ski: 4000, sausage: 2500, garlic: 2500, flip: 4000, bless: 2500, laugh: 2500, zap: 4000, claw: 3000, fistlose: 3000 }[kind];
    if (!cd || now - (lastFlex[kind] ?? 0) < cd) return; lastFlex[kind] = now;
    if (kind === 'smoke' || kind === 'drink') {
      sock.broadcast.emit('flex', { id: p.id, kind });
      const sn = pick(['2330', '台積電', '鴻海', '聯發科', '長榮', '廣達', '0050']);
      const lines = kind === 'smoke'
        ? [`${p.name} 點了一支菸，望著 ${sn} 陷入沉思...`, `${p.name} 吐了一口煙：「這波是洗盤啦」`, `${p.name} 點了一支菸，回想當初 All-in 的那一刻...`, `${p.name} 抽著菸喃喃自語：「明天一定反彈」`]
        : [`${p.name} 在老李菸酒攤乾了一瓶冰啤酒，進入微醺狀態`, `${p.name} 喝了一口：「賠錢的酒特別苦」`, `${p.name} 灌了一瓶，說要去擂台找主力算帳！`];
      sysMsg(pick(lines), false);
    }
    if (['sausage', 'garlic', 'flip', 'bless', 'laugh', 'zap', 'claw', 'fistlose'].includes(kind)) {
      sock.broadcast.emit('flex', { id: p.id, kind });
      const sn = NAMES[d?.code] ?? '這檔股票';
      const text = {
        sausage: `[十八啦] ${p.name} 贏了香腸伯，拿到紅通通大香腸！`, garlic: `${p.name} 輸給香腸伯，被逼吃蒜頭配綠油精，嘴巴綠油油…`,
        flip: `[翻桌] ${p.name} 抓到香腸伯出老千，拿折疊椅扁老闆！`, bless: `[神明加持] ${p.name} 擲出聖杯，準備 All in ${sn}！`,
        claw: `[保夾機] ${p.name} 在套牢保夾機夾到護盤基金！國家隊進場！`, fistlose: `[划酒拳] ${p.name} 划輸酒鬼阿伯，灌下一杯台股大跌苦瓜汁，開始天旋地轉！`,
        laugh: `${p.name} 問 ${sn} 擲出笑杯，韭菜公：你買的時候就註定套牢了還問`, zap: `[雷劈] ${p.name} 問 ${sn} 擲出陰杯，被雷劈成爆炸頭！`,
      }[kind];
      sysMsg(text, kind === 'bless' || kind === 'zap' || kind === 'flip');
    }
    if (kind === 'shrimp') sysMsg(`[釣蝦] ${p.name} 在阿榮釣蝦場釣到${d.gem ? '藍寶石' : '黃金'}大蝦王！`);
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
    const w = Object.hasOwn(WEAPONS, d?.w ?? '') && (d.w === 'paint' ? inPaint(p) : inArena(p)) ? d.w : null;
    if (w === p.weapon) return;
    p.weapon = w; sock.broadcast.emit('weapon', { id: p.id, w });
  });

  // 出拳／武器攻擊：廣播動作；在競技場裡打到別人就送 hit（睡覺中的不能打也不會被打）
  sock.on('punch', d => {
    if (!p || p.bench !== -1 || p.weapon === 'paint') return;
    const now = Date.now(); if (now - lastPunch < 220) return; lastPunch = now;
    if (p.weapon && !inArena(p)) { p.weapon = null; io.emit('weapon', { id: p.id, w: null }); }
    const drunk = !!d?.drunk;
    io.emit('punch', { id: p.id, drunk });
    if (evt?.kind === 'box' && inPark(p)) { shove(p); return; }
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

  // 🔫 漆彈：發射（廣播起點、速度、顏色給附近的人，各自在自己畫面上算拋物線）
  const shots = new Map(); let ammo = 5, ammoT = Date.now();                 // ammo：每秒回 4.5 發、最多存 5 發，防連點外掛
  sock.on('fire_paintball', d => {
    if (!p || p.weapon !== 'paint' || p.bench !== -1 || p.car || !inPaint(p)) return;
    const now = Date.now(); ammo = Math.min(5, ammo + (now - ammoT) / 1000 * 4.5); ammoT = now; if (ammo < 1) return;
    const vec = a => (Array.isArray(a) && a.length === 3 && a.every(Number.isFinite) ? a : null);
    const o = vec(d?.o), v = vec(d?.v), n = d?.n; if (!o || !v || !Number.isInteger(n) || shots.has(n)) return;
    const len = Math.hypot(...v); if (len < 1 || Math.hypot(o[0] - p.x, o[2] - p.z) > 4 || o[1] < 0 || o[1] > 5) return;
    ammo--;
    const shot = { t: now, c: d.c === 'g' ? 'g' : 'r', o: o.map(r2), v: v.map(x => r2(x / len * PAINT_SPEED)), used: false };   // 初速由伺服器統一
    shots.set(n, shot); for (const [k, s] of shots) if (now - s.t > (PAINT_LIFE + 1) * 1000) shots.delete(k);
    const near = [...players.values()].filter(q => q !== p && Math.hypot(q.x - p.x, q.z - p.z) < 70).map(q => q.id);
    if (near.length) io.to(near).emit('fire_paintball', { id: p.id, n, c: shot.c, o: shot.o, v: shot.v });
  });
  // 打中玩家：射的人回報，伺服器確認那一發的彈道真的有經過對方身邊才算分
  sock.on('hit_player', d => {
    const s = shots.get(d?.n), q = players.get(d?.to);
    if (!p || !s || s.used || !q || q === p || q.bench !== -1 || !inPaint(q)) return;
    const age = Math.min(PAINT_LIFE, (Date.now() - s.t) / 1000 + 0.3); let ok = false;
    for (let t = 0; t <= age && !ok; t += 0.04) {
      const y = s.o[1] + s.v[1] * t - PAINT_G * t * t / 2 - q.y;
      ok = y > -1 && y < 4 && Math.hypot(s.o[0] + s.v[0] * t - q.x, s.o[2] + s.v[2] * t - q.z) < 2.5;
    }
    if (!ok) return;
    s.used = true; paintScore[s.c]++;
    io.emit('hit_player', { from: p.id, to: q.id, n: d.n, c: s.c, score: paintScore });
  });

  // 公園活動：看板呼叫
  sock.on('summon', (d, ack) => {
    if (!p) return; const done = typeof ack === 'function' ? ack : () => {};
    if (evt) return done({ ok: false, reason: 'busy' });
    const wait = 60_000 - (Date.now() - lastEvtEnd); if (wait > 0) return done({ ok: false, reason: 'cd', wait: Math.ceil(wait / 1000) });
    startEvent(d?.kind === 'box' ? 'box' : 'dodge', p.name); done({ ok: true });
  });
  // 閃綠棒：被砸到（前端自己判定，伺服器記下並廣播變韭菜）
  sock.on('dodge', () => {
    if (!p || evt?.kind !== 'dodge' || evt.hit.has(p.id)) return;
    evt.hit.add(p.id); sock.broadcast.emit('flex', { id: p.id, kind: 'leek' });
  });
  // 搶紙箱：鑽進去／出來
  sock.on('box', d => {
    const e = evt; if (!p || e?.kind !== 'box') return;
    const mine = e.boxes.findIndex(b => b.owner === p.id);
    if (d?.act === 'leave') { if (mine >= 0) freeBox(e, mine); return; }
    const j = Math.floor(num(d?.j, 0, 99, -1)), b = e.boxes[j];
    if (!b || b.owner || mine >= 0 || p.bench !== -1 || Date.now() - e.t0 < 2300 || Math.hypot(b.x - p.x, b.z - p.z) > 3) return;
    b.owner = p.id; b.name = p.name; io.emit('boxes', { claim: j, id: p.id, name: p.name });
  });
  // 划酒拳
  sock.on('fist', (d, ack) => {
    if (!p) return; const done = typeof ack === 'function' ? ack : () => {};
    if (d?.act === 'sit') {
      if (fistSeats.includes(p.id)) return done({ ok: true });
      const i = fistSeats.indexOf(null); if (i < 0) return done({ ok: false });
      fistSeats[i] = p.id; const o = players.get(fistSeats[1 - i]);
      done({ ok: true, opp: o?.name ?? null });
      if (o) { fistSock(1 - i)?.emit('fist', { phase: 'start', opp: p.name }); sock.emit('fist', { phase: 'start', opp: o.name }); setTimeout(fistRoundStart, 1500); }
    }
    if (d?.act === 'pick') {
      const i = fistSeats.indexOf(p.id); if (i < 0 || !fistLive || fistPicks[i] != null || !fistSeats[1 - i]) return;
      fistPicks[i] = Math.floor(num(d.v, 0, 2, 0)); if (fistPicks[1 - i] != null) fistResolve();
    }
    if (d?.act === 'leave') fistLeave(p.id);
  });

  // ===== 📺 直播間（前端 liveApi 的 socket 版對應這幾個事件） =====
  let liveRoom = null, lastLiveMsg = 0, lastGift = 0, lastCreate = 0;
  const liveWho = d => {                       // 發言身分：本名，或韭菜模式的匿名稱號（必須長得像「…… #87」，避免冒充別人）
    const alias = clean(d?.alias, 24);
    return d?.anon && /^\S{2,20} #\d{2}$/.test(alias) ? { name: alias, anon: true } : { name: p.name, anon: false };
  };
  const liveLeave = () => {
    const r = liveRooms.get(liveRoom); liveRoom = null; if (!r) return;
    r.members.delete(sock.id); sock.leave('live:' + r.id); if (!r.members.size) r.emptyAt = Date.now();
    io.emit('room_count', { roomId: r.id, count: r.members.size });
  };
  sock.on('list_rooms', (d, ack) => typeof ack === 'function' && ack({ ok: true, rooms: liveList() }));
  sock.on('create_room', (d, ack) => {
    const done = typeof ack === 'function' ? ack : () => {};
    if (!p) return done({ ok: false, error: '請先進入遊戲' });
    if (Date.now() - lastCreate < 30_000) return done({ ok: false, error: '開房太快了，等 30 秒' });
    if ([...liveRooms.values()].some(r => r.hostId === sock.id)) return done({ ok: false, error: '你已經開了一間，一人一間' });
    if (liveRooms.size >= 24) return done({ ok: false, error: '房間滿了，先去別間聊' });
    const title = clean(d?.title, 18); if (title.length < 2) return done({ ok: false, error: '房間主題至少 2 個字' });
    const tag = oneOf(LIVE_TAGS, d?.tag, '#純喇賽'), who = liveWho(d); lastCreate = Date.now();
    const r = { id: 'u' + (++liveSeq), icon: LIVE_ICON[tag], title, intro: clean(d?.intro, 30) || '房主很懶，什麼都沒寫', tag, host: who.name, hostId: sock.id, members: new Set(), hist: [], last: null, emptyAt: Date.now() };
    liveRooms.set(r.id, r); livePush(r, { kind: 'system', text: `${who.name} 開了直播間「${title}」` });
    io.emit('room_list', liveList()); done({ ok: true, room: liveRoomPub(r) });
  });
  sock.on('join_room', (d, ack) => {
    const done = typeof ack === 'function' ? ack : () => {};
    const r = liveRooms.get(d?.roomId); if (!p || !r) return done({ ok: false, error: '房間不見了' });
    if (liveRoom !== r.id) { liveLeave(); liveRoom = r.id; r.members.add(sock.id); sock.join('live:' + r.id); io.emit('room_count', { roomId: r.id, count: r.members.size }); }
    done({ ok: true, room: liveRoomPub(r), history: r.hist.slice(-80) });
    livePush(r, { kind: 'system', text: `${liveWho(d).name} 進入直播間` }, false);
  });
  sock.on('leave_room', () => liveLeave());
  sock.on('send_message', d => {
    const r = liveRooms.get(d?.roomId); if (!p || !r || liveRoom !== r.id) return;
    const now = Date.now(); if (now - lastLiveMsg < 700) return; lastLiveMsg = now;
    const who = liveWho(d);
    if (d?.kind === 'sticker') { if (!LIVE_STICKERS.includes(d.sticker)) return; livePush(r, { kind: 'sticker', uid: sock.id, ...who, sticker: d.sticker }); return; }
    const text = clean(d?.text, 120); if (!text) return;
    livePush(r, { kind: 'text', uid: sock.id, ...who, text });
  });
  sock.on('send_gift', (d, ack) => {
    const done = typeof ack === 'function' ? ack : () => {};
    const r = liveRooms.get(d?.roomId); if (!p || !r || liveRoom !== r.id || !LIVE_GIFTS.includes(d?.gift)) return done({ ok: false });
    const now = Date.now(); if (now - lastGift < 2500) return done({ ok: false, error: '慢一點，錢包在冒煙' }); lastGift = now;
    const who = liveWho(d);
    livePush(r, { kind: 'gift', uid: sock.id, ...who, gift: d.gift, to: r.host });
    io.to('live:' + r.id).emit('room_gift', { roomId: r.id, from: who.name, gift: d.gift, to: r.host });
    done({ ok: true });
  });

  sock.on('disconnect', () => {
    liveLeave();
    if (!p) return;
    fistLeave(p.id); vehLeave(p);
    if (evt?.kind === 'box') { const j = evt.boxes.findIndex(b => b.owner === p.id); if (j >= 0) freeBox(evt, j); }
    const hadBench = p.bench >= 0; oweSleep(sleepKey, settleSleep(p));
    freeBench(p); players.delete(p.id);
    if (!players.size) paintScore.r = paintScore.g = 0;                      // 人都走光就重新計分
    io.emit('leave', { id: p.id });
    if (hadBench) io.emit('benches', benchNames());
    sysMsg(`${p.name} 離開了`, false);
  });
});

/* ---------- 公園活動：閃避外資綠棒、搶豪宅紙箱（同時只辦一個），每 4 分鐘輪流；每天 13:30 收盤空投 ---------- */
const BOSS = { x: 34, z: -8.6 };
const BRANDS = ['台積電 頂級豪宅', '法拉利 限量款', '0050 存股宅', '長榮 貨櫃屋', '鴻海 帝寶', '聯發科 景觀宅'];
let evt = null, evtSeq = 0, nextEvt = Date.now() + 4 * 60_000, lastEvtEnd = 0, closeDropDay = '';
const rnd = (a, b) => a + Math.random() * (b - a);
function startEvent(kind, by) {
  if (evt || !players.size) return false;
  evt = { kind, id: ++evtSeq, t0: Date.now() };
  if (kind === 'dodge') startDodge(by); else startBoxes(by);
  return true;
}
function endEvent() { evt = null; lastEvtEnd = Date.now(); nextEvt = Date.now() + 4 * 60_000; }
/** 新進來的人看到正在進行的活動 */
function evtSnapshot() {
  if (!evt) return null;
  if (evt.kind === 'dodge') return { kind: 'dodge' };
  return { kind: 'box', list: evt.boxes.map(b => ({ x: b.x, z: b.z, brand: b.brand, id: b.owner?.startsWith('npc:') ? undefined : b.owner ?? undefined, name: b.name ?? undefined, npc: b.owner?.startsWith('npc:') ? +b.owner.slice(4) : undefined })), npcs: evt.npcs.map(n => ({ name: n.name, x: n.x, z: n.z })) };
}

function startDodge(by) {
  const e = evt; e.dur = 40; e.hit = new Set(); e.joined = new Set();
  io.emit('dodge', { on: true, dur: e.dur });
  sysMsg(`[外資出沒] ${by ? by + ' 挑釁外資，' : ''}外資大戶在睡公園區瘋狂倒貨！躲開綠棒撐到最後就是少年股神`, false);
  const tick = () => {
    if (evt !== e) return;
    const inside = [...players.values()].filter(q => inPark(q) && q.bench === -1);
    inside.forEach(q => e.joined.add(q.id));
    const n = inside.length > 3 ? 2 : 1;
    for (let i = 0; i < n; i++) {
      const q = inside.length && Math.random() < 0.75 ? pick(inside) : null;
      const tx = q ? q.x + rnd(-1.2, 1.2) : PARK.x + rnd(-13, 13), tz = q ? q.z + rnd(-1.2, 1.2) : PARK.z + rnd(-13, 13);
      io.emit('dodge', { throw: { tx: r2(tx), tz: r2(tz), dur: 1.4, kind: Math.random() < 0.75 ? 'bar' : 'call' } });
    }
    if (Date.now() - e.t0 < e.dur * 1000) return setTimeout(tick, 650 + Math.random() * 450);
    const winners = [...players.values()].filter(q => e.joined.has(q.id) && !e.hit.has(q.id) && inPark(q)).map(q => ({ id: q.id, name: q.name }));
    io.emit('dodge', { on: false, winners });
    sysMsg(winners.length ? `[少年股神] ${winners.map(w => w.name).join('、')} 在外資倒貨中全身而退，封為少年股神！` : '[外資出沒] 外資倒完貨收工，全公園都被套成韭菜…', winners.length > 0);
    endEvent();
  };
  setTimeout(tick, 2000);
}

function startBoxes(by) {
  const e = evt, humans = players.size, npcN = Math.max(0, 3 - humans), n = Math.max(1, humans + npcN - 1);
  e.dur = 60; e.boxes = [];
  for (let i = 0; i < n; i++) {
    let x, z, k = 0;
    do { x = PARK.x + rnd(-12, 12); z = PARK.z + rnd(-12, 12); } while (k++ < 20 && e.boxes.some(b => Math.hypot(b.x - x, b.z - z) < 4.5));
    e.boxes.push({ x: r2(x), z: r2(z), brand: BRANDS[(evtSeq + i) % BRANDS.length], owner: null, name: null });
  }
  e.npcs = BOT_NAMES.slice(2, 2 + npcN).map((name, i) => ({ name, x: r2(PARK.x + (i % 2 ? 1 : -1) * 16), z: r2(PARK.z + rnd(-5, 5)), box: -1 }));
  io.emit('boxes', { on: true, dur: e.dur, list: e.boxes.map(b => ({ x: b.x, z: b.z, brand: b.brand })), npcs: e.npcs.map(n => ({ name: n.name, x: n.x, z: n.z })) });
  sysMsg(`[空投] ${by ? by + ' 搖旗呼叫，' : ''}頂級豪宅紙箱空投到睡公園區！只有 ${n} 箱，先搶先贏`, false);
  e.npcs.forEach((_, i) => setTimeout(() => npcGo(e, i), 2600 + Math.random() * 1500));
  setTimeout(() => {
    if (evt !== e) return;
    const w = e.boxes.filter(b => b.owner).map(b => b.name);
    io.emit('boxes', { on: false });
    sysMsg(w.length ? `[今晚睡豪宅] ${w.join('、')}` : '[空投] 紙箱被風吹走了，今晚大家睡長椅', w.length > 0);
    endEvent();
  }, e.dur * 1000);
}
/** NPC 朝最近的空紙箱跑過去，到了還空著就佔 */
function npcGo(e, i) {
  if (evt !== e) return; const npc = e.npcs[i]; if (npc.box >= 0) return;
  const free = e.boxes.map((b, j) => [b, j]).filter(([b]) => !b.owner);
  if (!free.length) return setTimeout(() => npcGo(e, i), 3000);
  const [b, j] = free.sort((a, c) => Math.hypot(a[0].x - npc.x, a[0].z - npc.z) - Math.hypot(c[0].x - npc.x, c[0].z - npc.z))[0];
  const t = Math.hypot(b.x - npc.x, b.z - npc.z) / 3.6 + 0.6;
  io.emit('boxes', { npcMove: { i, x: b.x, z: b.z, t: r2(t) } });
  setTimeout(() => {
    if (evt !== e) return; npc.x = b.x; npc.z = b.z;
    if (!b.owner) { b.owner = 'npc:' + i; b.name = npc.name; npc.box = j; io.emit('boxes', { claim: j, name: npc.name, npc: i }); }
    else setTimeout(() => npcGo(e, i), 800);
  }, t * 1000);
}
function freeBox(e, j, pushed) {
  const b = e.boxes[j]; if (!b?.owner) return;
  if (b.owner.startsWith('npc:')) { const i = +b.owner.slice(4); e.npcs[i].box = -1; e.npcs[i].z = b.z + 1.6; setTimeout(() => npcGo(e, i), 2500); }
  b.owner = null; b.name = null;
  io.emit('boxes', { free: j, pushed: !!pushed });
}
/** 搶紙箱時在公園出拳：把前面的人（或紙箱裡的 NPC）撞飛 */
function shove(p) {
  const e = evt, fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
  const ahead = (x, z) => { const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz); return d > 0.01 && d < 2.4 && (dx * fx + dz * fz) / d > 0.2 ? [dx / d, dz / d] : null; };
  for (const q of players.values()) {
    if (q === p || q.bench !== -1 || !inPark(q)) continue;
    const a = ahead(q.x, q.z); if (!a) continue;
    const j = e.boxes.findIndex(b => b.owner === q.id); if (j >= 0) freeBox(e, j, true);
    io.emit('hit', { from: p.id, to: q.id, dx: r2(a[0]), dz: r2(a[1]), w: p.weapon, dmg: '撞飛！', shove: true });
  }
  e.boxes.forEach((b, j) => { if (b.owner?.startsWith('npc:') && ahead(b.x, b.z)) freeBox(e, j, true); });
}

/* ---------- 划酒拳桌：兩個位子，坐滿就開打；7 秒沒出拳幫你亂出 ---------- */
const fistSeats = [null, null]; let fistPicks = [null, null], fistTimer = null, fistRound = 0, fistLive = false;
const fistSock = i => fistSeats[i] && io.sockets.sockets.get(fistSeats[i]);
const fistBeats = (a, b) => (a === 0 && b === 2) || (a === 1 && b === 0) || (a === 2 && b === 1);
function fistRoundStart() {
  if (!fistSeats[0] || !fistSeats[1]) return;
  fistPicks = [null, null]; fistLive = true; const r = ++fistRound;
  [0, 1].forEach(i => fistSock(i)?.emit('fist', { phase: 'round' }));
  clearTimeout(fistTimer);
  fistTimer = setTimeout(() => { if (r !== fistRound) return; fistPicks = fistPicks.map(v => v ?? Math.floor(Math.random() * 3)); fistResolve(); }, 7000);
}
function fistResolve() {
  clearTimeout(fistTimer); fistLive = false; const [a, b] = fistPicks, r = fistRound;
  const loser = a === b ? -1 : fistBeats(a, b) ? 1 : 0;
  [0, 1].forEach(i => fistSock(i)?.emit('fist', { phase: 'result', mine: fistPicks[i], theirs: fistPicks[1 - i], lose: loser < 0 ? null : loser === i }));
  if (loser >= 0) {
    const L = players.get(fistSeats[loser]), W = players.get(fistSeats[1 - loser]);
    if (L) { fistSock(loser)?.broadcast.emit('flex', { id: L.id, kind: 'fistlose' }); sysMsg(`[划酒拳] ${L.name} 划輸 ${W?.name ?? '對手'}，${pick(['灌下一杯台股大跌苦瓜汁', '乾了一杯加厚威士忌'])}，開始天旋地轉！`, false); }
  }
  setTimeout(() => { if (r === fistRound) fistRoundStart(); }, 3000);
}
function fistLeave(id) {
  const i = fistSeats.indexOf(id); if (i < 0) return;
  fistSeats[i] = null; clearTimeout(fistTimer); fistRound++; fistLive = false;
  fistSock(1 - i)?.emit('fist', { phase: 'left' });
}

/** 台北時間：星期、分鐘數、日期 */
function taipeiNow() {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Taipei', weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
    .formatToParts(new Date()).map(x => [x.type, x.value]));
  return { wd: parts.weekday, hm: (+parts.hour % 24) * 60 + +parts.minute, day: `${parts.year}${parts.month}${parts.day}` };
}
setInterval(() => {
  if (!players.size || evt) return;
  const t = taipeiNow();
  if (!['Sat', 'Sun'].includes(t.wd) && t.hm >= 810 && t.hm < 815 && closeDropDay !== t.day) {   // 13:30 收盤空投
    closeDropDay = t.day; sysMsg('[收盤空投] 13:30 收盤啦！今天的頂級豪宅紙箱來了', false); startEvent('box'); return;
  }
  if (Date.now() > nextEvt) startEvent(evtSeq % 2 ? 'box' : 'dodge');
}, 10_000);

/* ---------- 📺 直播間：房間清單、訊息歷史（只存在記憶體，重啟就清空） ---------- */
const LIVE_TAGS = ['#取暖', '#報明牌', '#炫耀', '#純喇賽'];
const LIVE_ICON = { '#取暖': '🥲', '#報明牌': '🔮', '#炫耀': '🏎️', '#純喇賽': '🍻' };
const LIVE_STICKERS = ['up', 'park', 'clown', 'chair', 'leek', 'pray', 'grad', 'money'];
const LIVE_GIFTS = ['sausage', 'box', 'beer', 'garlic'];
const LIVE_LINES = {
  '#報明牌': ['明天開盤直接噴', '我老師說這支要上千', '量縮價穩，準備發動', '主力在吃貨啦看不出來嗎', '外資今天又倒貨…', '站上月線就是多頭'],
  '#取暖': ['買在最高點的請舉手 🙋', '我已經住套房三年了', '帳面 -45%，心如止水', '今晚公園長椅還有位子嗎', '停損？那是什麼可以吃嗎', '抱著抱著就會回來的吧…'],
  '#炫耀': ['今天當沖賺一台 PS5', '對帳單貼不上來啦 反正很紅', '超跑停在大樓樓下，自己去看', '雞排我請，一人一塊', '這週 +38%，就這樣'],
  '#純喇賽': ['公園那個香腸伯又出老千', '有人要去釣蝦嗎', '外資大戶又在丟綠棒了快跑', '划酒拳輸了現在天旋地轉', '剛搶到豪宅紙箱，今晚好眠'],
};
const liveRooms = new Map(); let liveSeq = 0, liveMsgSeq = 0;
[['台積電信徒禱告會', '千金股不是夢，跌了就加碼', '#報明牌', '台積電少年'], ['長榮套牢取暖區', '買在 230 的請舉手，互相取暖', '#取暖', '套牢阿伯'],
 ['今天又賺一台超跑', '不服來辯，對帳單在這', '#炫耀', '當沖小妹'], ['收盤後公園喇賽', '聊股票以外的事，禁止報明牌', '#純喇賽', '韭菜王']]
  .forEach(([title, intro, tag, host]) => {
    const r = { id: 'r' + (++liveSeq), icon: LIVE_ICON[tag], title, intro, tag, host, hostId: null, fixed: true, members: new Set(), hist: [], last: null };
    liveRooms.set(r.id, r); livePush(r, { kind: 'system', text: `${host} 開了直播間「${title}」` }, false);
    for (let i = 0; i < 4; i++) livePush(r, liveBotMsg(r), false);
  });
function liveRoomPub(r) { return { id: r.id, icon: r.icon, title: r.title, intro: r.intro, tag: r.tag, host: r.host, count: r.members.size, last: r.last }; }
function liveList() { return [...liveRooms.values()].sort((a, b) => (b.last?.t ?? 0) - (a.last?.t ?? 0)).map(liveRoomPub); }
function livePush(r, m, broadcast = true) {
  m = { id: 'm' + (++liveMsgSeq), t: Date.now(), ...m };
  if (m.kind !== 'system' || broadcast) { r.hist.push(m); if (r.hist.length > 100) r.hist.shift(); }
  if (m.kind !== 'system') r.last = m;
  if (broadcast || m.kind === 'system') io?.emit?.('room_message', { roomId: r.id, msg: m });
  return m;
}
function liveBotMsg(r) {
  const name = pick(BOT_NAMES), x = Math.random();
  if (x < 0.15) return { kind: 'sticker', uid: 'bot:' + name, name, bot: true, sticker: pick(LIVE_STICKERS) };
  return { kind: 'text', uid: 'bot:' + name, name, bot: true, text: pick(LIVE_LINES[r.tag]) };
}
// 有人在的預設房間，NPC 偶爾講話；玩家開的房間空了 3 分鐘就收掉
setInterval(() => {
  for (const r of liveRooms.values()) {
    if (r.fixed && r.members.size && Math.random() < 0.5) livePush(r, liveBotMsg(r));
    if (!r.fixed && !r.members.size && Date.now() - r.emptyAt > 180_000) { liveRooms.delete(r.id); io.emit('room_list', liveList()); }
  }
}, 20_000);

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
