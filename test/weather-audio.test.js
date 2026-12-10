import assert from 'node:assert/strict';
import test from 'node:test';
import {create,step} from '../dist/game.js';
import {createGuestPlayback} from '../dist/guest-playback.js';
import {createStateReceiver,createStateSender} from '../dist/state-sync.js';
import {footstepVariants,makeFootstepBuffer} from '../dist/footstep-sounds.js';
import {createWeatherAudio} from '../dist/weather-audio.js';
import {createLightningTimeline,windGustAt} from '../dist/weather-art.js';

const param=()=>({value:0,setTargetAtTime(value){this.value=value;}});
const node=()=>({connect(target){return target;},disconnect(){}});

function audioScene() {
  const sources=[], gains=[], pans=[];
  let context;
  class TestAudioContext {
    state='running';
    currentTime=10;
    destination=node();
    constructor() { context=this; }
    resume() { return Promise.resolve(); }
    createBuffer(channels,frames) {
      const data=Array.from({length:channels},()=>new Float32Array(frames));
      return {getChannelData:channel=>data[channel]};
    }
    createBufferSource() {
      const source={...node(),start(at){this.at=at;},stop(){this.stopped=true;this.onended?.();}};
      sources.push(source);
      return source;
    }
    createGain() {
      const gain={...node(),gain:param()};
      gains.push(gain.gain);
      return gain;
    }
    createStereoPanner() {
      const pan={...node(),pan:param()};
      pans.push(pan.pan);
      return pan;
    }
    createBiquadFilter() { return {...node(),frequency:param(),Q:param()}; }
  }
  const audio=createWeatherAudio(TestAudioContext);
  audio.unlock();
  return {audio,context,sources,gains,pans};
}

test('rain tracks the weather blend and tree rustle follows zoom, distance and camera side',()=>{
  const {audio,gains,pans}=audioScene();
  const [master,wind,rain,rustle]=gains;
  audio.setActive(true);
  assert.equal(master.value,1);
  assert.ok(wind.value>0);
  assert.equal(rain.value,0);
  audio.setWeather(.5,0);
  const lightRain=rain.value;
  audio.setWeather(1,1);
  assert.ok(rain.value>lightRain && lightRain>0);
  audio.setWeather(0,0);
  assert.equal(rain.value,0);

  const focus={x:0,y:0,z:0}, trees=[{x:8,z:0,canopy:1}];
  audio.setListener(focus,1,1,trees);
  assert.equal(rustle.value,0);
  audio.setListener(focus,1,4,trees);
  const narrowPan=pans[0].value;
  assert.ok(rustle.value>0 && narrowPan>0 && narrowPan<.2);
  audio.setListener(focus,1,4,trees,80);
  const widePan=pans[0].value;
  assert.ok(widePan>0 && widePan<narrowPan);
  audio.setListener(focus,-1,4,trees,80);
  assert.equal(pans[0].value,-widePan);
  audio.setListener({...focus,x:-30},1,4,trees);
  assert.equal(rustle.value,0);
});

test('tree rustle swells and pans as wind fronts pass nearby trees',()=>{
  const {audio,gains,pans}=audioScene();
  const left={x:-12,z:-9,canopy:1}, right={x:12,z:9,canopy:1};
  const levels=[], directions=[], swells=[];
  audio.setActive(true);
  audio.setListener({x:0,y:0,z:0},1,4,[left,right]);
  for (let frame=1;frame<=320;frame++) {
    const time=frame*.06;
    audio.setWeather(0,0,time);
    const leftGust=windGustAt(left.x,left.z,time), rightGust=windGustAt(right.x,right.z,time);
    levels.push(gains[3].value);
    directions.push(pans[0].value);
    swells.push(leftGust+rightGust);
    if (Math.abs(leftGust-rightGust)>.2) assert.equal(Math.sign(pans[0].value),Math.sign(rightGust-leftGust));
    // The downwind tree hears the same moving wave after it crosses the 30-tile gap.
    assert.ok(Math.abs(leftGust-windGustAt(right.x,right.z,time+30/9))<1e-12);
  }
  const calm=Math.min(...levels), crest=Math.max(...levels);
  assert.ok(calm>0 && crest>3*calm);
  assert.equal(levels.indexOf(crest),swells.indexOf(Math.max(...swells)));
  assert.ok(Math.min(...directions)<-.08 && Math.max(...directions)>.08);
});

