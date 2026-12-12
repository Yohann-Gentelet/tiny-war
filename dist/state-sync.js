// Both duel transports deliver messages reliably and in order. A full update also
// lets the guest recover if a delta has no matching predecessor.
const fullUpdateInterval = 20;

export function createStateSender() {
  let revision=0, fields=new Map(), units=new Map();
  return {
    reset() {
      revision=0;
      fields.clear();
      units.clear();
    },
    update(round,game) {
      const base=revision++;
      const full=base%fullUpdateInterval===0;
      const nextFields=new Map(), set={};
      const nextUnits=new Map(), changed=[], removed=[];
      for (const [key,value] of Object.entries(game)) {
        if (key==='units' || value===undefined) continue;
        const encoded=JSON.stringify(value);
        nextFields.set(key,encoded);
        if (!full && fields.get(key)!==encoded) set[key]=value;
      }
      for (const unit of game.units) {
        const previous=units.get(unit.id);
        if (full || !previous) {
          const record={};
          for (const key of Object.keys(unit)) if (unit[key]!==undefined) record[key]=unit[key];
          nextUnits.set(unit.id,record);
          if (!full) changed.push([unit.id,record]);
          continue;
        }
        let patch, unset;
        // Unit records contain scalars. Keep the prior values when the host mutates its units in place.
        for (const key of Object.keys(unit)) {
          const value=unit[key];
          if (value!==undefined && previous[key]!==value) (patch??={})[key]=previous[key]=value;
        }
        for (const key of Object.keys(previous)) {
          if (unit[key]!==undefined) continue;
          (unset??=[]).push(key);
          delete previous[key];
        }
        if (patch || unset) changed.push([unit.id,patch??{},...(unset ? [unset] : [])]);
        nextUnits.set(unit.id,previous);
      }
      if (!full) for (const id of units.keys()) if (!nextUnits.has(id)) removed.push(id);
      const unset=[...fields.keys()].filter(key=>!nextFields.has(key));
      fields=nextFields;
      units=nextUnits;
      if (full) return {type:'state',round,revision,game};
      return {type:'state-delta',round,revision,base,set,unset,changed,removed};
    }
  };
}

export function createStateReceiver() {
  let revision=0, state, units=new Map();
  return {
    reset() {
      revision=0;
      state=undefined;
      units.clear();
    },
    update(message) {
      if (!Number.isSafeInteger(message.revision) || message.revision<=revision) return;
      if (message.type==='state') {
        state=message.game;
        units=new Map(state.units.map(unit=>[unit.id,unit]));
      } else {
        if (!state || message.base!==revision || message.revision!==revision+1
          || !Array.isArray(message.removed) || !Array.isArray(message.changed) || !Array.isArray(message.unset)) return;
        for (const id of message.removed) units.delete(id);
        // The simulation appends new ids and preserves the order of surviving units.
        // A troop that comes back into sight keeps its place, which follows its id.
        let last=-Infinity, returned=false;
        for (const id of units.keys()) last=Math.max(last,id);
        for (const [id,patch,unset] of message.changed) {
          if (!units.has(id) && id<last) returned=true;
          const unit={...units.get(id),...patch};
          for (const key of unset??[]) delete unit[key];
          units.set(id,unit);
        }
        if (returned) units=new Map([...units].sort(([a],[b])=>a-b));
        state={...state,...message.set,units:[...units.values()]};
        for (const key of message.unset) delete state[key];
      }
      revision=message.revision;
      return state;
    }
  };
}
