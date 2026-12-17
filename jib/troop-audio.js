import {clipBuffer,combatSound,loadRecordings} from './combat-sounds.js?v=village-steps1';
import {isSoldier} from './soldier-signals.js?v=horse-archer1';
import {stonePosition} from './catapult.js?v=catapult3';
import {isSiege} from './siege.js?v=battering-ram1';
import {isMounted} from './troop-types.js?v=horse-archer1';
import {footstepSound} from './footstep-sounds.js?v=field1';

const groundSoundRange=48;
const levels={
  marchHorn:.132, attackHorn:.135, drum:.127, drumAccent:.194,
  steel:.20, shield:.21, heavy:.26, bow:.18, flight:.10, arrow:.14, deflect:.16,
  wheels:.124, strain:.21, sling:.29, rush:.135, groundHit:.40,
  fight:.15, cry:.102, effort:.122, riders:.17,
  earth:.081, grass:.069, gravel:.078, snow:.072, mud:.084, water:.10,
  hoof:.135, pair:.13, splash:.14, villageStep:.048
};
const march=[[0,false]];
const footStride=.9;
// Arbeau's French march spans two steps. The fifth stroke uses both sticks.
const cadence=[1,.64,.76,.64,1,0,0,0];
const trot=[[0,true],[.5,true]];
const canter=[[0,false],[.25,true],[.5,false]];