test('the leaf texture loops smoothly underneath the wind-driven swells',()=>{
  const {sources}=audioScene();
  const samples=sources[2].buffer.getChannelData(0), levels=[];
  const window=5512;
  for (let start=0;start+window<=samples.length;start+=window) {
    let energy=0;
    for (let index=start;index<start+window;index++) energy+=samples[index]**2;
    levels.push(Math.sqrt(energy/window));
  }
  assert.ok(Math.min(...levels)>.56*Math.max(...levels));
});

test('calm river ambience follows the channel and uses the sound controls',()=>{
  const {audio,sources,gains,pans}=audioScene();
  const path=(x,halfWidth)=>[-70,70].map(z=>({x,z,halfWidth}));
  const river={level:1,paths:[path(16,6),path(-48,4)]};
  function listen(x,zoom,side=1,channel=river) {
    audio.setListener({x,y:1,z:0},side,zoom,[],24,channel);
  }

  audio.setActive(true);
  listen(100,4);
  assert.equal(sources.length,3);
  listen(0,1);
  assert.equal(sources.length,4);
  const [master,wind,,,water]=gains;
  const overview=water.value;
  assert.ok(overview>0 && pans[1].value>0);
  listen(0,4);
  const zoomed=water.value;
  assert.ok(zoomed>overview && pans[1].value>0);
  listen(0,4,-1);
  assert.ok(pans[1].value<0);
  listen(12,4);
  assert.ok(water.value>zoomed);
  const close=water.value, windBefore=wind.value;
  audio.setVolumes({rivers:.5});
  assert.equal(water.value,close*.5);
  assert.equal(wind.value,windBefore);
  audio.setActive(false);
  assert.equal(master.value,0);
  audio.setActive(true);
  assert.equal(water.value,close*.5);

  listen(-44,4);
  assert.equal(water.value,close*.5);
  assert.ok(pans[1].value<0);
  listen(-44,4,1,null);
  assert.equal(water.value,0);
  assert.equal(sources.length,4);

  const source=sources[3], samples=source.buffer.getChannelData(0);
  assert.ok(source.loop && samples.every(sample=>Number.isFinite(sample) && Math.abs(sample)<.45));
  const rms=Math.sqrt(samples.reduce((energy,sample)=>energy+sample**2,0)/samples.length);
  assert.ok(rms>.04 && rms<.12);
});

test('moving infantry and cavalry sound different, with louder steps near the camera',()=>{
  function march(type,zoom,focusX=0,side=1,speed=type==='cavalry' ? 3.8 : 1.9) {
    const {audio,context,sources,gains,pans}=audioScene();
    const unit={id:1,type,x:9,z:0,hp:50};
    audio.setActive(true);
    audio.setListener({x:focusX,y:0,z:0},side,zoom,[]);
    for (let tick=0;tick<10;tick++) audio.updateBattleAudio({time:tick/20,units:[unit]});
    assert.equal(sources.length,3);
    for (let tick=10;tick<36;tick++) {
      unit.z+=speed/20;
      context.currentTime=tick/20;
      audio.updateBattleAudio({time:context.currentTime,units:[unit]});
    }
    const count=sources.length;
    assert.ok(count>3);
    for (let tick=36;tick<50;tick++) audio.updateBattleAudio({time:tick/20,units:[unit]});
    assert.equal(sources.length,count);
    const data=sources[3].buffer.getChannelData(0);
    assert.ok(data.some(sample=>Math.abs(sample)>.12));
    const beats=sources.slice(3).map(source=>source.at).sort((a,b)=>a-b);
    const gaps=beats.slice(1).map((beat,index)=>beat-beats[index]);
    return {gain:gains[4].value,pan:pans[1].value,frames:data.length,gaps};
  }

  const boots=march('soldier',5), hooves=march('cavalry',5);
  assert.ok(boots.pan>0 && boots.pan<.2 && hooves.pan>0 && hooves.pan<.2 && hooves.frames<boots.frames);
  assert.ok(boots.gain>march('soldier',1).gain);
  assert.ok(boots.gain>march('soldier',5,-24).gain);
  assert.ok(march('archer',5,0,-1).pan<0);
  const trot=march('cavalry',5,0,1,2.4);
  assert.ok(trot.gaps.length>1 && trot.gaps.every(gap=>Math.abs(gap-1/2.4)<.001));
  assert.ok(hooves.gaps.some(gap=>Math.abs(gap-.5/3.8)<.001));
  assert.ok(hooves.gaps.some(gap=>Math.abs(gap-1/3.8)<.001));
});

