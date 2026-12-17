import {makeAmbience,makeRiverAmbience,makeThunder,thunderVariantCount} from './weather-sounds.js?v=optimization1';
import {windGustAt} from './weather-art.js?v=horse-archer1';
import {createTroopAudio} from './troop-audio.js?v=horse-archer1';

const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
const treeRange=25;
const maxStrikeAge=.6;
const maxSpatialPan=.45, minPanHalfWidth=24;
export const weatherVolumeScale=Object.freeze({master:1,combat:1,movement:1,wind:.1,rain:.1,trees:.1,thunder:.6,rivers:.16});

function riverAtListener(river,focus,zoom,panAt) {
  const range=38+28/zoom;
  let closest=0, total=0, balance=0;
  for (const path of river.paths) {
    let bankDistance=Infinity, offset=0;
    for (let i=1;i<path.length;i++) {
      const start=path[i-1], end=path[i];
      const dx=end.x-start.x, dz=end.z-start.z;
      const x=focus.x-start.x, z=focus.z-start.z;
      const t=clamp((x*dx+z*dz)/(dx*dx+dz*dz),0,1);
      const sideX=t*dx-x, sideZ=t*dz-z;
      const halfWidth=start.halfWidth+(end.halfWidth-start.halfWidth)*t;
      const distance=Math.hypot(sideX,sideZ)-halfWidth;
      if (distance>=bankDistance) continue;
      bankDistance=distance;
      offset=sideX;
    }
    const distance=Math.hypot(Math.max(0,bankDistance),focus.y-river.level);
    const strength=clamp(1-distance/range,0,1)**2;
    closest=Math.max(closest,strength);
    total+=strength;
    balance+=strength*panAt(offset,distance);
  }
  const zoomLevel=clamp((zoom-1)/2.5,0,1);
  // Both arms contribute to stereo placement. The louder arm sets the level at a junction.
  return {gain:closest*(.35+.65*zoomLevel),pan:total ? balance/total : 0,
    cutoff:700+closest*(1400+2600*zoomLevel)};
}

