export const W=22,H=30,COOLDOWN=3;
export const soldier={hp:20,attack:4,speed:2.1,range:1.05,interval:.85};
export function create(){return {time:0,hp:[100,100],ready:[0,0],units:[],serial:0,winner:null};}
export function deploy(s,team,x,z){
 if(s.winner!==null||![0,1].includes(team)||!Number.isFinite(x)||!Number.isFinite(z)||Math.abs(x)>W/2||Math.abs(z)>H/2||(team===0?z<=0:z>=0)||s.time+1e-8<s.ready[team])return false;
 if(Math.abs(x)<2.3&&Math.abs(z-(team===0?12:-12))<2)return false;
 s.units.push({id:++s.serial,team,x,z,hp:soldier.hp,hit:0,heading:team?0:Math.PI});s.ready[team]=s.time+COOLDOWN;return true;
}
export function step(s,dt){
 if(s.winner!==null)return;s.time+=dt;
 const damage=new Map(),bases=[0,0];
 for(const u of s.units){
 let foe=null,best=36;
 for(const v of s.units){if(u.team===v.team)continue;const d=(u.x-v.x)**2+(u.z-v.z)**2;if(d<best){best=d;foe=v;}}
 const enemy=1-u.team,dx=(foe?.x??0)-u.x,dz=(foe?.z??(enemy===0?12:-12))-u.z,d=Math.hypot(dx,dz),reach=foe?soldier.range:2;
 u.heading=Math.atan2(dx,dz);u.hit=Math.max(0,u.hit-dt);
 if(d>reach){const move=Math.min(dt*soldier.speed,d-reach);u.x+=dx/d*move;u.z+=dz/d*move;}
 else if(u.hit===0){u.hit=soldier.interval;if(foe)damage.set(foe.id,(damage.get(foe.id)||0)+soldier.attack);else bases[enemy]+=soldier.attack;}
 }
 for(const u of s.units)u.hp-=damage.get(u.id)||0;s.units=s.units.filter(u=>u.hp>0);
 s.hp=s.hp.map((v,i)=>Math.max(0,v-bases[i]));if(s.hp.includes(0))s.winner=s.hp.every(v=>v===0)?2:(s.hp[0]===0?1:0);
}
