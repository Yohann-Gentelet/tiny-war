import {drawRetreat,trialStatus} from './retreat-view.js';

// Each training launch owns its last sample. Neither a snapshot nor a team
// view can recover the observer by copying the game's fields.
const trials=new WeakMap();

// H scenes charge along +Z. Measure the original footprint even if the
// defenders scatter or die. A rider outside either wing does not count.
export function trackCharge(game,label,markers,{attackers,defenders},{soldier,cavalry}) {
  const start=game.time;
  const slots=new Map(defenders.map(u=>[u.id,{x:u.x,z:u.z}]));
  const riders=new Set(attackers.map(u=>u.id));
  const left=Math.min(...defenders.map(u=>u.x))-soldier.radius;
  const right=Math.max(...defenders.map(u=>u.x))+soldier.radius;
  const rear=Math.max(...defenders.map(u=>u.z))+soldier.radius;
  function chargeLines() {
    let through=0, displaced=0;
    for (const u of game.units) {
      if (u.hp<=0) continue;
      if (riders.has(u.id) && u.z-cavalry.radius>rear && u.x>=left && u.x<=right) through++;
      const slot=slots.get(u.id);
      if (slot && Math.hypot(u.x-slot.x,u.z-slot.z)>.30) displaced++;
    }
    return [
      'Depuis le départ · '+decimal(game.time-start)+' s',
      'Cavaliers derrière la formation · '+through+'/'+riders.size,
      'Gardes hors de leur rang · '+displaced+'/'+slots.size
    ];
  }
  trials.set(game,{label,markers,chargeLines});
}

function initialAttack({contacts,units},center) {
  const direct=contacts.find(c=>c.active && c.to===center);
  if (direct) return direct;
  const blue=new Map(units.filter(u=>u.team===0).map(u=>[u.id,u]));
  const attacks=contacts.filter(c=>c.active && blue.has(c.to));
  if (attacks.length<2) return attacks[0];

  // A flank can miss the scripted target. Prefer the middle of the struck front.
  const targets=[...new Set(attacks.map(c=>blue.get(c.to)))];
  const x=targets.reduce((sum,u)=>sum+u.x,0)/targets.length;
  const z=targets.reduce((sum,u)=>sum+u.z,0)/targets.length;
  const distance=u=>Math.hypot(u.x-x,u.z-z);
  const middle=targets.reduce((best,u)=>distance(u)<distance(best) ? u : best);
  return attacks.find(c=>c.to===middle.id);
}

export function trackPressure(game,label,version,markers,center) {
  const trial={label,version,markers,center,selected:center,history:new Map(),opponents:new Map()};
  trials.set(game,trial);
  return frame=>{
    trial.frame=frame;
    if (trial.center!==undefined) {
      const attack=initialAttack(frame,trial.center);
      if (attack) inspectPressure(game,attack.from);
    }
    if (!trial.first && frame.contacts.length) {
      trial.first=frame.units.filter(unit=>unit.rank===1);
    }
    if (frame.movements) recordMovements(trial,frame);
  };
}

// A return or advance must not erase the last retreat being compared.
const trailDuration=1.5;
function recordMovements({history,opponents},{time,contacts,movements}) {
  for (const {trail} of history.values()) {
    while (trail.length && time-trail[0].time>trailDuration) trail.shift();
  }
  for (const {from,to,active} of contacts) {
    if (active) opponents.set(from,to);
  }
  for (const move of movements) {
    const entry=history.get(move.id)??{trail:[],total:0};
    const event={...move,time};
    if (move.accepted>0) {
      entry.trail.push(event);
      if (move.kind==='retreat') {
        entry.retreat=event;
        entry.total+=move.accepted;
      }
      entry.last=event;
      entry.refusal=undefined;
    } else {
      entry.refusal=event;
    }
    history.set(move.id,entry);
  }
}

export function stopPressure(game) {
  return trials.delete(game);
}

