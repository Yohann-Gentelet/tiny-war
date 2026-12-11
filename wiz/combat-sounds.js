const sampleRate=22050;
const tau=2*Math.PI;

// Resonant frequencies, decay times and weights form a simplified contact model.
// Giordano and McAdams (2006) found that decay helps listeners identify struck materials.
const surfaces={
  metal:{bright:.78,modes:[[680,.11,.38],[1235,.085,.29],[1970,.068,.19],[3130,.044,.10]]},
  stone:{bright:.64,modes:[[462,.034,.31],[1095,.026,.26],[2370,.015,.15]]},
  wood:{bright:.47,modes:[[198,.051,.47],[385,.040,.28],[703,.025,.14]]},
  cloth:{bright:.23,modes:[[102,.028,.43],[221,.015,.24]]},
  earth:{bright:.32,modes:[[145,.025,.43],[277,.014,.19]]}
};

function contactProfiles(level,duration,decay,body) {
  return Object.fromEntries(Object.entries(surfaces).map(([name,surface])=>[
    name,{...surface,level,duration,decay,body}
  ]));
}

const melee=contactProfiles(.19,.28,.022,1);
const landing=contactProfiles(.15,.16,.012,.67);
// Acoustic measurements of bow release show a short impulse and a decaying bow/string vibration.
const release={level:.15,duration:.42,decay:.014,body:.83,bright:.32,
  modes:[[105,.105,.48],[218,.076,.27],[334,.046,.16],[576,.026,.085]]};
export const arrowWhistle={level:.085,duration:.13};

export function combatSound({kind,material}) {
  if (kind==='melee') return melee[material]??melee.cloth;
  if (kind==='arrowLanding') return landing[material]??landing.earth;
  if (kind==='arrowRelease') return release;
}

export function makeCombatBuffer(context,sound,variant) {
  const buffer=context.createBuffer(1,Math.round(sound.duration*sampleRate),sampleRate);
  const samples=buffer.getChannelData(0);
  const tuning=.92+variant*.04;
  if (sound===arrowWhistle) {
    let phase=0, air=0;
    for (let frame=0;frame<samples.length;frame++) {
      const progress=frame/(samples.length-1);
      const pitch=(3050-1400*progress**.75)*tuning;
      phase+=tau*pitch/sampleRate;
      const noise=Math.random()*2-1;
      air+=.24*(noise-air);
      const whistle=Math.sin(phase)+.22*Math.sin(phase*1.17);
      const envelope=Math.sin(Math.PI*progress)**1.5*(1-.55*progress);
      samples[frame]=(.63*whistle+.34*(noise-air))*envelope;
    }
    return buffer;
  }
  for (const [frequency,decay,strength] of sound.modes) {
    const omega=tau*frequency*tuning/sampleRate;
    const loss=Math.exp(-1/(decay*sampleRate));
    let envelope=strength*sound.body;
    for (let frame=0;frame<samples.length;frame++) {
      samples[frame]+=Math.sin(omega*frame)*envelope;
      envelope*=loss;
    }
  }
  let low=0, mid=0, previous=0;
  for (let frame=0;frame<samples.length;frame++) {
    const time=frame/sampleRate, noise=Math.random()*2-1;
    low+=.055*(noise-low);
    mid+=.36*(noise-mid);
    const impact=(1.35*low+sound.bright*(mid-low)+.14*sound.bright*(noise-previous))*Math.exp(-time/sound.decay);
    const envelope=Math.min(1,time/.0018,(sound.duration-time)/.032);
    samples[frame]=Math.tanh(samples[frame]+impact)*envelope;
    previous=noise;
  }
  return buffer;
}
