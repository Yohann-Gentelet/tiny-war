const sampleRate=22050;
const tau=2*Math.PI;
const loopFadeSeconds=.18;

function randomNoise(seed) {
  return ()=>{
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return seed/2**31-1;
  };
}

function gusts(noise,seconds,follow) {
  let gust=0, next=0, target=0;
  return time=>{
    if (time>=next) {
      target=noise();
      next=time+seconds*(1+.65*noise());
    }
    gust+=follow*(target-gust);
    return gust;
  };
}

function wind(seed) {
  const noise=randomNoise(seed);
  // Filtered turbulence with irregular gusts, following Lyons, Hart and Raspet (2021).
  const gust=gusts(noise,3.8,.000064);
  let low=0, mid=0;
  return time=>{
    const sample=noise();
    low+=.032*(sample-low);
    mid+=.13*(sample-mid);
    const flow=gust(time);
    return (.58+.18*flow)*(2.45*low+(.77+.27*flow)*(mid-low)+.026*(sample-mid));
  };
}

function rain(seed) {
  const noise=randomNoise(seed);
  let low=0, high=0, impact=0, splash=0;
  return ()=>{
    const sample=noise();
    low+=.13*(sample-low);
    high+=.54*(sample-high);
    // Airborne drop measurements distinguish the initial contact from the splash.
    if (sample>.995) {
      const size=Math.abs(noise());
      impact+=.25+.43*size;
      splash+=.09+.35*size;
    }
    impact*=.88;
    splash*=.983;
    return .17*low+(.86+splash)*(high-low)+(.17+impact)*(sample-high);
  };
}

function leaves(seed) {
  const noise=randomNoise(seed);
  let low=0, mid=0, high=0, flutter=0;
  return ()=>{
    const sample=noise();
    // Komatsu et al. measured a stable 100 Hz to 1 kHz band across six kinds of trees.
    low+=.028*(sample-low);
    mid+=.23*(sample-mid);
    high+=.53*(sample-high);
    flutter+=.0025*(sample-flutter);
    // Keep fine leaf flutter in the texture. The moving wind field sets the larger swells.
    return (.63+.85*flutter)*(1.64*(mid-low)+.75*(high-mid)+.25*(sample-high));
  };
}

function river(seed) {
  const noise=randomNoise(seed);
  let low=0, mid=0, ripple=0, phase=0, pitch=0, rippleStart=0, nextRipple=0;
  return time=>{
    const sample=noise();
    low+=.048*(sample-low);
    mid+=.23*(sample-mid);
    // Let each soft ripple rise and fall over a steady flow.
    if (time>=nextRipple) {
      ripple=.027+.012*noise();
      phase=0;
      pitch=620+170*noise();
      rippleStart=time;
      nextRipple=time+.66+.39*noise();
    }
    phase+=tau*pitch/sampleRate;
    pitch*=.99994;
    const age=time-rippleStart;
    const surface=ripple*Math.min(1,age/.025)*Math.sin(phase);
    ripple*=.9992;
    return .66*low+.34*(mid-low)+.024*(sample-mid)+surface;
  };
}

function loop(context,seconds,channels,sampler,seed,fadeSeconds=loopFadeSeconds) {
  const frames=seconds*sampleRate, fade=Math.round(fadeSeconds*sampleRate);
  const buffer=context.createBuffer(channels,frames,sampleRate);
  for (let channel=0;channel<channels;channel++) {
    const sample=sampler(seed+channel*3203), data=buffer.getChannelData(channel);
    for (let frame=0;frame<frames;frame++) data[frame]=sample(frame/sampleRate);
    // Continue the noise past the end and crossfade that tail into the start of the loop.
    for (let frame=0;frame<fade;frame++) {
      const angle=Math.PI/2*frame/(fade-1);
      data[frame]=sample((frames+frame)/sampleRate)*Math.cos(angle)+data[frame]*Math.sin(angle);
    }
  }
  return buffer;
}