test('footstep clips separate muffled grass, a heavier hoof impact, and a water splash',()=>{
  const {context}=audioScene();
  function measure(kind,material) {
    let tail=0, impact=0, total=0, edge=0, frames=0;
    for (let variant=0;variant<footstepVariants;variant++) {
      const data=makeFootstepBuffer(context,{kind},variant,material).getChannelData(0);
      assert.equal(data[0],0);
      assert.equal(Math.abs(data.at(-1)),0);
      frames+=data.length;
      for (let frame=0;frame<data.length;frame++) {
        const energy=data[frame]**2;
        total+=energy;
        if (frame<1103) impact+=energy;
        if (frame>=1323) tail+=energy;
        if (frame>0) edge+=(data[frame]-data[frame-1])**2;
      }
    }
    return {tail:tail/total,impact,power:total/frames,edge:edge/total};
  }
  const earth=measure('boot','earth'), grass=measure('boot','grass'), gravel=measure('boot','gravel');
  assert.ok(grass.power<gravel.power && grass.edge<gravel.edge*.5);
  assert.ok(measure('hoof','grass').impact>grass.impact*1.3);
  assert.ok(earth.tail>.08 && earth.tail>measure('hoof','earth').tail*8);
  assert.ok(measure('boot','water').tail>earth.tail*1.4);
});

test('a moving troop uses different takes on successive contacts and changes clips when the ground changes',()=>{
  const {audio,context,sources}=audioScene();
  const unit={id:1,type:'soldier',x:3,z:0,hp:50};
  let material='earth';
  const ground=()=>material;
  audio.setActive(true);
  audio.setListener({x:0,y:0,z:0},1,5,[]);
  for (let tick=0;tick<=104;tick++) {
    if (tick===64) material='water';
    unit.z=tick*.095;
    context.currentTime=tick/20;
    audio.updateBattleAudio({time:context.currentTime,units:[unit]},ground);
  }
  const steps=sources.slice(3);
  assert.ok(steps.length>=9);
  assert.ok(steps.slice(1).every((step,index)=>step.buffer!==steps[index].buffer));
  const crossing=steps.find(step=>step.at>=64/20+.05);
  assert.ok(crossing);
  const signature=buffer=>Array.from(buffer.getChannelData(0).subarray(90,110)).join(',');
  assert.ok(Array.from({length:footstepVariants},(_,index)=>
    signature(makeFootstepBuffer(context,{kind:'boot'},index,'water'))).includes(signature(crossing.buffer)));
});

test('large squads cap overlapping footsteps and mute clears scheduled steps',()=>{
  const {audio,sources}=audioScene();
  const units=Array.from({length:60},(_,index)=>({id:index+1,type:'soldier',x:index%10-5,z:0,hp:50}));
  audio.setActive(true);
  audio.setListener({x:0,y:0,z:0},1,5,[]);
  audio.updateBattleAudio({time:0,units});
  for (let tick=1;tick<=24;tick++) {
    for (const unit of units) unit.z+=.1;
    audio.updateBattleAudio({time:tick/20,units});
  }
  const steps=sources.filter(source=>!source.loop);
  assert.ok(steps.length>0 && steps.length<=16);
  audio.setActive(false);
  assert.ok(steps.every(source=>source.stopped));
});

test('the simulation records melee at contact and each arrow at launch and landing',()=>{
  const fighter=(id,team,type,x,hit)=>({id,team,type,x,z:0,heading:0,level:1,hold:true,order:'waiting',hp:50,hit});
  const melee=create();
  melee.units=[fighter(100,0,'soldier',0,0),fighter(101,1,'soldier',1,5)];
  step(melee,.05);
  assert.deepEqual(melee.combatSounds[0].events,[{kind:'melee',x:1,z:0,material:'metal'}]);
  assert.equal(melee.units[1].hp,46);

  const ranged=create();
  ranged.units=[fighter(100,0,'archer',0,0),fighter(101,1,'soldier',4,5)];
  step(ranged,.05);
  assert.deepEqual(ranged.combatSounds[0].events.map(({kind,x,z})=>({kind,x,z})),[{kind:'arrowRelease',x:0,z:0}]);
  assert.equal(ranged.units[1].hp,50);
  const {end,toX,toZ}=ranged.arrows[0];
  ranged.arrows[0].missed=true;
  step(ranged,end-ranged.time);
  assert.deepEqual(ranged.combatSounds.at(-1),{time:end,events:[{kind:'arrowLanding',x:toX,z:toZ,material:'earth'}]});
  assert.equal(ranged.units[1].hp,50);
  step(ranged,.51);
  assert.equal(ranged.combatSounds,undefined);
});

