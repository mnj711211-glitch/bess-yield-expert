/**
 * 模擬一個線上玩家，用來測多人同步：
 *   node fake-player.js [伺服器網址] [暱稱]
 * 它會走進廣場、說話、到競技場揮拳、去長椅躺一下，然後重複。
 */
const { io } = require('socket.io-client');
const url = process.argv[2] || 'http://localhost:3020';
const name = process.argv[3] || '測試股民';
const sock = io(url, { transports: ['websocket'] });
const wait = ms => new Promise(r => setTimeout(r, ms));
const me = { x: 4, y: 0, z: 10, yaw: Math.PI };
const move = () => sock.emit('move', me);

sock.on('connect', () => {
  sock.emit('join', { name, shirt: 0x1e88e5, hat: 'leek' }, async res => {
    if (!res.ok) { console.log('加入失敗', res); process.exit(1); }
    console.log('已加入，id =', res.id, '線上', res.players.length, '人，行情', res.stocks.src, res.stocks.time);
    const timer = setInterval(move, 100);
    for (;;) {
      for (let i = 0; i < 30; i++) { me.x = 4 + Math.sin(i / 5) * 3; me.yaw = Math.cos(i / 5) > 0 ? Math.PI / 2 : -Math.PI / 2; await wait(100); }
      sock.emit('chat', { text: '我是測試股民，2330 今天怎樣？' });
      await wait(2500);
      Object.assign(me, { x: 34, y: 0.45, z: -17, yaw: Math.PI }); await wait(800);
      for (let i = 0; i < 4; i++) { sock.emit('punch'); await wait(600); }
      Object.assign(me, { x: 30, y: 0, z: 5.5 }); await wait(300);
      await new Promise(r => sock.emit('start_sleep', { bench: 0, gear: 'box' }, x => { console.log('搶長椅', x.ok ? '成功' : '失敗'); r(); }));
      await wait(4000);
      await new Promise(r => sock.emit('wake_up', {}, x => { console.log('睡醒，津貼', x.coins); r(); }));
      Object.assign(me, { x: 4, y: 0, z: 10 });
      await wait(1500);
    }
  });
});
sock.on('chat', m => console.log(m.sys ? `[系統] ${m.text}` : `${m.name}：${m.text}`));
sock.on('disconnect', () => console.log('斷線'));