const reasons={
  gap:'écart trop grand',angle:'orientation',terrain:'obstacle',
  role:'rôle',front:'déjà au front',axis:'hors axe'
};
const decimal=value=>value.toFixed(2).replace('.',',');
const distance=value=>value.toFixed(3).replace('.',',');
const signed=value=>(value>0 ? '+' : '')+decimal(value);
const name=unit=>(unit.team ? 'Rouge' : 'Bleu')+' n° '+unit.id;
const movements={
  retreat:{label:'Recul',color:'#ffb1ff'},
  return:{label:'Retour au poste',color:'#c7acff'},
  advance:{label:'Progression',color:'#ffe66e'}
};
const obstacles={
  terrain:'terrain impraticable',body:'place occupée',order:'ordre prioritaire',
  blocked:'déplacement bloqué à la résolution',limit:'limite de recul cumulée'
};

function movementLines(trial,unit) {
  const pair=activeContacts(trial.frame,unit.id)[0];
  const other=pair?.to===unit.id ? pair.from : pair?.to??trial.opponents.get(unit.id);
  const lines=[];
  for (const id of [unit.id,other]) {
    const entry=trial.history.get(id);
    if (!entry) continue;
    if (entry.retreat) lines.push('Recul accepté cumulé du n° '+id+' depuis le début de l’essai · '+
      distance(entry.total)+' tuile'+(entry.total>=2 ? 's' : ''));
    for (const move of new Set([entry.retreat,entry.last,entry.refusal])) {
      if (!move) continue;
      const {kind,time,requested,accepted,reason}=move;
      const detail=reason ? ' · refusé ('+(obstacles[reason]??reason)+')' : '';
      lines.push(movements[kind].label+' n° '+id+' à '+decimal(time)+' s · distance proposée '+
        distance(requested)+' · acceptée '+distance(accepted)+' tuile'+detail);
    }
  }
  return lines.length ? lines : ['Aucun mouvement collectif proposé pour la sélection.'];
}

function activeContacts(frame,id) {
  return frame.contacts.filter(c=>c.active && (c.from===id || c.to===id));
}

// Follow the supporting files behind the chosen contact. A rejected
// candidate explains the break, but cannot relay any contribution.
function supportChain(frame,id,pair) {
  const chain=new Set([id]);
  if (pair) {
    chain.add(pair.from);
    chain.add(pair.to);
  }
  for (const to of chain) {
    for (const link of frame.links) {
      if (link.to===to && !link.reason) chain.add(link.from);
    }
  }
  return frame.links.filter(link=>chain.has(link.to) || link.from===id);
}

function explain(frame,unit) {
  const rank=unit.rank ? 'rang '+unit.rank : 'hors chaîne';
  const lines=[];
  const attacks=activeContacts(frame,unit.id);
  for (const {from,to,pressure,resistance,net,sustained} of attacks) {
    lines.push('N° '+from+' → n° '+to+' · pression '+decimal(pressure)+
      ' · résistance '+decimal(resistance)+' · net '+signed(net)+' · persistance '+signed(sustained));
  }
  if (!attacks.length) {
    const touching=frame.contacts.some(c=>c.from===unit.id);
    lines.push(touching ? 'Contact sans attaque active dans les deux sens.' : 'Aucun contact direct sur ce pas.');
  }
  lines.push(name(unit)+' · '+rank+' · cap '+Math.round(unit.heading*180/Math.PI)+'° · effort '+decimal(unit.effort)+
    ' · '+(unit.intent ? 'intention offensive' : 'sans intention offensive'));
  const links=supportChain(frame,unit.id,attacks[0]);
  for (const link of links) {
    const label='Appui n° '+link.from+' → n° '+link.to;
    if (link.reason) {
      lines.push(label+' refusé · '+reasons[link.reason]);
      continue;
    }
    // At a fork the probe reports only the shared totals. Decompose
    // a file only when this soldier transmits through a single link.
    const single=frame.links.filter(l=>l.from===link.from && !l.reason).length===1;
    const relay=single && links.filter(l=>l.to===link.from && !l.reason).reduce((sum,l)=>sum+l.weight,0);
    const detail=relay ? ' (propre '+decimal(link.weight-relay)+' + relais '+decimal(relay)+')' : '';
    lines.push(label+' admis · '+decimal(link.weight)+detail);
  }
  if (!links.length) lines.push('Aucun appui sur ce pas.');
  return lines;
}