test('combat cues play once at their own position and grow louder with camera proximity',()=>{
  function listen(zoom,focusX=0,viewHalfWidth) {
    const {audio,sources,gains,pans}=audioScene();
    audio.setActive(true);
    audio.setListener({x:focusX,y:0,z:0},1,zoom,[],viewHalfWidth);
    const state={time:0,units:[],combatSounds:[]};
    audio.updateBattleAudio(state);
    for (const [time,events] of [
      [.05,[{kind:'arrowRelease',x:-8,z:0}]],
      [.10,[{kind:'melee',x:-6,z:0,material:'metal'}]],
      [.20,[{kind:'arrowLanding',x:8,z:0,material:'earth'}]]
    ]) {
      state.combatSounds.push({time,events});
      state.time=time;
      audio.updateBattleAudio(state);
      audio.updateBattleAudio(state);
    }
    state.time=.25;
    audio.updateBattleAudio(state);
    const cues=sources.slice(3);
    assert.equal(cues.length,3);
    assert.equal(new Set(cues.map(cue=>cue.buffer.getChannelData(0).length)).size,3);
    assert.ok(cues.every(cue=>cue.buffer.getChannelData(0).some(sample=>Math.abs(sample)>.1)));
    return {gain:gains[4].value,pans:pans.slice(1).map(node=>node.value)};
  }
  const near=listen(5);
  assert.ok(near.pans[0]<near.pans[1] && near.pans[1]<0);
  assert.equal(near.pans[0],-near.pans[2]);
  const wide=listen(5,0,80);
  assert.ok(wide.pans[0]>-.06 && wide.pans[0]<0);
  assert.equal(listen(5,-8).pans[0],0);
  assert.ok(near.gain>listen(1).gain && near.gain>listen(5,20).gain);
});

test('a guest hears contacts between snapshot times without replaying them',()=>{
  const playback=createGuestPlayback(), sender=createStateSender(), receiver=createStateReceiver();
  const {audio,sources}=audioScene();
  const events=[{kind:'arrowRelease',x:2,z:5}];
  function push(state) {
    playback.push(receiver.update(JSON.parse(JSON.stringify(sender.update(0,state)))));
  }
  audio.setActive(true);
  audio.setListener({x:0,y:0,z:0},1,5,[]);
  push({time:0,units:[]});
  audio.updateBattleAudio(playback.sample(0));
  push({time:.1,units:[],combatSounds:[{time:.05,events}]});
  const before=playback.sample(180);
  assert.ok(before.time<.05);
  audio.updateBattleAudio(before);
  assert.equal(sources.length,3);
  const after=playback.sample(220);
  assert.ok(after.time>.05 && after.time<.1);
  audio.updateBattleAudio(after);
  assert.equal(sources.length,4);
  audio.updateBattleAudio(playback.sample(400));
  assert.equal(sources.length,4);
});

test('solo players and guests hear a single spatial whistle during an archer shot',()=>{
  const arrow={id:1,source:10,x:-1,z:0,toX:3,toZ:0,start:.05,end:.23};
  const castleArrow={...arrow,id:2,source:undefined};
  const snapshot=time=>({time,units:[],arrows:time>=arrow.start && time<arrow.end ? [arrow,castleArrow] : []});

  for (const guest of [false,true]) {
    const playback=createGuestPlayback(), sender=createStateSender(), receiver=createStateReceiver();
    const {audio,sources,pans}=audioScene();
    audio.setActive(true);
    audio.setListener({x:0,y:0,z:0},1,5,[]);
    let heardAt;
    for (let frame=0;frame<=30;frame++) {
      const time=frame/60;
      if (guest && frame%6===0) {
        const message=JSON.parse(JSON.stringify(sender.update(0,snapshot(time))));
        playback.push(receiver.update(message));
      }
      const state=guest ? playback.sample(time*1000) : snapshot(time);
      audio.updateBattleAudio(state);
      if (sources.length===4) heardAt??=state.time;
    }
    assert.ok(heardAt>arrow.start && heardAt<arrow.end);
    assert.equal(sources.length,4);
    assert.ok(pans.at(-1).value>0);
    const samples=sources.at(-1).buffer.getChannelData(0);
    assert.ok(samples.some(sample=>Math.abs(sample)>.2));
    assert.ok(Math.abs(samples[0])<.001 && Math.abs(samples.at(-1))<.001);
  }
});

