import assert from 'node:assert/strict';
import test from 'node:test';
import {castleZ,create,step} from '../dist/game.js?v=breakthrough1';
import {soldierSignal} from '../dist/soldier-signals.js';
import {createGuestPlayback} from '../dist/guest-playback.js';
import {createStateReceiver,createStateSender} from '../dist/state-sync.js';
import {readFileSync} from 'node:fs';
import {splitRecordings,clipBuffer} from '../dist/combat-sounds.js';
import {createWeatherAudio} from '../dist/weather-audio.js';
import {createLightningTimeline,windGustAt} from '../dist/weather-art.js';

const recordings=splitRecordings(readFileSync(new URL('../dist/battlefield.pcm',import.meta.url)).buffer);

const param=()=>({value:0,setTargetAtTime(value){this.value=value;}});
const node=()=>({connect(target){this.output=target;return target;},disconnect(){}});

function audioScene() {
  const sources=[], gains=[], pans=[];
  let context;
  class TestAudioContext {
    state='running';
    currentTime=10;
    destination=node();
    constructor() { context=this; }
    resume() { return Promise.resolve(); }
    createBuffer(channels,frames,rate) {
      const data=Array.from({length:channels},()=>new Float32Array(frames));
      return {duration:frames/rate,getChannelData:channel=>data[channel]};
    }
    createBufferSource() {
      const source={...node(),playbackRate:param(),start(at){this.at=at;},stop(at){
        if (at>context.currentTime) {this.stopAt=at;return;}
        this.stopped=true;
        this.onended?.();
      }};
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
  const audio=createWeatherAudio(TestAudioContext,recordings);
  audio.unlock();
  return {audio,context,sources,gains,pans};
}

test('soldier signals follow the ordered squads, links and first route leg',()=>{
  const game=create();
  game.units=['soldier','archer','cavalry','catapult'].map((type,id)=>({
    id,type,team:0,squad:id,hp:50,x:id,z:15
  }));
  game.squads=game.units.map(({team,id,type})=>({team,id,type}));
  const signal=order=>soldierSignal(game,0,order);
  const move={action:'redirect',unit:0,squad:0,x:3,z:6};
  assert.equal(signal(move),'marchHorn');
  assert.equal(signal({...move,x:0,z:castleZ(game,1)}),'attackHorn');
  assert.equal(signal({...move,target:'9'}),'attackHorn');
  assert.equal(signal({...move,target:'9',waypoints:[{x:3,z:8}]}),'marchHorn');
  assert.equal(signal({...move,waypoints:[{x:3,z:8,target:'9'}]}),'attackHorn');
  assert.equal(signal({action:'attack',squads:[1,0],target:9}),'attackHorn');
  assert.equal(signal({action:'attack',squads:[1,2,3],target:9}),undefined);
  assert.equal(signal({action:'turn',squad:0}),undefined);
  assert.equal(soldierSignal(game,1,move),undefined);
  game.squads[0].moveGroup=game.squads[1].moveGroup=8;
  assert.equal(signal({...move,squad:1,unit:1}),'marchHorn');
  assert.equal(signal({...move,squad:1,unit:1,reposition:true}),undefined);
  game.units[0].hp=0;
  assert.equal(signal(move),undefined);
});

test('horns use their respective live channels and a new order replaces the previous call',()=>{
  const {audio,sources,context,gains}=audioScene();
  audio.orderSignal('marchHorn');
  assert.equal(sources.length,3);
  audio.setActive(true);
  audio.orderSignal('marchHorn');
  const march=sources.at(-1);
  assert.equal(march.output.output.output.gain,gains[5]);
  audio.orderSignal('marchHorn');
  assert.equal(sources.length,4);
  audio.orderSignal('attackHorn');
  assert.ok(march.stopAt>context.currentTime);
  const attack=sources.at(-1);
  assert.equal(attack.output.output.output.gain,gains[4]);
  assert.notEqual(attack.buffer.duration,march.buffer.duration);
  audio.reset();
  assert.ok(attack.stopped);
});

test('free soldiers walk without drums and only sound the march horn from rest',()=>{
  const {audio,context,sources}=audioScene();
  const state=create();
  state.squads=[{id:7,team:0,formation:'free'}];
  state.units=[{id:8,type:'soldier',team:0,squad:7,hp:50,x:0,z:0}];
  const order={action:'rally',squads:[7],x:0,z:12};
  const signal=()=>soldierSignal(state,0,order,audio.isSquadMoving);
  audio.setActive(true);
  audio.setListener({x:0,z:0},1,4,[]);
  function tick(distance) {
    state.time+=.05;
    state.units[0].z+=distance;
    context.currentTime=state.time;
    audio.updateBattleAudio(state);
  }
  tick(0);
  assert.equal(signal(),'marchHorn');
  for (let i=0;i<30;i++) tick(.09);
  assert.ok(sources.length>3);
  assert.ok(sources.slice(3).every(s=>s.buffer.duration===recordings.earth[0].length/24000));
  assert.equal(signal(),undefined);
  assert.equal(soldierSignal(state,0,{action:'attack',squads:[7],target:9},audio.isSquadMoving),'attackHorn');
  state.squads[0].formation='line';
  for (let i=0;i<10;i++) tick(.09);
  assert.ok(sources.some(s=>s.buffer.duration===recordings.drum[0].length/24000));
  assert.equal(signal(),undefined);
  audio.setListener({x:80,z:0},1,4,[]);
  tick(.09);
  assert.equal(signal(),undefined);
  tick(0);
  assert.equal(signal(),'marchHorn');
});

test('one marching cadence follows collective travel, with a double stroke and three rests',()=>{
  const {audio,context,sources,gains}=audioScene();
  audio.setActive(true);
  audio.setListener({x:0,z:0},1,4,[]);
  const units=['soldier','soldier','soldier','archer','cavalry','catapult','soldier'].map((type,id)=>({
    id,type,squad:id<2 ? 0 : id,hp:50,x:id,z:0,militia:id===6
  }));
  const beats=()=>sources.filter(s=>[recordings.drum,recordings.drumAccent].some(t=>s.buffer.duration===t[0].length/24000));
  const squads=[{id:0,formation:'line'},{id:2,formation:'block'}];
  function tick(i) {
    context.currentTime=i/20;
    audio.updateBattleAudio({time:i/20,units,squads});
  }
  tick(0);
  for (let i=1;i<=20;i++) {
    units[0].x+=.09;
    units[1].x-=.09;
    for (const other of units.slice(3)) other.z+=.09;
    tick(i);
  }
  assert.equal(beats().length,0);
  for (let i=21;i<=60;i++) {
    for (const soldier of units.slice(0,3)) soldier.z+=.09;
    tick(i);
  }
  const played=beats();
  assert.equal(played.length,10);
  assert.ok(played.every(s=>s.output.output.output.gain===gains[5]));
  assert.equal(played[4].buffer.duration,recordings.drumAccent[0].length/24000);
  assert.ok(Math.abs(played[5].at-played[4].at-.5)<.001);
  for (let i=61;i<=80;i++) tick(i);
  assert.equal(beats().length,10);
});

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
  const [master,wind]=gains, water=gains.at(-1);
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

test('village walkers replace military footsteps with quieter cloth takes on the movement channel',()=>{
  function walk(type,village) {
    const {audio,sources,gains}=audioScene();
    audio.setActive(true);
    audio.setListener({x:0,z:0},1,4,[]);
    const unit={id:1,type,hp:1,x:0,z:0};
    for (let i=0;i<=80;i++) {
      unit.z=i*.03;
      audio.updateBattleAudio({time:i/20,units:[unit]},()=> 'earth',village);
    }
    const steps=sources.slice(3);
    assert.ok(steps.length>=2);
    assert.ok(steps.every(s=>s.output.output.output.gain===gains[5]));
    return steps;
  }
  const boots=walk('soldier',false);
  for (const type of ['soldier','archer']) {
    const steps=walk(type,true);
    assert.equal(steps.length,boots.length);
    for (const [i,step] of steps.entries()) {
      assert.equal(step.buffer.duration,recordings.villageStep[0].length/24000);
      assert.ok(step.output.gain.value<boots[i].output.gain.value);
    }
  }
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
    return {gain:sources[3].output.gain.value,pan:pans[1].value,frames:data.length,gaps};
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

test('every field recording has a clean start and end, audible content and distinct takes',()=>{
  const {context}=audioScene();
  for (const [name,takes] of Object.entries(recordings)) {
    assert.ok(takes.length>=3);
    const signatures=new Set();
    for (const pcm of takes) {
      const samples=clipBuffer(context,pcm).getChannelData(0);
      assert.equal(samples[0],0,name);
      assert.equal(samples.at(-1),0,name);
      assert.ok(samples.some(x=>Math.abs(x)>.2),name);
      signatures.add(samples.slice(0,2400).join(','));
    }
    assert.equal(signatures.size,takes.length,name);
  }
  assert.ok(recordings.water[0].length>recordings.earth[0].length);
  assert.ok(recordings.hoof[0].length<recordings.earth[0].length);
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
  assert.ok(recordings.water.some(pcm=>pcm.length===crossing.buffer.getChannelData(0).length));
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
  const fighter=(id,team,type,x,hit)=>({id,team,type,x,z:0,heading:team ? -Math.PI/2 : Math.PI/2,level:1,hold:true,order:'waiting',hp:50,hit});
  const melee=create();
  melee.units=[fighter(100,0,'soldier',0,0),fighter(101,1,'soldier',1,5)];
  step(melee,.05);
  assert.deepEqual(melee.combatSounds[0].events,[{kind:'melee',x:1,z:0,material:'metal'}]);
  assert.equal(melee.units[1].hp,46);

  const mounted=create();
  mounted.units=[fighter(100,0,'cavalry',0,0),fighter(101,1,'soldier',1,5)];
  step(mounted,.05);
  assert.equal(mounted.combatSounds[0].events[0].kind,'mounted');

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
    return {gain:cues[0].output.gain.value,pans:pans.slice(1).map(node=>node.value)};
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
  const events=['arrowRelease','stoneRelease','stoneLanding','mounted'].map(kind=>({kind,x:2,z:5}));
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
  assert.equal(sources.length,3+events.length);
  audio.updateBattleAudio(playback.sample(400));
  assert.equal(sources.length,3+events.length);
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
  const unscaledFull=[1,.36,.5,.27*(1-Math.exp(-.4*(1-8**2/25**2)**2))*swell,1,1,.79/(1+(67/124)**1.65)];
  for (const [index,scale] of [1,.1,.1,.1,1,1,.6].entries()) {
    assert.ok(Math.abs(full[index]-unscaledFull[index]*scale)<1e-10);
  }
  audio.setVolumes({master:.4,wind:0,rain:.3,trees:.6,combat:.25,movement:.8,thunder:.2});
  for (const [index,scale] of [.4,0,.3,.6,.25,.8,.2].entries()) {
    assert.ok(Math.abs(gains[index].value-full[index]*scale)<1e-10);
  }
  audio.setActive(false);
  assert.equal(gains[0].value,0);
  audio.setActive(true);
  assert.equal(gains[0].value,.4);
  assert.equal(gains[4].value,.25);
  assert.equal(gains[5].value,.8);
});

test('live movement and combat sounds use separate channels under the master gain',()=>{
  const {audio,sources,gains}=audioScene();
  audio.setActive(true);
  audio.setListener({x:0,z:0},1,4,[]);
  const units=['catapult','soldier','cavalry','cavalry','cavalry'].map((type,id)=>({type,id,hp:50,x:id,z:0}));
  audio.updateBattleAudio({time:0,units});
  units[1].z=.4;
  audio.updateBattleAudio({time:.15,units});
  for (const unit of units) unit.z=unit.type==='cavalry' ? .57 : unit.z+.15;
  const events=['melee','mounted','arrowRelease','stoneLanding'].map(kind=>({kind,x:0,z:0,material:'metal'}));
  audio.updateBattleAudio({time:.3,units,combatSounds:[{time:.3,events}]});
  const [master,wind,,,combat,movement]=gains;
  const before=wind.value;
  audio.setVolumes({combat:0,movement:.6});
  const live=sources.slice(3);
  for (const name of ['steel','heavy','bow','groundHit','cry','fight','wheels','riders','earth','hoof']) {
    const source=live.find(s=>s.buffer.duration===recordings[name][0].length/24000);
    assert.ok(source,name);
    const channel=source.output.output.output;
    const isMovement=['wheels','riders','earth','hoof'].includes(name);
    assert.equal(channel.gain,isMovement ? movement : combat,name);
    assert.equal(channel.gain.value,isMovement ? .6 : 0,name);
    assert.equal(channel.output.gain,master);
  }
  audio.setVolumes({movement:0,combat:1});
  assert.equal(movement.value,0);
  assert.equal(combat.value,1);
  assert.equal(wind.value,before);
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

test('nearby melee layers a crowd and one cry, follows the listener and clears on mute',()=>{
  const {audio,context,sources,gains}=audioScene();
  audio.setActive(true);
  audio.setListener({x:0,z:0},1,5,[]);
  function strike(time,x) {
    context.currentTime=time;
    const event={kind:'melee',material:'metal',x,z:0};
    audio.updateBattleAudio({time,units:[],combatSounds:[{time,events:[event]}]});
  }
  strike(0,0);
  strike(.1,-12);
  strike(.2,12);
  assert.equal(sources.length,5);
  strike(.3,13);
  const scene=sources.slice(-2);
  assert.deepEqual(scene.map(s=>s.buffer.getChannelData(0).length),
    [recordings.fight[0].length,recordings.cry[0].length]);
  strike(.4,14);
  assert.equal(sources.length,9);
  audio.setListener({x:100,z:0},1,5,[]);
  strike(.5,14);
  assert.ok(gains.slice(-3,-1).every(g=>g.value===0));
  audio.setActive(false);
  assert.ok(scene.every(s=>s.stopped));
});

test('group gallop requires three nearby moving riders and stops scheduling on halt',()=>{
  const {audio,context,sources}=audioScene();
  audio.setActive(true);
  audio.setListener({x:0,z:0},1,5,[]);
  const units=[1,2,3].map(id=>({id,hp:50,x:id,z:0,type:'cavalry'}));
  function run(t,count) {
    context.currentTime=t;
    for (const unit of units.slice(0,count)) unit.z+=.19;
    audio.updateBattleAudio({time:t,units});
    return sources.filter(s=>s.buffer.getChannelData(0).length===recordings.riders[0].length).length;
  }
  run(0,0);
  assert.equal(run(.05,2),0);
  assert.equal(run(.1,3),1);
  assert.equal(run(.15,3),1);
  for (let i=4;i<45;i++) assert.equal(run(i/20,0),1);
});

test('catapult wheels track movement without boot steps and fade before the shot',()=>{
  const {audio,context,sources,gains}=audioScene();
  audio.setActive(true);
  audio.setListener({x:0,z:0},1,4,[]);
  const unit={id:1,type:'catapult',hp:160,x:0,z:0};
  function advance(time,x) {
    unit.x=x;
    context.currentTime=time;
    audio.updateBattleAudio({time,units:[unit]});
  }
  advance(0,0);
  advance(.1,.06);
  const wheel=sources.at(-1), slow=wheel.playbackRate.value;
  assert.ok(wheel.loop);
  assert.equal(wheel.buffer.getChannelData(0).length,recordings.wheels[0].length);
  for (let i=2;i<=18;i++) advance(i/10,.06+(i-1)*.115);
  assert.equal(sources.length,4);
  assert.ok(wheel.playbackRate.value>slow);
  unit.siegeAt=1.9;
  advance(1.9,unit.x);
  assert.equal(wheel.output.gain.value,0);
  assert.ok(wheel.stopAt>1.9 && wheel.stopAt<2.1);
  advance(2,unit.x);
  assert.equal(sources.length,5);
  assert.equal(sources.at(-1).buffer.getChannelData(0).length,recordings.strain[0].length);
  audio.setActive(false);
  assert.ok(wheel.stopped);
});

test('stone rush follows the actual projectile once through solo and guest playback',()=>{
  const stone={id:1,x:-9,y:2,z:0,vx:15,vy:8,vz:0,start:.2,end:1.4};
  for (const guest of [false,true]) {
    const {audio,context,sources,pans}=audioScene();
    const playback=createGuestPlayback();
    audio.setActive(true);
    audio.setListener({x:0,z:0},1,4,[]);
    let left=false, right=false;
    for (let i=0;i<38;i++) {
      const time=i/20;
      const frame={time,units:[],stones:time>=stone.start && time<1.75 ? [stone] : []};
      if (guest && i%2===0) playback.push(frame);
      const state=guest ? playback.sample(time*1000) : frame;
      context.currentTime=time;
      audio.updateBattleAudio(state);
      if (sources.length===4 && !sources[3].stopped) {
        assert.ok(state.time>=stone.start+.12 && state.time<stone.end);
        left ||= pans.at(-1).value<0;
        right ||= pans.at(-1).value>0;
      }
    }
    assert.ok(left && right);
    assert.equal(sources.length,4);
    assert.equal(sources[3].buffer.getChannelData(0).length,recordings.rush[0].length);
    assert.ok(sources[3].playbackRate.value>1 && sources[3].stopped);
  }
});
