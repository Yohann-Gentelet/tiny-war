import {arrowWhistle,combatSound,makeCombatBuffer} from './combat-sounds.js?v=combat-audio1-arrow-whistle2';
import {footstepVariants,makeFootstepBuffer} from './footstep-sounds.js?v=footstep-tone1';

const groundSoundRange=48;
const maxStepVoices=16, maxCombatVoices=12;

const infantry={kind:'boot',level:.075};
const hoof={kind:'hoof',level:.104};
const pairedHooves={kind:'pairedHooves',level:.088};
const march=[[0,infantry]];
// Laffi et al. measured evenly spaced trot beats and a longer suspension gap in canter.
const trot=[[0,pairedHooves],[.5,pairedHooves]];
const canter=[[0,hoof],[.25,pairedHooves],[.5,hoof]];

export function createTroopAudio(context,destination) {
  const footing=new Map(), stepVoices=new Set(), combatVoices=new Set();
  const buffers=new Map();
  let time, seed, sampleNumber=0;

  function play({sound,gain,pan,delay,step,material},voices,synthesize) {
    const key=step ? `${sound.kind}:${material}` : sound;
    let clips=buffers.get(key);
    if (!clips) buffers.set(key,clips=[]);
    const last=step?.lastVariant, count=step ? footstepVariants : 5;
    let variant=Math.floor(Math.random()*(last===undefined ? count : count-1));
    if (last!==undefined && variant>=last) variant++;
    if (step) step.lastVariant=variant;
    const source=context.createBufferSource(), level=context.createGain();
    const stereo=typeof context.createStereoPanner==='function' ? context.createStereoPanner() : null;
    source.buffer=clips[variant]??=synthesize(context,sound,variant,material);
    level.gain.value=gain;
    source.connect(level);
    if (stereo) {
      stereo.pan.value=pan;
      level.connect(stereo).connect(destination);
    } else level.connect(destination);
    voices.add(source);
    source.onended=()=>{
      voices.delete(source);
      source.disconnect();
      level.disconnect();
      stereo?.disconnect();
    };
    source.start(context.currentTime+delay);
  }

  function playClosest(cues,voices,voiceLimit,sampleLimit,synthesize) {
    const count=Math.min(cues.length,sampleLimit,voiceLimit-voices.size);
    if (count<=0) return;
    if (count<cues.length) cues.sort((a,b)=>b.gain-a.gain);
    for (let index=0;index<count;index++) play(cues[index],voices,synthesize);
  }

  function reset() {
    time=seed=undefined;
    footing.clear();
    for (const voices of [stepVoices,combatVoices]) {
      for (const source of voices) source.stop();
      voices.clear();
    }
  }

  return {
    update(state,listener,zoom,panAt,surfaceAt) {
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
        const gain=sound.level*closeness**2;
        if (!(gain>=.003)) return;
        const pan=panAt(dx*cosine+dz*sine,Math.sqrt(distanceSq));
        return {sound,gain,pan,delay};
      }
      const contacts=[];
      for (const arrow of state.arrows??[]) {
        // Troop arrows carry a source ID. Castle arrows have no archer.
        if (arrow.source===undefined || arrow.end<=state.time) continue;
        const progress=.4;
        const flyby=arrow.start+(arrow.end-arrow.start)*progress;
        if (flyby<=combatAfter || flyby>state.time) continue;
        const x=arrow.x+(arrow.toX-arrow.x)*progress, z=arrow.z+(arrow.toZ-arrow.z)*progress;
        const cue=cueAt(arrowWhistle,x-focusX,z-focusZ);
        if (cue) contacts.push(cue);
      }
      for (const batch of state.combatSounds??[]) {
        if (batch.time<=combatAfter || batch.time>state.time) continue;
        for (const event of batch.events) {
          const sound=combatSound(event);
          const cue=sound && cueAt(sound,event.x-focusX,event.z-focusZ);
          if (cue) contacts.push(cue);
        }
      }
      playClosest(contacts,combatVoices,maxCombatVoices,6,makeCombatBuffer);
      const steps=[];
      for (const unit of state.units) {
        if (unit.hp<=0) continue;
        const dx=unit.x-focusX, dz=unit.z-focusZ, groundDistanceSq=dx*dx+dz*dz;
        if (groundDistanceSq>=rangeSq) continue;
        const mounted=unit.type==='cavalry';
        const stride=mounted ? 2 : .9;
        const previous=footing.get(unit.id);
        if (!previous) {
          const phase=(Math.imul(unit.id,0x9e3779b1)>>>0)/2**32;
          footing.set(unit.id,{x:unit.x,z:unit.z,phase:phase*stride,sample:sampleNumber});
          continue;
        }
        const travel=Math.hypot(unit.x-previous.x,unit.z-previous.z);
        previous.x=unit.x;
        previous.z=unit.z;
        previous.sample=sampleNumber;
        if (travel<=.28*elapsed || travel>6.5*elapsed+.2) continue;
        const speed=travel/elapsed;
        const gait=mounted ? (speed>=2.8 ? canter : trot) : march;
        for (const [phase,sound] of gait) {
          const remaining=(stride*(1+phase)-previous.phase)%stride || stride;
          if (travel<remaining) continue;
          // Spread contacts across the simulation tick so squads don't land all at once.
          const delay=Math.min(.075,elapsed/rate*remaining/travel);
          const cue=cueAt(sound,dx,dz,delay);
          if (cue) {
            const pace=speed/(mounted ? 3.8 : 1.9);
            cue.gain*=.72+.28*Math.min(1.25,pace);
            cue.step=previous;
            cue.material=surfaceAt?.(unit.x,unit.z)??'earth';
            steps.push(cue);
          }
        }
        previous.phase=(previous.phase+travel)%stride;
      }
      for (const [id,previous] of footing) if (previous.sample!==sampleNumber) footing.delete(id);
      playClosest(steps,stepVoices,maxStepVoices,4,makeFootstepBuffer);
    },
    reset
  };
}