export function pressureStatus(game,showAll) {
  const trial=trials.get(game);
  if (!trial) return;
  const {label,markers,frame,version}=trial;
  if (!showAll || !markers.visible) return {label};
  if (trial.chargeLines) return {label,lines:trial.chargeLines()};
  if (version==='b') return {label,lines:[trialStatus(game,true)]};
  if (version==='a') return {label};
  if (!frame) return {label,lines:['Dans Temps, avancer de 50 ms pour relever les appuis.']};
  const {units,contacts}=frame;
  const unit=units.find(u=>u.id===trial.selected) ??
    units.find(u=>u.rank===1 && !u.team) ?? units.find(u=>u.rank===1) ?? units[0];
  trial.selected=unit?.id;
  const lines=[decimal(frame.time)+' s · '+contacts.length/2+' contact(s)'+
    (version==='c' ? ' · Aucun déplacement dû à la pression.' : '')];
  if (unit && version==='d') lines.push(...movementLines(trial,unit));
  if (unit) lines.push(...explain(frame,unit));
  else lines.push('Aucun fantassin à examiner.');
  return {label,lines,selected:trial.selected,choices:units.map(u=>[u.id,name(u)])};
}

export function inspectPressure(game,id) {
  const trial=trials.get(game);
  if (trial) {
    trial.center=undefined;
    trial.selected=id;
  }
}

export function pressureVisible(game) {
  const trial=trials.get(game);
  return trial && trial.markers.visible && !trial.chargeLines && trial.version!=='a';
}

export function comparingPressure(game) {
  return trials.has(game);
}