export function makeAmbience(context) {
  return {
    wind:loop(context,16,2,wind,61439),
    rain:loop(context,11,2,rain,80387),
    leaves:loop(context,24,1,leaves,27457,1.35)
  };
}

export function makeRiverAmbience(context) {
  return loop(context,18,1,river,46073,.8);
}

// Following Dayeh et al. and Fineberg et al., rolls represent separated arrivals. Each gives
// an onset and decay in seconds, along with its strength. Rolls come from
// sound arriving from different parts of the lightning channel and from reflections.
const thunderProfiles=[
  // Sharp crack.
  {seconds:3.8,bassHz:114,rise:.07,
    cracks:[[0,1.1,.045],[.13,.28,.055]],
    rolls:[[0,.78,.28],[.29,.38,.48],[1.04,.25,.58]]},
  // Double clap.
  {seconds:4.9,bassHz:88,rise:.10,
    cracks:[[0,.83,.065],[.26,.86,.089],[.54,.31,.095]],
    rolls:[[0,.54,.42],[.31,.91,.49],[1.15,.43,.65],[2.14,.26,.68]]},
  // Rolling thunder.
  {seconds:6.8,bassHz:65,rise:.23,
    cracks:[[0,.30,.12],[.57,.18,.16],[1.15,.12,.14]],
    rolls:[[0,.43,.67],[.51,.74,.7],[1.27,.82,.84],[2.21,.52,.92],[3.62,.31,1.05]]},
  // Deep rumble.
  {seconds:7.6,bassHz:43,rise:.36,
    cracks:[[0,.13,.17],[.82,.07,.22]],
    rolls:[[0,.49,1.08],[.79,.78,1.35],[2.18,.57,1.27],[3.57,.35,1.36]]}
];
const variationsPerProfile=3;
export const thunderVariantCount=thunderProfiles.length*variationsPerProfile;

function thunderEnvelope(frames,arrivals,rise,stretch,noise) {
  const envelope=new Float32Array(frames);
  for (const [at,strength,decay] of arrivals) {
    const start=Math.round(at*sampleRate*stretch*(1+.09*noise()));
    const falloff=Math.exp(-1/(decay*sampleRate*stretch));
    const riseFrames=rise*sampleRate*stretch;
    let level=strength*(1+.14*noise());
    for (let frame=start;frame<frames && level>.0005;frame++) {
      envelope[frame]+=level*Math.min(1,(frame-start)/riseFrames);
      level*=falloff;
    }
  }
  return envelope;
}

export function makeThunder(context,variant) {
  const profile=thunderProfiles[Math.floor(variant/variationsPerProfile)];
  const noise=randomNoise(2753+variant*68123);
  const stretch=[.9,1,1.12][variant%variationsPerProfile];
  const seconds=profile.seconds*stretch;
  const buffer=context.createBuffer(1,Math.round(seconds*sampleRate),sampleRate);
  const data=buffer.getChannelData(0);
  const cracks=thunderEnvelope(data.length,profile.cracks,.006,stretch,noise);
  const rolls=thunderEnvelope(data.length,profile.rolls,profile.rise,stretch,noise);
  const bassRate=tau*profile.bassHz/(sampleRate*stretch);
  const bassSmoothing=1-Math.exp(-bassRate), rollSmoothing=1-Math.exp(-5*bassRate);
  let sub=0, bass=0, low=0, mid=0, rollBody=0;
  for (let frame=0;frame<data.length;frame++) {
    const time=frame/sampleRate, sample=noise();
    sub+=.0065*(sample-sub);
    bass+=bassSmoothing*(sample-bass);
    low+=.069*(sample-low);
    mid+=.38*(sample-mid);
    rollBody+=rollSmoothing*(8.1*sub+6.6*(bass-sub)+2.3*(low-bass)-rollBody);
    const body=rolls[frame]*rollBody;
    const attack=cracks[frame]*(2.65*(low-bass)+2.35*(mid-low)+.32*(sample-mid));
    data[frame]=Math.tanh(body+attack)*Math.min(1,(seconds-time)/.8);
  }
  return buffer;
}
