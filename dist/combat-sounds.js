// Mono 24 kHz PCM16. Each entry gives the take count and duration in ms,
// in file order. All fades are baked into the takes. See battlefield-credits.md.
const layout={
  steel:[8,560], shield:[4,480], heavy:[5,640],
  bow:[3,350], flight:[3,200], arrow:[4,300], deflect:[3,340],
  sling:[3,970],
  fight:[5,3400], cry:[4,2400], effort:[8,720], riders:[3,1900],
  earth:[4,335], grass:[4,335], mud:[4,335], gravel:[4,335], snow:[4,335], water:[4,470],
  hoof:[6,145], pair:[6,186], splash:[4,320],
  groundHit:[3,1680], wheels:[3,1960], strain:[3,1000], rush:[3,1500],
  marchHorn:[3,1460], attackHorn:[3,1290], drum:[3,350], drumAccent:[3,490],
  villageStep:[4,300]
};

export function splitRecordings(bytes) {
  const bank={};
  let offset=0;
  for (const [name,[count,ms]] of Object.entries(layout)) {
    bank[name]=Array.from({length:count},()=>{
      const pcm=new Int16Array(bytes,offset,ms*24);
      offset+=pcm.byteLength;
      return pcm;
    });
  }
  if (offset!==bytes.byteLength) throw new Error('Battlefield recording index mismatch');
  return bank;
}

export async function loadRecordings() {
  const response=await fetch(new URL('./battlefield.pcm?v=village-steps1',import.meta.url));
  if (!response.ok) throw new Error(`Battlefield audio HTTP ${response.status}`);
  return splitRecordings(await response.arrayBuffer());
}

export function clipBuffer(context,pcm) {
  const buffer=context.createBuffer(1,pcm.length,24000);
  const channel=buffer.getChannelData(0);
  for (let i=0;i<pcm.length;i++) channel[i]=pcm[i]/32768;
  return buffer;
}

export function combatSound({kind,material}) {
  switch (kind) {
    case 'melee': return material==='metal' ? 'steel' : 'shield';
    case 'mounted': return 'heavy';
    case 'arrowRelease': return 'bow';
    case 'arrowLanding': return material==='metal' ? 'deflect' : 'arrow';
    case 'stoneRelease': return 'sling';
    case 'stoneLanding': return 'groundHit';
  }
}
