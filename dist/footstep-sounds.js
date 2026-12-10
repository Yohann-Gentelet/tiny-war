const sampleRate=22050;
const tau=2*Math.PI;
export const footstepVariants=12;

// Surface contacts combine a pressure transient with small friction, fracture or splash events.
// See Turchet (2016), Applied Acoustics, doi:10.1016/j.apacoust.2015.05.013.
const surfaces={
  earth:{firmness:.36,particles:18,pitch:780,texture:.43,cutoff:1200,level:.9},
  grass:{firmness:.15,particles:27,pitch:530,texture:.40,cutoff:780,level:.69},
  gravel:{firmness:.63,particles:23,pitch:1490,texture:.72,cutoff:1900,level:.94},
  snow:{firmness:.15,particles:37,pitch:850,texture:.53,cutoff:1060,level:.76},
  mud:{firmness:.12,particles:14,pitch:480,texture:.37,cutoff:760,level:.78},
  water:{firmness:.07,particles:31,pitch:1120,texture:.72,cutoff:1380,level:.85}
};

function randomSource(seed) {
  return ()=>{
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return seed/2**32;
  };
}

function pressure(samples,at,force,attack,decay,firmness,random) {
  const first=Math.round(at*sampleRate), frames=Math.min(samples.length-first,Math.ceil(5*decay*sampleRate));
  let low=0, mid=0, edge=0;
  for (let frame=0;frame<frames;frame++) {
    const time=frame/sampleRate, noise=2*random()-1;
    low+=.032*(noise-low);
    mid+=.137*(noise-mid);
    edge+=.49*(noise-edge);
    const body=3.15*low+1.15*(mid-low);
    const contact=1.2*(edge-mid)+.22*(noise-edge);
    const envelope=Math.min(1,time/attack)*Math.exp(-time/decay);
    samples[first+frame]+=force*envelope*(body+firmness*contact);
  }
}

function resonance(samples,at,frequency,loss,level) {
  const first=Math.round(at*sampleRate), frames=Math.min(samples.length-first,Math.ceil(5*loss*sampleRate));
  const radians=tau*frequency/sampleRate, falloff=Math.exp(-1/(loss*sampleRate));
  let amplitude=level;
  for (let frame=0;frame<frames;frame++) {
    samples[first+frame]+=Math.sin(radians*frame)*amplitude;
    amplitude*=falloff;
  }
}

function scatter(samples,at,span,ground,level,random) {
  const count=Math.round(ground.particles*(.70+.55*random()));
  for (let grain=0;grain<count;grain++) {
    const time=at+span*random()**1.65;
    const frequency=ground.pitch*(.52+1.54*random());
    const decay=.0012+.0042*random();
    const weight=level*ground.texture*(.18+.82*random()**2);
    resonance(samples,time,frequency,decay,weight);
  }
}

function bootStep(samples,ground,material,random) {
  const effort=.78+.38*random();
  const roll=.047+.050*random();
  const toeForce=.23+.32*random();
  pressure(samples,0,effort,.005+.004*random(),.019+.013*random(),ground.firmness,random);
  pressure(samples,roll,effort*toeForce,.009,.023+.010*random(),ground.firmness*.55,random);
  scatter(samples,.004,.046,ground,.20*effort,random);
  scatter(samples,roll+.009,.064+.035*random(),ground,.16*effort,random);
  if (material==='mud' || material==='water') {
    const wet=material==='water';
    scatter(samples,.026,.097,ground,wet ? .24 : .13,random);
    const releasePitch=wet ? 330+240*random() : 140+96*random();
    resonance(samples,roll+.032,releasePitch,wet ? .011 : .009,effort*(wet ? .17 : .12));
  }
}

function hoofStep(samples,ground,material,paired,random) {
  const weight=.89+.32*random();
  const contacts=paired ? [0,.009+.011*random()] : [0];
  for (const [index,at] of contacts.entries()) {
    const strength=weight*(index ? .49+.22*random() : 1);
    const body=152+65*random();
    pressure(samples,at,strength,.0025+.002*random(),.016+.007*random(),ground.firmness+.13,random);
    resonance(samples,at,body,.018,strength*(.32+.19*ground.firmness));
    resonance(samples,at,body*(1.70+.34*random()),.007,strength*(.085+.10*ground.firmness));
    scatter(samples,at+.002,.050,ground,strength*.14,random);
  }
  if (material==='water') scatter(samples,.017,.106,ground,.29,random);
  else if (material==='mud') scatter(samples,.043,.061,ground,.18,random);
}

export function makeFootstepBuffer(context,sound,variant,material) {
  const ground=surfaces[material]??surfaces.earth;
  const random=randomSource(22343+Math.imul(variant+1,81239)+ground.pitch*17);
  const hoof=sound.kind!=='boot';
  const duration=(hoof ? .18 : .22)+.032*random();
  const buffer=context.createBuffer(1,Math.round(duration*sampleRate),sampleRate);
  const samples=buffer.getChannelData(0);
  if (hoof) hoofStep(samples,ground,material,sound.kind==='pairedHooves',random);
  else bootStep(samples,ground,material,random);
  const weight=ground.level*(.92+.18*random());
  // Soft ground absorbs the bright edge of both boots and hooves.
  const damping=1-Math.exp(-tau*ground.cutoff/sampleRate);
  let low=0, softened=0;
  for (let frame=0;frame<samples.length;frame++) {
    low+=damping*(samples[frame]-low);
    softened+=damping*(low-softened);
    const fade=Math.min(1,frame/(.001*sampleRate),(samples.length-1-frame)/(.024*sampleRate));
    samples[frame]=Math.tanh(softened*weight)*fade;
  }
  return buffer;
}