test('thunder starts after the strike, attenuates with distance and clears on a rematch or mute',()=>{
  const {audio,sources,gains,pans}=audioScene();
  audio.setActive(true);
  audio.thunder({x:67,y:0,z:0},.1);
  const near=sources.at(-1), nearGain=gains.at(-1).value;
  assert.ok(Math.abs(near.at-(10+.18+67/135-.1))<1e-10);
  assert.ok(pans.at(-1).value>0 && pans.at(-1).value<.4);
  audio.thunder({x:-134,y:0,z:0},.1);
  const far=sources.at(-1);
  assert.ok(far.at>near.at && gains.at(-1).value<nearGain);
  assert.ok(pans.at(-1).value<0 && pans.at(-1).value>=-.45);
  audio.thunder({x:67,y:0,z:0},1);
  assert.equal(sources.at(-1),far);
  audio.thunder({x:500,y:0,z:0},0);
  assert.equal(sources.at(-1).at,11.65);
  audio.reset();
  assert.ok(near.stopped && far.stopped && sources.at(-1).stopped);
  audio.thunder({x:67,y:0,z:0},0);
  audio.setActive(false);
  assert.ok(sources.at(-1).stopped);
  assert.equal(gains[0].value,0);
});

test('thunder plays twelve distinct variations before reusing a clip',()=>{
  const {audio,sources}=audioScene();
  audio.setActive(true);
  const position={x:67,y:0,z:0};
  for (let strike=0;strike<13;strike++) audio.thunder(position,0);
  const clips=sources.filter(source=>!source.loop).map(source=>source.buffer);
  assert.equal(new Set(clips.slice(0,12)).size,12);
  assert.ok(clips.slice(0,11).includes(clips[12]));
  const lengths=clips.slice(0,12).map(clip=>clip.getChannelData(0).length);
  assert.ok(Math.max(...lengths)>2*Math.min(...lengths));
  audio.reset();
});

test('volume controls scale each layer independently and preserve levels through mute',()=>{
  const {audio,gains}=audioScene();
  audio.setActive(true);
  audio.setWeather(1,1);
  audio.setListener({x:0,y:0,z:0},1,4,[{x:8,z:0,canopy:1}]);
  audio.thunder({x:67,y:0,z:0},0);
  const full=gains.map(gain=>gain.value);
  const swell=.28+1.23*windGustAt(8,0,0);
  const unscaledFull=[1,.36,.5,.27*(1-Math.exp(-.4*(1-8**2/25**2)**2))*swell,.79/(1+(67/124)**1.65)];
  for (const [index,scale] of [1,.1,.1,.1,.6].entries()) {
    assert.ok(Math.abs(full[index]-unscaledFull[index]*scale)<1e-10);
  }
  audio.setVolumes({master:.4,wind:0,rain:.3,trees:.6,thunder:.2});
  for (const [index,scale] of [.4,0,.3,.6,.2].entries()) {
    assert.ok(Math.abs(gains[index].value-full[index]*scale)<1e-10);
  }
  audio.setActive(false);
  assert.equal(gains[0].value,0);
  audio.setActive(true);
  assert.equal(gains[0].value,.4);
});

test('a lightning strike is reported once even when its visual pulses fall between frames',()=>{
  const reference=createLightningTimeline(1234);
  let first;
  for (let frame=0;!first && frame<1000;frame++) first=reference(frame/100);
  assert.ok(first);
  const timeline=createLightningTimeline(1234), events=[];
  const record=(source,age)=>events.push({source,age});
  timeline(first.stroke-.01,record);
  assert.equal(events.length,0);
  assert.equal(timeline(first.stroke+.55,record),null);
  assert.equal(timeline(first.stroke+.65,record),null);
  assert.equal(events.length,1);
  assert.deepEqual(events[0].source,first.source);
  assert.ok(Math.abs(events[0].age-.55)<1e-10);
});