export function createTroopAudio(context,channels,bank) {
  const footing=new Map(), stepVoices=new Set(), combatVoices=new Set(), ambience=new Set();
  const buffers=new Map(), lastTake=new Map();
  const rolling=new Map(), siegeVoices=new Set();
  const music=new Set();
  const movingSquads=new Set();
  let horn, drumDistance=0, beat=0;
  let time, seed, sampleNumber=0, lastBlow;
  let nextFight=0, nextCry=0, nextEffort=0, nextRiders=0;
  if (!bank) loadRecordings().then(recordings=>{bank=recordings;})
    .catch(error=>console.warn('Battlefield audio unavailable',error));

  function play({sound,gain,pan,delay,step,x,z,stone,id},voices,scale=1) {
    const takes=bank[sound], last=step ? step.lastVariant : lastTake.get(sound);
    let variant;
    if (voices===music) variant=((last??-1)+1)%takes.length;
    else {
      const exclude=last!==undefined && last<takes.length;
      variant=Math.floor(Math.random()*(exclude ? takes.length-1 : takes.length));
      if (exclude && variant>=last) variant++;
    }
    if (step) step.lastVariant=variant;
    else lastTake.set(sound,variant);
    const pcm=takes[variant];
    if (!buffers.has(pcm)) buffers.set(pcm,clipBuffer(context,pcm));
    const source=context.createBufferSource(), level=context.createGain();
    const stereo=context.createStereoPanner?.();
    source.buffer=buffers.get(pcm);
    if (stone) source.playbackRate.value=source.buffer.duration/stone.duration;
    else if (source.playbackRate && voices!==ambience && voices!==music) source.playbackRate.value=.94+Math.random()*.12;
    if (sound==='wheels') source.loop=true;
    level.gain.value=gain*scale;
    source.connect(level);
    const movement=voices===stepVoices || sound==='wheels' || sound==='riders'
      || (voices===music && sound!=='attackHorn');
    const destination=movement ? channels.movement : channels.combat;
    if (stereo) {
      stereo.pan.value=pan;
      level.connect(stereo).connect(destination);
    } else level.connect(destination);
    const voice={source,level,stereo,sound,x,z,stone,scale};
    voices.add(voice);
    source.onended=()=>{
      voices.delete(voice);
      if (sound==='wheels' && rolling.get(id)===voice) rolling.delete(id);
      source.disconnect();
      level.disconnect();
      stereo?.disconnect();
    };
    source.start(context.currentTime+delay);
    return voice;
  }

  function playClosest(cues,voices,voiceLimit,sampleLimit) {
    const count=Math.min(cues.length,sampleLimit,voiceLimit-voices.size);
    if (count<=0) return;
    if (count<cues.length) cues.sort((a,b)=>b.gain-a.gain);
    for (let index=0;index<count;index++) {
      const cue=cues[index];
      if (voices===combatVoices) cue.delay+=index*(.012+Math.random()*.012);
      play(cue,voices,1/Math.sqrt(1+.36*(count-1)+.09*voices.size));
    }
  }

  function reset() {
    horn=undefined;
    drumDistance=beat=0;
    time=seed=lastBlow=undefined;
    nextFight=nextCry=nextEffort=nextRiders=0;
    footing.clear();
    movingSquads.clear();
    rolling.clear();
    for (const voices of [stepVoices,combatVoices,ambience,siegeVoices,music]) {
      for (const {source} of voices) source.stop();
      voices.clear();
    }
  }

  return {
    isSquadMoving:id=>movingSquads.has(id),
    orderSignal(sound) {
      if (!bank || (sound!=='marchHorn' && sound!=='attackHorn')) return;
      const now=context.currentTime;
      if (music.has(horn)) {
        if (horn.sound===sound && now-horn.started<.45) return;
        horn.level.gain.setTargetAtTime(0,now,.018);
        horn.source.stop(now+.08);
      }
      horn=play({sound,gain:levels[sound],pan:0,delay:0},music);
      horn.started=now;
    },
    update(state,listener,zoom,panAt,surfaceAt,village=false) {
      if (!bank) return;
      if (state.time===time && state.map?.seed===seed) return;
      const elapsed=state.time-time;
      const rate=state.devTimeScale||1;
      const combatAfter=state.map?.seed===seed && elapsed>0 ? Math.max(time,state.time-.22*Math.max(1,rate)) : state.time;
      if (state.map?.seed!==seed || !(elapsed>0 && elapsed<=.35*Math.max(1,rate))) reset();
      time=state.time;
      seed=state.map?.seed;
      sampleNumber++;

      // Troop positions are in the rotated arena. Transform the camera focus once per sample.
      const angle=state.map?.angle??0, cosine=Math.cos(angle), sine=Math.sin(angle);
      const focusX=listener.x*cosine-listener.z*sine, focusZ=listener.z*cosine+listener.x*sine;
      const heightSq=(32/zoom)**2, rangeSq=groundSoundRange**2;
      function cueAt(sound,dx,dz,delay=0) {
        const distanceSq=dx*dx+dz*dz+heightSq;
        const closeness=1-distanceSq/rangeSq;
        if (closeness<=0) return;
        const gain=levels[sound]*closeness**2;
        if (!(gain>=.003)) return;
        const pan=panAt(dx*cosine+dz*sine,Math.sqrt(distanceSq));
        return {sound,gain,pan,delay,x:dx+focusX,z:dz+focusZ};
      }
      // Longer recordings follow the camera for their entire duration.
      for (const voices of [ambience,siegeVoices]) for (const voice of voices) {
        const {sound,level,stereo,stone}=voice;
        if (sound==='wheels') continue;
        if (stone && time>=stone.end) {
          voice.source.stop();
          continue;
        }
        const {x,z}=stone ? stonePosition(stone,time) : voice;
        const cue=cueAt(sound,x-focusX,z-focusZ);
        level.gain.setTargetAtTime(cue ? cue.gain*voice.scale : 0,context.currentTime,.08);
        if (stereo && cue) stereo.pan.setTargetAtTime(cue.pan,context.currentTime,.08);
      }
      const contacts=[], siege=[], wheels=[];
      for (const stone of state.stones??[]) {
        const start=stone.start+.12;
        if (start<=combatAfter || start>time || stone.end-time<.08) continue;
        const {x,z}=stonePosition(stone,time);
        const cue=cueAt('rush',x-focusX,z-focusZ);
        if (cue) siege.push({...cue,stone:{...stone,duration:(stone.end-time)/rate}});
      }
      let clash;
      for (const arrow of state.arrows??[]) {
        // Troop arrows carry a source ID. Castle arrows have no archer.
        if (arrow.source===undefined || arrow.end<=state.time) continue;
        const progress=.4;
        const flyby=arrow.start+(arrow.end-arrow.start)*progress;
        if (flyby<=combatAfter || flyby>state.time) continue;
        const x=arrow.x+(arrow.toX-arrow.x)*progress, z=arrow.z+(arrow.toZ-arrow.z)*progress;
        const cue=cueAt('flight',x-focusX,z-focusZ);
        if (cue) contacts.push(cue);
      }
      for (const batch of state.combatSounds??[]) {
        if (batch.time<=combatAfter || batch.time>state.time) continue;
        for (const event of batch.events) {
          const sound=combatSound(event);
          const cue=sound && cueAt(sound,event.x-focusX,event.z-focusZ);
          if (!cue) continue;
          if (sound==='sling' || sound==='groundHit') siege.push(cue);
          else contacts.push(cue);
          if (event.kind==='melee' || event.kind==='mounted') {
            if (lastBlow && time-lastBlow.time<1.6 && Math.hypot(event.x-lastBlow.x,event.z-lastBlow.z)<9) {
              clash=event;
            }
            lastBlow={time,x:event.x,z:event.z};
          }
        }
      }
      playClosest(contacts,combatVoices,14,6);

      // Nearby, repeated blows open a short scene. No permanent crowd loop.
      function scene(sound,position,delay=0) {
        const cue=cueAt(sound,position.x-focusX,position.z-focusZ,delay);
        if (cue) play(cue,ambience);
      }
      const now=context.currentTime;
      if (clash) {
        if (now>=nextFight) {
          scene('fight',clash);
          nextFight=now+2.8;
        }
        if (now>=nextCry) {
          scene('cry',clash,.09);
          nextCry=now+8+Math.random()*6;
          nextEffort=now+2.6;
        } else if (now>=nextEffort) {
          scene('effort',clash,.05);
          nextEffort=now+1.3+Math.random()*1.7;
        }
      }
      const steps=[];
      const groups=new Map(), ranks=new Map();
      let nearest;
      for (const unit of state.units) {
        if (unit.hp<=0) continue;
        const dx=unit.x-focusX, dz=unit.z-focusZ, groundDistanceSq=dx*dx+dz*dz;
        // Orders may address soldiers beyond the audible range of their steps.
        if (groundDistanceSq>=rangeSq && !isSoldier(unit)) continue;
        if (unit.siegeAt>combatAfter && unit.siegeAt<=time) {
          const cue=cueAt('strain',dx,dz);
          if (cue) siege.push(cue);
        }
        const mounted=isMounted(unit.type);
        const stride=mounted ? 2 : footStride;
        const previous=footing.get(unit.id);
        if (!previous) {
          const phase=(Math.imul(unit.id,0x9e3779b1)>>>0)/2**32;
          footing.set(unit.id,{x:unit.x,z:unit.z,phase:phase*stride,sample:sampleNumber});
          continue;
        }
        const moveX=unit.x-previous.x, moveZ=unit.z-previous.z;
        const travel=Math.hypot(moveX,moveZ);
        previous.x=unit.x;
        previous.z=unit.z;
        previous.sample=sampleNumber;
        if (travel>6.5*elapsed+.2) continue;
        // Net translation cancels opposed steps during a turn or a reshuffle.
        if (isSoldier(unit)) {
          let rank=ranks.get(unit.squad);
          if (!rank) ranks.set(unit.squad,rank={dx:0,dz:0,x:0,z:0,count:0});
          rank.dx+=moveX;
          rank.dz+=moveZ;
          rank.x+=dx;
          rank.z+=dz;
          rank.count++;
        }
        if (groundDistanceSq>=rangeSq || travel<=.28*elapsed) continue;
        const speed=travel/elapsed;
        if (isSiege(unit.type)) {
          const cue=cueAt('wheels',dx,dz);
          if (cue) wheels.push({...cue,id:unit.id,speed});
          continue;
        }
        const gait=mounted ? (speed>=2.8 ? canter : trot) : march;
        if (gait===canter && now>=nextRiders) {
          const key=unit.squad??unit.team;
          if (!groups.has(key)) groups.set(key,{leader:unit,count:0});
          const group=groups.get(key);
          if (Math.hypot(group.leader.x-unit.x,group.leader.z-unit.z)<10) group.count++;
          if (group.count===3 && (!nearest || groundDistanceSq<nearest.distance)) {
            nearest={unit,distance:groundDistanceSq};
          }
        }
        for (const [phase,paired] of gait) {
          const remaining=(stride*(1+phase)-previous.phase)%stride || stride;
          if (travel<remaining) continue;
          // Spread contacts across the simulation tick so squads don't land all at once.
          const delay=Math.min(.075,elapsed/rate*remaining/travel);
          const surface=village ? undefined : surfaceAt?.(unit.x,unit.z)??'earth';
          const sound=village ? 'villageStep' : footstepSound(mounted,paired,surface);
          const cue=cueAt(sound,dx,dz,delay);
          if (cue) {
            const pace=speed/(mounted ? 3.8 : 1.9);
            cue.gain*=.72+.28*Math.min(1.25,pace);
            cue.step=previous;
            if (mounted && ['snow','grass','mud'].includes(surface)) cue.gain*=.73;
            steps.push(cue);
          }
        }
        previous.phase=(previous.phase+travel)%stride;
      }
      for (const [id,previous] of footing) if (previous.sample!==sampleNumber) footing.delete(id);
      playClosest(steps,stepVoices,16,4);
      // Free squads still move, but only formed ranks carry a drum.
      movingSquads.clear();
      let column;
      for (const squad of state.squads??[]) {
        const rank=ranks.get(squad.id);
        if (!rank) continue;
        const distance=Math.hypot(rank.dx,rank.dz)/rank.count;
        if (distance>.28*elapsed) movingSquads.add(squad.id);
        if (squad.formation==='free' || distance<.65*elapsed) continue;
        const x=rank.x/rank.count, z=rank.z/rank.count;
        const range=x*x+z*z;
        if (range<rangeSq && (!column || range<column.range)) column={x,z,range,distance};
      }
      if (!column) drumDistance=beat=0;
      else {
        const interval=2*footStride/cadence.length;
        drumDistance+=column.distance;
        while (drumDistance>=interval) {
          drumDistance-=interval;
          if (cadence[beat]) {
            const delay=elapsed/rate*(1-drumDistance/column.distance);
            const cue=cueAt(beat===4 ? 'drumAccent' : 'drum',column.x,column.z,delay);
            if (cue) play(cue,music,cadence[beat]);
          }
          beat=(beat+1)%cadence.length;
        }
      }
      // Reserve voices so a volley cannot swallow the launch or impact.
      playClosest(siege,siegeVoices,10,5);
      wheels.sort((a,b)=>b.gain-a.gain);
      for (const cue of wheels.slice(0,3)) {
        let voice=rolling.get(cue.id);
        if (!voice) {
          voice=play(cue,ambience);
          rolling.set(cue.id,voice);
        }
        voice.sample=sampleNumber;
        voice.level.gain.setTargetAtTime(cue.gain,now,.06);
        voice.stereo?.pan.setTargetAtTime(cue.pan,now,.06);
        voice.source.playbackRate.setTargetAtTime(Math.min(1.3,.57+.37*cue.speed),now,.09);
        // Renew the stop time while moving so a stalled guest cannot loop forever.
        voice.source.stop(now+.45);
      }
      for (const [id,voice] of rolling) if (voice.sample!==sampleNumber) {
        voice.level.gain.setTargetAtTime(0,now,.035);
        voice.source.stop(now+.16);
        rolling.delete(id);
      }
      if (nearest) {
        scene('riders',nearest.unit);
        nextRiders=now+1.65;
      }
    },
    reset
  };
}
