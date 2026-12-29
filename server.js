const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const W = 960, H = 540, DT = 1 / 60, WIN = 5;

// Mỗi bản đồ là danh sách bục [x, y, rộng, cao]
// [x, y, rộng, cao, 1 nếu là bẫy gai]
const MAPS = [
  // vực giữa
  [[0,510,340,30],[620,510,340,30],[420,420,120,18],[180,400,130,18],[650,400,130,18],[390,295,180,18]],
  // ba đảo
  [[0,510,220,30],[370,470,220,70],[740,510,220,30],[210,385,110,18],[640,385,110,18],[420,345,120,18]],
  // thùng chắn đạn
  [[0,510,960,30],[250,430,60,80],[650,430,60,80],[455,390,50,120],[90,390,110,18],[760,390,110,18],[300,300,110,18],[550,300,110,18]],
  // bẫy gai
  [[0,510,960,30],[290,498,110,12,1],[560,498,110,12,1],[430,420,100,18],[180,400,120,18],[660,400,120,18],[360,305,240,18]],
  // cột đá trên vực
  [[0,510,230,30],[730,510,230,30],[310,440,80,100],[570,440,80,100],[445,360,70,18],[140,390,100,18],[720,390,100,18]],
  // tường treo
  [[0,510,960,30],[465,240,30,190],[150,400,160,18],[650,400,160,18],[280,295,110,18],[570,295,110,18],[430,498,100,12,1]],
];

// Thêm thẻ mới: chỉ cần thêm một dòng [tên, mô tả, hàm đổi chỉ số]
const CARDS = [
  ['Trâu bò', '+40 máu', s => s.hp += 40],
  ['Đạn nặng', '+12 sát thương, bắn chậm hơn', s => { s.dmg += 12; s.cd *= 1.2; }],
  ['Chân gió', '+20% tốc độ', s => s.speed *= 1.2],
  ['Lò xo', '+15% lực nhảy', s => s.jump *= 1.15],
  ['Nhảy đôi', 'Thêm 1 lần nhảy trên không', s => s.jumps++],
  ['Tay nhanh', 'Bắn nhanh hơn 30%', s => s.cd *= 0.7],
  ['Đạn nảy', 'Đạn nảy thêm 2 lần', s => s.bounce += 2],
  ['Chùm đạn', '+2 viên, mỗi viên yếu hơn', s => { s.count += 2; s.dmg *= 0.6; }],
  ['Đạn to', 'Đạn to hơn, +5 sát thương', s => { s.size += 4; s.dmg += 5; }],
  ['Siêu tốc', 'Đạn bay nhanh hơn 40%', s => s.bspeed *= 1.4],
  ['Hút máu', 'Hồi 30% sát thương gây ra', s => s.steal += 0.3],
  ['Hồi phục', '+4 máu mỗi giây', s => s.regen += 4],
  ['Lướt liên tục', 'Lướt hồi nhanh hơn 35%', s => s.dashCd *= 0.65],
  ['Đạn lửng', 'Đạn không rơi', s => s.grav = 0],
  ['Đại bác', 'Sát thương x1.6, hồi đạn x1.5', s => { s.dmg *= 1.6; s.cd *= 1.5; }],
  ['Tí hon', 'Người nhỏ lại, -15 máu', s => { s.r *= 0.75; s.hp -= 15; }],
];

const base = () => ({ hp:100, dmg:18, cd:0.4, speed:260, jump:680, jumps:1, bounce:0,
  count:1, size:5, bspeed:1100, steal:0, regen:0, dashCd:1.2, grav:600, r:18 });

const rooms = new Map();
const send = (ws, m) => ws && ws.readyState === 1 && ws.send(JSON.stringify(m));
const all = (room, m) => room.p.forEach(p => p && send(p.ws, m));

function startRound(room) {
  room.map = ((room.map ?? -1) + 1 + Math.floor(Math.random() * (MAPS.length - 1))) % MAPS.length;
  room.bullets = [];
  room.phase = 'play';
  room.wait = 0.8;
  room.round = (room.round || 0) + 1;
  room.p.forEach((p, i) => Object.assign(p, { x: i ? 880 : 80, y: 470, vx: 0, vy: 0,
    health: p.s.hp, shot: 0, dash: 0, inv: 0, left: p.s.jumps, held: false }));
  all(room, { t: 'round', map: MAPS[room.map], n: room.round });
}

function newMatch(room) {
  room.p.forEach(p => { p.s = base(); p.score = 0; p.cards = []; });
  startRound(room);
}

function endRound(room, win) {
  const winner = room.p[win], loser = 1 - win;
  winner.score++;
  if (winner.score >= WIN) {
    room.phase = 'over';
    return all(room, { t: 'over', win, score: room.p.map(p => p.score) });
  }
  room.phase = 'pick';
  room.loser = loser;
  room.offer = [...CARDS.keys()].sort(() => Math.random() - 0.5).slice(0, 3);
  send(room.p[loser].ws, { t: 'pick', cards: room.offer.map(i => CARDS[i].slice(0, 2)) });
  send(winner.ws, { t: 'msg', text: 'Bạn thắng vòng này. Đối thủ đang chọn thẻ...' });
}

const hitRect = (x, y, r, [a, b, w, h]) => x + r > a && x - r < a + w && y + r > b && y - r < b + h;

