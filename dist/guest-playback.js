// The host sends a snapshot every 100 ms. Buffer a little extra time for jitter.
const buffer = .15;
const maxSnapshots = 6;

export function createGuestPlayback() {
  const snapshots = [];
  let time, lastFrame, view, viewSource;

  function reset() {
    snapshots.length=0;
    time=lastFrame=view=viewSource=undefined;
  }

  return {
    push(state) {
      const last=snapshots.at(-1);
      if (last && state.time<last.state.time) return;
      if (last && state.phase!==last.state.phase) reset();
      const units = new Map(state.units.map(unit=>[unit.id,unit]));
      // Immediate order updates can share the latest simulation timestamp.
      if (state.time===last?.state.time) snapshots.pop();
      snapshots.push({state,units});
      if (snapshots.length>maxSnapshots) snapshots.shift();
    },
    reset,
    sample(now) {
      if (!snapshots.length) return;
      const latest=snapshots.at(-1).state.time;
      if (time===undefined) time=latest-buffer;
      const elapsed=Math.max(0,(now-(lastFrame??now))/1000);
      lastFrame=now;
      // Recover gradually from clock drift and quickly from a suspended tab.
      const lead=latest-time;
      const speed=lead<.075 ? .95 : lead>.175 ? 1.05 : 1;
      time=Math.min(latest,Math.max(latest-2*buffer,time+elapsed*speed));
      while (snapshots.length>1 && snapshots[1].state.time<=time) snapshots.shift();
      const [{state:from},to]=snapshots;
      if (viewSource!==from) {
        viewSource=from;
        view={...from,units:from.units.map(unit=>({...unit}))};
      }
      view.time=Math.max(from.time,time);
      // The next snapshot can contain contacts that occurred between simulation snapshots.
      const sounds=to?.state.combatSounds??from.combatSounds;
      if (sounds) view.combatSounds=sounds;
      else if (view.combatSounds) delete view.combatSounds;
      // The stone carries its launch and contact timestamps between snapshots.
      const stones=to?.state.stones??from.stones;
      if (stones) view.stones=stones;
      if (to) {
        const fraction=(view.time-from.time)/(to.state.time-from.time);
        for (const [i,start] of from.units.entries()) {
          const end=to.units.get(start.id);
          if (!end) continue;
          const unit=view.units[i];
          unit.x=start.x+(end.x-start.x)*fraction;
          unit.z=start.z+(end.z-start.z)*fraction;
          const turn=end.heading-start.heading;
          if (turn) unit.heading=start.heading+Math.atan2(Math.sin(turn),Math.cos(turn))*fraction;
          if (start.type==='catapult' && start.siegeAt===undefined && end.siegeAt<=view.time) unit.siegeAt=end.siegeAt;
        }
      }
      return view;
    }
  };
}