export function drawPressure(context,view,game,scale,stroke) {
  const trial=trials.get(game);
  if (!trial?.markers.visible) return;
  if (trial.version==='b') {
    if (trial.markers.movements) drawRetreat(context,view,game,scale,stroke);
    return;
  }
  const {frame,markers,selected,first}=trial;
  if (!frame) return;
  const points=new Map();
  const poses=new Map(frame.movements?.filter(move=>move.accepted>0).map(move=>[move.id,move]));
  for (const unit of frame.units) {
    const pose=poses.get(unit.id);
    const point=view.project(pose?.toX??unit.x,pose?.toZ??unit.z);
    if (point) points.set(unit.id,point);
  }
  context.save();
  context.setTransform(scale,0,0,scale,0,0);
  function circle({x,y},radius,color) {
    context.beginPath();
    context.arc(x,y,radius,0,Math.PI*2);
    stroke(context,scale,color);
  }
  function line(a,b,color,dashed=false) {
    if (!a || !b) return;
    context.setLineDash(dashed ? [4,4] : []);
    context.beginPath();
    context.moveTo(a.x,a.y);
    context.lineTo(b.x,b.y);
    stroke(context,scale,color);
    context.setLineDash([]);
  }
  if (markers.front) {
    for (const unit of first??[]) {
      const point=view.project(unit.x,unit.z);
      if (point) circle(point,6.5,'#f1ce78');
    }
    for (const unit of frame.units) {
      const point=points.get(unit.id);
      if (point && unit.rank===1) circle(point,4.5,'#fff');
    }
  }
  if (markers.contacts) {
    for (const {from,to} of frame.contacts) {
      if (from<to) line(points.get(from),points.get(to),'#ffa45e');
    }
  }
  const pair=activeContacts(frame,selected)[0];
  const neighbors=new Set([selected]);
  if (markers.support) {
    for (const {from,to,reason} of supportChain(frame,selected,pair)) {
      neighbors.add(from);
      neighbors.add(to);
      line(points.get(from),points.get(to),reason ? '#ff8d97' : '#82ffac',Boolean(reason));
      const source=points.get(from);
      if (source && !reason) circle(source,2.5,'#82ffac');
    }
  }
  for (const {from,to} of frame.contacts) {
    if (from===selected || to===selected) {
      neighbors.add(from);
      neighbors.add(to);
    }
  }
  context.font='bold 11px system-ui';
  context.textAlign='center';
  context.textBaseline='middle';
  for (const unit of frame.units) {
    const p=points.get(unit.id);
    if (!p || !neighbors.has(unit.id)) continue;
    if (markers.heading) {
      // Keep the heading alongside the file so it cannot cover the link.
      const dx=Math.sin(unit.heading), dz=Math.cos(unit.heading);
      const pose=poses.get(unit.id);
      const x=(pose?.toX??unit.x)+dz*.28, z=(pose?.toZ??unit.z)-dx*.28;
      const base=view.project(x,z);
      const tip=view.project(x+dx*.38,z+dz*.38);
      line(base,tip,'#80eeff');
      if (tip) circle(tip,1.5,'#80eeff');
    }
    if (unit.id===selected) circle(p,3,'#fff2bb');
  }
  // Only one directed effort is enlarged. Project both ends so the arrows
  // keep their bearing even when the observer switches sides.
  if (markers.forces && pair) {
    const a=points.get(pair.from), b=points.get(pair.to);
    if (a && b) drawEffort(context,scale,pair,a,b,line);
  }
  if (markers.movements) {
    // Batch the strokes per soldier and colour. Each resolved step has
    // its own start, even after an absence or an ordinary move.
    for (const {trail} of trial.history.values()) {
      if (!trail.length) continue;
      let kind,tip;
      for (const move of trail) {
        const from=view.project(move.x,move.z), to=view.project(move.toX,move.toZ);
        if (!from || !to) continue;
        if (kind!==move.kind) {
          if (kind) stroke(context,scale,movements[kind].color);
          kind=move.kind;
          context.beginPath();
        }
        context.moveTo(from.x,from.y);
        context.lineTo(to.x,to.y);
        tip=to;
      }
      if (tip) {
        const {color}=movements[kind];
        stroke(context,scale,color);
        circle(tip,2.5,color);
      }
    }
  }
  context.restore();
}

function drawEffort(context,scale,pair,a,b,line) {
  const width=context.canvas.width/scale, height=context.canvas.height/scale;
  const mid={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
  const right=mid.x+214<width;
  const left=right ? mid.x+54 : mid.x-210;
  const top=Math.max(4,Math.min(height-72,mid.y-94));
  line(mid,{x:right ? left : left+156,y:top+34},'#fff2bb');
  context.fillStyle='#17221f';
  context.fillRect(left,top,156,68);
  context.textAlign='left';
  const angle=Math.atan2(b.y-a.y,b.x-a.x);
  function effort(y,direction,color,label,value) {
    const x=left+18, dx=Math.cos(direction), dy=Math.sin(direction);
    context.fillStyle=color;
    context.fillText(label+' '+decimal(value),left+37,y);
    if (!value) return;
    const tip={x:x+11*dx,y:y+11*dy};
    line({x:x-11*dx,y:y-11*dy},tip,color);
    for (const turn of [direction-.55,direction+.55]) {
      line(tip,{x:tip.x-7*Math.cos(turn),y:tip.y-7*Math.sin(turn)},color);
    }
  }
  context.fillStyle='#fff2bb';
  context.fillText('N° '+pair.from+' → n° '+pair.to,left+8,top+10);
  effort(top+30,angle,'#ff9797','Pression',pair.pressure);
  effort(top+54,angle+Math.PI,'#8fcbff','Résistance',pair.resistance);
}