export function createWeatherAudio(AudioContextClass=globalThis.AudioContext??globalThis.webkitAudioContext,recordings) {
  const available=typeof AudioContextClass==='function';
  const voices=new Set(), thunderBuffers=[];
  let context, master, layers, riverBed, riverMix, troopAudio, troopChannels, active=false, lastThunder;
  let remainingThunder=[];
  let rain=0, storm=0, windTime=0, lastTreeSample=-Infinity;
  let treeGain=0, treeWeight=0, treeCutoff=1000;
  const nearbyTrees=[];
  const volume={...weatherVolumeScale};
  let listener={x:0,y:0,z:0}, right=1, listenerZoom=1, panHalfWidth=32;

  function panAt(lateralOffset,distance) {
    return maxSpatialPan*right*(lateralOffset/Math.max(panHalfWidth,distance));
  }

  function panNode() {
    return typeof context.createStereoPanner==='function' ? context.createStereoPanner() : null;
  }

  function bed(buffer,spatial=false) {
    const source=context.createBufferSource(), gain=context.createGain();
    const pan=spatial ? panNode() : null;
    const filter=spatial ? context.createBiquadFilter() : null;
    gain.gain.value=0;
    source.buffer=buffer;
    source.loop=true;
    if (filter) {
      filter.type='lowpass';
      filter.frequency.value=1000;
      source.connect(filter).connect(gain);
    } else source.connect(gain);
    if (pan) gain.connect(pan).connect(master);
    else gain.connect(master);
    source.start();
    return {gain,pan,filter};
  }

  function setBedLevel(layer,level,now,smoothing) {
    if (level===layer.level) return;
    layer.level=level;
    layer.gain.gain.setTargetAtTime(level,now,smoothing);
  }

  function updateTreeMix(now) {
    lastTreeSample=windTime;
    let strength=0, balance=0;
    for (const {x,z,weight,pan} of nearbyTrees) {
      // Keep a soft breeze between gusts, then let each moving front swell its own trees.
      const rustle=weight*(.28+1.23*windGustAt(x,z,windTime));
      strength+=rustle;
      balance+=rustle*pan;
    }
    const leaves=layers.leaves;
    const swell=treeWeight ? strength/treeWeight : 0;
    const pan=strength ? balance/strength : 0;
    const cutoff=treeCutoff*(.83+.24*swell);
    setBedLevel(leaves,volume.trees*treeGain*(.22+.05*storm)*swell,now,.11);
    if (leaves.pan && leaves.panTarget!==pan) {
      leaves.panTarget=pan;
      leaves.pan.pan.setTargetAtTime(pan,now,.16);
    }
    if (leaves.cutoffTarget!==cutoff) {
      leaves.cutoffTarget=cutoff;
      leaves.filter.frequency.setTargetAtTime(cutoff,now,.16);
    }
  }

  function updateBeds() {
    if (!layers) return;
    const now=context.currentTime;
    const {wind,rain:rainBed}=layers;
    setBedLevel(wind,volume.wind*(.26+.1*storm),now,.25);
    setBedLevel(rainBed,volume.rain*rain*(.34+.16*storm),now,.18);
    updateTreeMix(now);
  }

  function updateRiverMix() {
    if (!master) return;
    const level=volume.rivers*(riverMix?.gain??0);
    if (level && !riverBed) riverBed=bed(makeRiverAmbience(context),true);
    if (!riverBed) return;
    const now=context.currentTime;
    setBedLevel(riverBed,level,now,.18);
    if (!level) return;
    riverBed.pan?.pan.setTargetAtTime(riverMix.pan,now,.17);
    riverBed.filter.frequency.setTargetAtTime(riverMix.cutoff,now,.17);
  }

  function spatializeThunder(voice) {
    const {x,y,z}=voice.position;
    const dx=x-listener.x, dz=z-listener.z;
    const distance=Math.hypot(dx,y-listener.y,dz);
    const now=context.currentTime;
    voice.gain.gain.setTargetAtTime(volume.thunder*.79/(1+(distance/124)**1.65),now,.09);
    voice.filter.frequency.setTargetAtTime(270+4900/(1+(distance/68)**2),now,.09);
    voice.pan?.pan.setTargetAtTime(panAt(dx,Math.max(90,distance)),now,.09);
  }

  function nextThunderVariant() {
    if (!remainingThunder.length) {
      remainingThunder=Array.from({length:thunderVariantCount},(_,index)=>index);
      for (let index=remainingThunder.length-1;index>0;index--) {
        const other=Math.floor(Math.random()*(index+1));
        [remainingThunder[index],remainingThunder[other]]=[remainingThunder[other],remainingThunder[index]];
      }
      const last=remainingThunder.length-1;
      if (remainingThunder[last]===lastThunder) {
        [remainingThunder[0],remainingThunder[last]]=[remainingThunder[last],remainingThunder[0]];
      }
    }
    lastThunder=remainingThunder.pop();
    return lastThunder;
  }

  function reset() {
    troopAudio?.reset();
    for (const {source} of voices) source.stop();
    voices.clear();
  }

  return {
    available,
    unlock() {
      if (!available || context?.state==='running') return;
      try {
        if (!context) {
          context=new AudioContextClass();
          master=context.createGain();
          master.gain.value=active ? volume.master : 0;
          master.connect(context.destination);
          const buffers=makeAmbience(context);
          layers={wind:bed(buffers.wind),rain:bed(buffers.rain),leaves:bed(buffers.leaves,true)};
          troopChannels={combat:context.createGain(),movement:context.createGain()};
          for (const [name,channel] of Object.entries(troopChannels)) {
            channel.gain.value=volume[name];
            channel.connect(master);
          }
          troopAudio=createTroopAudio(context,troopChannels,recordings);
          updateBeds();
          updateRiverMix();
        }
        context.resume().catch(()=>{});
      } catch { /* Audio availability should never interrupt play. */ }
    },
    setActive(enabled) {
      if (enabled===active) return;
      active=enabled;
      if (master) master.gain.setTargetAtTime(active ? volume.master : 0,context.currentTime,.08);
      if (!active) reset();
    },
    setVolumes(levels) {
      for (const layer of Object.keys(weatherVolumeScale)) {
        if (Number.isFinite(levels[layer])) volume[layer]=levels[layer]*weatherVolumeScale[layer];
      }
      if (master && active) master.gain.setTargetAtTime(volume.master,context.currentTime,.08);
      if (troopChannels) for (const [name,channel] of Object.entries(troopChannels)) {
        channel.gain.setTargetAtTime(volume[name],context.currentTime,.025);
      }
      updateBeds();
      updateRiverMix();
      for (const voice of voices) spatializeThunder(voice);
    },
    setWeather(rainAmount,stormAmount,seconds=windTime) {
      windTime=seconds;
      if (rain===rainAmount && storm===stormAmount) {
        if (active && layers && nearbyTrees.length && windTime-lastTreeSample>=.04) updateTreeMix(context.currentTime);
        return;
      }
      rain=rainAmount;
      storm=stormAmount;
      updateBeds();
    },
    setListener(focus,screenRight,zoom,trees,viewHalfWidth=32/zoom,river) {
      if (!available) return;
      listener={x:focus.x,y:focus.y,z:focus.z};
      right=screenRight;
      listenerZoom=zoom;
      panHalfWidth=Math.max(minPanHalfWidth,viewHalfWidth);
      // The orthographic camera has a fixed physical height, so zoom supplies the listening height.
      const proximity=clamp((zoom-1.15)/1.65,0,1);
      nearbyTrees.length=0;
      let total=0, distanceTotal=0;
      if (proximity) for (const {x,z,canopy} of trees) {
        const dx=x-focus.x, dz=z-focus.z;
        const distanceSq=dx*dx+dz*dz;
        if (distanceSq>=treeRange**2) continue;
        const weight=canopy*(1-distanceSq/treeRange**2)**2;
        const distance=Math.sqrt(distanceSq);
        nearbyTrees.push({x,z,weight,pan:panAt(dx,distance)});
        total+=weight;
        distanceTotal+=weight*distance;
      }
      treeWeight=total;
      treeGain=proximity*(1-Math.exp(-.4*total));
      // Foliage recordings lose high-frequency detail with distance.
      treeCutoff=total ? 1000+4400*(1-distanceTotal/(total*treeRange))*proximity : 1000;
      updateBeds();
      riverMix=river && riverAtListener(river,focus,zoom,panAt);
      updateRiverMix();
      for (const voice of voices) spatializeThunder(voice);
    },
    isSquadMoving(id) {
      return troopAudio?.isSquadMoving(id)??false;
    },
    orderSignal(sound) {
      if (active && context?.state==='running') troopAudio?.orderSignal(sound);
    },
    updateBattleAudio(state,surfaceAt,village=false) {
      if (active && context?.state==='running') troopAudio?.update(state,listener,listenerZoom,panAt,surfaceAt,village);
    },
    thunder(position,age) {
      if (!active || !layers || context.state!=='running' || age>maxStrikeAge) return;
      const distance=Math.hypot(position.x-listener.x,position.y-listener.y,position.z-listener.z);
      const delay=Math.min(1.65,.18+distance/135);
      const heardAt=context.currentTime+Math.max(0,delay-age);
      const variant=nextThunderVariant();
      const source=context.createBufferSource(), gain=context.createGain(), filter=context.createBiquadFilter();
      const pan=panNode();
      source.buffer=thunderBuffers[variant]??=makeThunder(context,variant);
      filter.type='lowpass';
      filter.Q.value=.15;
      gain.gain.value=0;
      source.connect(filter).connect(gain);
      if (pan) gain.connect(pan).connect(master);
      else gain.connect(master);
      const voice={source,gain,filter,pan,position};
      voices.add(voice);
      source.onended=()=>{
        voices.delete(voice);
        source.disconnect();
        filter.disconnect();
        gain.disconnect();
        pan?.disconnect();
      };
      spatializeThunder(voice);
      source.start(heardAt);
    },
    reset
  };
}