function update(room) {
  if (room.phase !== 'play') return;
  if (room.wait > 0) { room.wait -= DT; return; }
  const map = MAPS[room.map];

  room.p.forEach((p, i) => {
    const s = p.s, k = p.input;
    p.shot -= DT; p.dash -= DT; p.inv -= DT;
    p.health = Math.min(s.hp, p.health + s.regen * DT);
    const dir = (k.right ? 1 : 0) - (k.left ? 1 : 0);
    if (k.dash && p.dash <= 0) { p.dash = s.dashCd; p.inv = 0.25; }
    // Vị trí do máy người chơi tính để bấm là đi ngay
    if (k.rd === room.round && Number.isFinite(k.x) && Number.isFinite(k.y)) {
      p.x = Math.max(s.r, Math.min(W - s.r, k.x));
      p.y = k.y;
    }
    if (p.y > H + 50) p.health = 0;
    for (const b of map) if (b[4] && p.inv <= 0 && hitRect(p.x, p.y, s.r, b)) p.health -= 60 * DT;

    p.angle = Math.atan2(k.my - p.y, k.mx - p.x);
    if (k.fire && p.shot <= 0) {
      p.shot = s.cd;
      for (let n = 0; n < s.count; n++) {
        const a = p.angle + (n - (s.count - 1) / 2) * 0.12;
        room.bullets.push({ o: i, x: p.x, y: p.y, vx: Math.cos(a) * s.bspeed,
          vy: Math.sin(a) * s.bspeed, r: s.size, bounce: s.bounce, life: 3 });
      }
    }
  });

  room.bullets = room.bullets.filter(b => {
    const owner = room.p[b.o], enemy = room.p[1 - b.o];
    b.life -= DT;
    b.vy += owner.s.grav * DT;
    // chia nhỏ bước để đạn nhanh không xuyên tường
    for (let n = 0; n < 3; n++) {
      const ox = b.x, oy = b.y;
      b.x += b.vx * DT / 3; b.y += b.vy * DT / 3;
      const wall = map.find(m => hitRect(b.x, b.y, b.r, m));
      if (wall) {
        if (b.bounce-- <= 0) return false;
        if (hitRect(ox, b.y, b.r, wall)) b.vy *= -1; else b.vx *= -1;
        b.x = ox; b.y = oy;
      }
      if (enemy.inv <= 0 && Math.hypot(b.x - enemy.x, b.y - enemy.y) < b.r + enemy.s.r) {
        enemy.health -= owner.s.dmg;
        owner.health = Math.min(owner.s.hp, owner.health + owner.s.dmg * owner.s.steal);
        return false;
      }
    }
    return b.life > 0 && b.x > -50 && b.x < W + 50 && b.y < H + 50;
  });

  const dead = room.p.findIndex(p => p.health <= 0);
  if (dead >= 0) endRound(room, 1 - dead);
}

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  fs.createReadStream(path.join(__dirname, 'index.html')).pipe(res);
});

new WebSocketServer({ server, maxPayload: 1024 }).on('connection', ws => {
  let room, me;
  ws.on('error', () => {});
  ws.on('message', raw => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m) return;
    if (m.t === 'join' && !room) {
      const code = String(m.room).slice(0, 12);
      const r = rooms.get(code) || { code, p: [null, null], phase: 'wait' };
      const slot = r.p.indexOf(null);
      if (slot < 0) return send(ws, { t: 'msg', text: 'Phòng đã đủ người.' });
      room = r; rooms.set(code, r);
      me = r.p[slot] = { ws, input: {} };
      send(ws, { t: 'you', id: slot });
      if (r.p[0] && r.p[1]) newMatch(r);
      else send(ws, { t: 'msg', text: 'Đang chờ bạn vào cùng mã phòng...' });
    }
    if (!me) return;
    if (m.t === 'ping') send(ws, { t: 'pong', at: m.at, v: 6 });
    if (m.t === 'input') me.input = m;
    if (m.t === 'pick' && room.phase === 'pick' && room.p[room.loser] === me) {
      const id = room.offer[m.i];
      if (id === undefined) return;
      CARDS[id][2](me.s);
      me.cards.push(CARDS[id][0]);
      startRound(room);
    }
    if (m.t === 'again' && room.phase === 'over') newMatch(room);
  });
  ws.on('close', () => {
    if (!room) return;
    room.p[room.p.indexOf(me)] = null;
    room.phase = 'wait';
    all(room, { t: 'msg', text: 'Đối thủ đã thoát. Đang chờ người mới...' });
    if (!room.p[0] && !room.p[1]) rooms.delete(room.code);
  });
});

let frame = 0;
setInterval(() => {
  frame++;
  for (const room of rooms.values()) {
    update(room);
    if (room.phase === 'play' && frame % 2 === 0) all(room, { t: 'state',
      p: room.p.map(p => ({ x: p.x, y: p.y, a: p.angle || 0, r: p.s.r, hp: p.health,
        max: p.s.hp, inv: p.inv > 0, sp: p.s.speed, jp: p.s.jump, jn: p.s.jumps, dc: p.s.dashCd, score: p.score, cards: p.cards })),
      b: room.bullets.map(b => [b.x, b.y, b.r, b.o, b.vx, b.vy]) });
  }
}, 1000 * DT);

server.listen(process.env.PORT || 3000, () => console.log('Mở http://localhost:3000'));
