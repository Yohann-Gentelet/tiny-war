export const W = 22, H = 30, COOLDOWN = 3;
export const soldier = {hp:20, attack:4, speed:2.1, range:1.05, interval:.85, cooldown:COOLDOWN};
export const archer = {hp:12, attack:3, speed:1.9, range:5, interval:1.2, cooldown:5};
export const troops = {soldier, archer};

export function create() {
  return {time:0, hp:[100,100], ready:[0,0], archerReady:[0,0], units:[], arrows:[], serial:0, winner:null};
}
export function readyAt(s, team, type) {
  return type === 'archer' ? (s.archerReady?.[team] ?? 0) : s.ready[team];
}
export function deploy(s, team, x, z, type='soldier') {
  if (!Object.hasOwn(troops,type) || s.winner!==null || ![0,1].includes(team)) return false;
  if (!Number.isFinite(x) || !Number.isFinite(z) || Math.abs(x)>W/2 || Math.abs(z)>H/2) return false;
  if ((team===0 ? z<=0 : z>=0) || s.time+1e-8<readyAt(s,team,type)) return false;
  if (Math.abs(x)<2.3 && Math.abs(z-(team===0?12:-12))<2) return false;
  const stats = troops[type];
  s.units.push({id:++s.serial, type, team, x, z, hp:stats.hp, hit:0, heading:team?0:Math.PI});
  const timers = type==='archer' ? s.archerReady : s.ready;
  timers[team] = s.time+stats.cooldown;
  return true;
}
export function step(s, dt) {
  if (s.winner!==null) return;
  s.time += dt;
  const damage = new Map(), bases = [0,0];
  function strike(target, enemy, amount) {
    if (target===null) bases[enemy] += amount;
    else damage.set(target,(damage.get(target)||0)+amount);
  }
  for (const u of s.units) {
    const stats = troops[u.type ?? 'soldier'];
    let foe=null, best=36;
    for (const v of s.units) {
      if (u.team===v.team) continue;
      const d=(u.x-v.x)**2+(u.z-v.z)**2;
      if (d<best) {best=d; foe=v;}
    }
    const enemy=1-u.team, x=foe?.x??0, z=foe?.z??(enemy===0?12:-12);
    const dx=x-u.x, dz=z-u.z, distance=Math.hypot(dx,dz);
    const reach=stats.range+(foe?0:.95);
    u.heading=Math.atan2(dx,dz);
    u.hit=Math.max(0,u.hit-dt);
    if (distance>reach+1e-7) {
      const move=Math.min(dt*stats.speed,distance-reach);
      u.x+=dx/distance*move;
      u.z+=dz/distance*move;
    } else if (u.hit===0) {
      u.hit=stats.interval;
      if (u.type==='archer') {
        s.arrows.push({id:++s.serial,team:u.team,target:foe?.id??null,x:u.x,z:u.z,toX:x,toZ:z,
          start:s.time,end:s.time+Math.max(.18,distance/14)});
      } else strike(foe?.id??null,enemy,stats.attack);
    }
  }
  s.arrows=s.arrows.filter(arrow=>{
    if (s.time<arrow.end) return true;
    strike(arrow.target,1-arrow.team,archer.attack);
    return false;
  });
  for (const u of s.units) u.hp-=damage.get(u.id)||0;
  s.units=s.units.filter(u=>u.hp>0);
  s.hp=s.hp.map((v,i)=>Math.max(0,v-bases[i]));
  if (s.hp.includes(0)) s.winner=s.hp.every(v=>v===0)?2:(s.hp[0]===0?1:0);
}
