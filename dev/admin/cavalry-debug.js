import {setCavalryObserver} from '../../dist/game.js';
import {isMounted} from '../../dist/troop-types.js';

export const cavalryIndicators=[
  ['trail','Historique des trajectoires','#49e9ff'],
  ['target','Conduite sur un pas','#f9d66b'],
  ['velocity','Vitesse motrice','#9afa91'],
  ['turn','Rayons de braquage','#fb93ef'],
  ['charge','États de charge','#ffad72']
];

const phases={preparing:'Préparation',accelerating:'Accélération',charging:'Charge',melee:'Mêlée',recovering:'Récupération'};
let visible=false, enabled={}, match, samples=new WeakMap(), intents=new WeakMap();

export function cavalryDebugVisible() {
  return visible;
}

export function setCavalryDebug(indicators) {
  if (indicators.trail!==enabled.trail || !visible) samples=new WeakMap();
  enabled=indicators;
  visible=cavalryIndicators.some(([id])=>enabled[id]);
  const telemetry=enabled.trail || enabled.target || enabled.velocity || enabled.turn;
  if (!telemetry) {
    match=undefined;
    samples=new WeakMap();
    intents=new WeakMap();
  }
  setCavalryObserver(telemetry ? observer : undefined);
}

const observer={
  steering(unit,goal) {
    if (!enabled.target && !enabled.turn) return;
    const data={};
    if (enabled.target && goal.localStep>0) data.guide={
      x:unit.x,z:unit.z,dx:Math.sin(goal.bearing)*goal.localStep,dz:Math.cos(goal.bearing)*goal.localStep
    };
    intents.set(unit,data);
    if (enabled.turn) return (x,z,heading,radius,sign)=>{
      data.turn={x,z,heading,radius,sign};
    };
  },
  sample(game,speeds,moves) {
    if (match!==game) {
      match=game;
      samples=new WeakMap();
    }
    for (const unit of game.units) {
      if (!isMounted(unit.type)) continue;
      let sample=samples.get(unit);
      if (!sample) samples.set(unit,sample={trail:[],last:-Infinity});
      const intent=intents.get(unit);
      intents.delete(unit);
      const move=moves.get(unit);
      sample.guide=intent?.guide;
      sample.turn=move?.retainedTravel>0 ? intent?.turn : undefined;
      if (enabled.velocity) {
        sample.speed=move?.accepted ? speeds.get(unit)??0 : 0;
        if (sample.speed) sample.bearing=unit.heading;
      }
      if (enabled.trail && game.time-sample.last>=.15) {
        sample.trail.push({x:unit.x,z:unit.z,time:game.time});
        sample.last=game.time;
        if (sample.trail.length>64) sample.trail.shift();
        while (game.time-sample.trail[0].time>10) sample.trail.shift();
      }
    }
  }
};

function line(context,x,z,endX,endZ) {
  context.moveTo(x,z);
  context.lineTo(endX,endZ);
}

function indicator(context,id,unit,sample) {
  const {x,z}=unit;
  if (id==='trail') {
    const [first,...rest]=sample.trail;
    if (!first) return;
    context.moveTo(first.x,first.z);
    for (const point of rest) context.lineTo(point.x,point.z);
    context.lineTo(x,z);
  }
  if (id==='target' && sample.guide) {
    const guide=sample.guide, gx=guide.x+guide.dx, gz=guide.z+guide.dz;
    line(context,guide.x,guide.z,gx,gz);
    line(context,gx-.5,gz,gx+.5,gz);
    line(context,gx,gz-.5,gx,gz+.5);
  }
  if (id==='velocity' && sample.speed>0) {
    const heading=sample.bearing;
    const tipX=x+Math.sin(heading)*sample.speed, tipZ=z+Math.cos(heading)*sample.speed;
    line(context,x,z,tipX,tipZ);
    for (const angle of [heading-.5,heading+.5]) {
      const head=Math.min(.65,sample.speed/3);
      line(context,tipX,tipZ,tipX-Math.sin(angle)*head,tipZ-Math.cos(angle)*head);
    }
  }
  if (id==='turn' && sample.turn?.radius>0 && sample.turn.sign) {
    const {x,z,heading,radius,sign}=sample.turn;
    const cx=x+Math.cos(heading)*radius*sign, cz=z-Math.sin(heading)*radius*sign;
    context.moveTo(cx+radius,cz);
    context.arc(cx,cz,radius,0,2*Math.PI);
  }
}

export function drawCavalryDebug(context,view,game,scale,stroke) {
  if (match===game) for (const [id,,color] of cavalryIndicators) {
    if (!enabled[id] || id==='charge') continue;
    context.beginPath();
    for (const unit of game.units) {
      const sample=samples.get(unit);
      if (sample) indicator(context,id,unit,sample);
    }
    stroke(context,scale,color);
  }
  if (!enabled.charge) return;
  context.save();
  context.setTransform(scale,0,0,scale,0,0);
  context.font='bold 12px system-ui';
  context.textAlign='center';
  context.strokeStyle='#17221f';
  context.lineWidth=3;
  context.fillStyle='#ffad72';
  for (const squad of game.squads) {
    if (!isMounted(squad.type)) continue;
    const point=view.project(squad.x,squad.z,2);
    if (!point) continue;
    const label=phases[squad.chargePhase]??'Hors charge';
    context.strokeText(label,point.x,point.y);
    context.fillText(label,point.x,point.y);
  }
  context.restore();
}
