const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const W = 1280, H = 720, DT = 1 / 60, WIN = 5;

// Mỗi bản đồ là danh sách bục [x, y, rộng, cao]
// s: bục [x, y, rộng, cao, 1 nếu là gai]; o: ['c', x, y] thùng đẩy, ['r', xTreo, yTreo, dàiDây] thùng treo
const saw = (x, y, r) => [x - r, y - r, r * 2, r * 2, 2];
const MAPS = [
  { s: [[0,670,240,80],[1040,670,240,80],[340,590,100,100],[840,590,100,100],[540,500,200,50],[90,480,130,30],[1060,480,130,30],[620,230,40,130],saw(640,660,55)],
    o: [['r',390,120,270],['r',890,120,270]] },
  { s: [[0,670,200,60],[1080,670,200,60],[270,580,140,140],[870,580,140,140],[490,480,60,240],[730,480,60,240],[580,380,120,40],saw(640,630,55)],
    o: [['c',310,510],['c',910,510]] },
  { s: [[0,670,260,50],[1020,670,260,50],[330,570,90,90],[860,570,90,90],[500,620,280,60],[540,480,200,40],[180,460,70,70],[1030,460,70,70],saw(640,250,65)],
    o: [['c',545,560],['c',675,560]] },
  { s: [[0,670,300,60],[980,670,300,60],[390,600,70,200],[820,600,70,200],[540,540,200,200],[240,500,110,30],[930,500,110,30],[450,410,100,30],[730,410,100,30],saw(345,700,40),saw(935,700,40)],
    o: [['r',640,60,270]] },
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

const base = () => ({ hp:100, dmg:18, cd:0.4, speed:260, jump:660, jumps:1, bounce:0,
  count:1, size:5, bspeed:1100, steal:0, regen:0, dashCd:1.2, grav:600, r:18 });

const rooms = new Map();
const send = (ws, m) => ws && ws.readyState === 1 && ws.send(JSON.stringify(m));
const all = (room, m) => room.p.forEach(p => p && send(p.ws, m));

function startRound(room) {
  room.map = ((room.map ?? -1) + 1 + Math.floor(Math.random() * (MAPS.length - 1))) % MAPS.length;
  room.bullets = [];
  room.objs = MAPS[room.map].o.map(([k, x, y, len]) => k === 'c'
    ? { x, y, w: 60, h: 60, vx: 0, vy: 0 }
    : { ax: x, ay: y, len, q: 0, spin: 0, w: 80, h: 50, x: x - 40, y: y + len - 25 });
  room.phase = 'play';
  room.wait = 0.8;
  room.round = (room.round || 0) + 1;
  room.p.forEach((p, i) => Object.assign(p, { x: i ? 1200 : 80, y: 650, vx: 0, vy: 0,
    health: p.s.hp, shot: 0, dash: 0, inv: 0, left: p.s.jumps, held: false }));
  all(room, { t: 'round', map: MAPS[room.map].s, n: room.round });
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
  const map = MAPS[room.map].s;

  room.objs.forEach(o => {
    const push = room.p.reduce((sum, p) => {
      const r = p.s.r + 10, k = p.input;
      if (!hitRect(p.x, p.y, r, [o.x, o.y, o.w, o.h]) || p.y < o.y) return sum;
      return sum + (k.right && p.x < o.x + o.w / 2 ? 1 : 0) - (k.left && p.x > o.x + o.w / 2 ? 1 : 0);
    }, 0);
    if (o.len) {
      // chạm là văng ngay
      for (const p of room.p)
        if (Math.abs(o.spin) < 0.8 && hitRect(p.x, p.y, p.s.r + 10, [o.x, o.y, o.w, o.h]))
          o.spin = p.x < o.x + o.w / 2 ? 1.6 : -1.6;
      o.spin -= 1500 / o.len * Math.sin(o.q) * DT;
      o.spin *= 0.995;
      o.q = Math.max(-1.3, Math.min(1.3, o.q + o.spin * DT));
      o.x = o.ax + Math.sin(o.q) * o.len - o.w / 2;
      o.y = o.ay + Math.cos(o.q) * o.len - o.h / 2;
      return;
    }
    if (push) o.vx = push * 270;
    o.vx *= 0.97; o.vy += 1500 * DT;
    const hit = b => !b[4] && o.x < b[0] + b[2] && o.x + o.w > b[0] && o.y < b[1] + b[3] && o.y + o.h > b[1];
    const ox = o.x;
    const solids = map.concat(room.objs.filter(x => x !== o).map(x => [x.x, x.y, x.w, x.h]));
    o.x = Math.max(0, Math.min(W - o.w, o.x + o.vx * DT));
    if (solids.some(hit)) { o.x = ox; o.vx = 0; }
    o.y += o.vy * DT;
    const floor = solids.find(hit);
    if (floor) { o.y = o.vy > 0 ? floor[1] - o.h : floor[1] + floor[3]; o.vy = 0; }
  });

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
    if (p.y > H) p.health = 0;
    for (const b of map) if (b[4] === 2 && p.inv <= 0 && Math.hypot(p.x - b[0] - b[2] / 2, p.y - b[1] - b[3] / 2) < s.r + b[2] / 2)
      p.health -= 120 * DT;

    p.angle = Math.atan2(k.my - p.y, k.mx - p.x);
    if (k.fire && p.shot <= 0) {
      p.shot = s.cd;
      for (let n = 0; n < s.count; n++) {
        const a = p.angle + (n - (s.count - 1) / 2) * 0.12;
        room.bullets.push({ id: room.next = (room.next || 0) + 1, o: i, x: p.x, y: p.y, vx: Math.cos(a) * s.bspeed,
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
      const obj = room.objs.find(o => hitRect(b.x, b.y, b.r, [o.x, o.y, o.w, o.h]));
      if (obj) {
        if (obj.len) obj.spin += b.vx * owner.s.dmg * 0.00006;
        else { obj.vx += b.vx * owner.s.dmg * 0.025; obj.vy -= 60; }
        return false;
      }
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
    if (m.t === 'ping') send(ws, { t: 'pong', at: m.at, v: 11 });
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
      b: room.bullets.map(b => [b.x, b.y, b.r, b.o, b.vx, b.vy, b.id]),
      o: room.objs.map(o => [o.x, o.y, o.w, o.h, o.ax, o.ay]) });
  }
}, 1000 * DT);

server.listen(process.env.PORT || 3000, () => console.log('Mở http://localhost:3000'));
