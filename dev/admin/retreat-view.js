// Only the solo host retains the last accepted step. A team view (including
// its hidden units) is never associated with a trial.
const trials=new WeakMap();

export function trackTrial(game,label,enabled) {
  const trial={label:(enabled ? '7B' : '7A')+' · '+label,enabled,count:0};
  trials.set(game,trial);
  return event=>{
    trial.count++;
    trial.last=event;
  };
}

export function stopTrial(game) {
  return trials.delete(game);
}

export function trialStatus(game,details) {
  const trial=trials.get(game);
  if (!trial) return '';
  if (!trial.enabled || !details) return trial.label;
  const {count,last}=trial;
  if (!last) return trial.label+' · Aucun recul';
  const decimal=value=>value.toFixed(2).replace('.',',');
  const distance=decimal(Math.hypot(last.toX-last.x,last.toZ-last.z));
  return trial.label+' · '+count+' recul'+(count>1 ? 's' : '')+
    ' · Dernier à '+decimal(last.time)+' s · '+(last.team ? 'Rouge' : 'Bleu')+' n° '+last.id+
    ' · '+last.enemies+' adversaires · '+last.supports+' appui'+(last.supports>1 ? 's' : '')+
    ' · '+distance+' tuile';
}

export function drawRetreat(context,view,game,scale,stroke) {
  const last=trials.get(game)?.last;
  if (!last || game.time-last.time>1.5) return;
  const from=view.project(last.x,last.z), to=view.project(last.toX,last.toZ);
  if (!from || !to) return;
  const angle=Math.atan2(to.y-from.y,to.x-from.x);
  const color='#ffb1ff';
  context.save();
  context.setTransform(scale,0,0,scale,0,0);
  context.beginPath();
  context.arc(from.x,from.y,2,0,2*Math.PI);
  context.moveTo(from.x,from.y);
  context.lineTo(to.x,to.y);
  stroke(context,scale,color);

  // The actual displacement is only a few pixels even at maximum zoom.
  // Give its direction a separate key so the ground trace stays to scale.
  const sign=to.x+126<context.canvas.width/scale ? 1 : -1;
  const left=to.x+(sign===1 ? 34 : -116), top=to.y-14;
  context.beginPath();
  context.moveTo(to.x,to.y);
  context.lineTo(to.x+sign*34,to.y);
  stroke(context,scale,color);
  context.fillStyle='#17221f';
  context.fillRect(left,top,82,28);
  context.fillStyle=color;
  context.font='bold 13px system-ui';
  context.textBaseline='middle';
  context.fillText('Recul',left+32,to.y,46);
  const x=left+16, y=to.y;
  const dx=8*Math.cos(angle), dy=8*Math.sin(angle);
  context.beginPath();
  context.moveTo(x-dx,y-dy);
  context.lineTo(x+dx,y+dy);
  for (const a of [angle-.6,angle+.6]) {
    context.moveTo(x+dx,y+dy);
    context.lineTo(x+dx-6*Math.cos(a),y+dy-6*Math.sin(a));
  }
  stroke(context,scale,color);
  context.restore();
}
