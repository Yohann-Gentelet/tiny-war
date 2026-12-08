// Structured events are independent of the window and its French presentation.
export function createCombatLog(limit=1000) {
  const entries=new Array(limit);
  let match, head=0, size=0, version=0, generation=0;
  return {
    sync(game) {
      if (game===match) return;
      match=game;
      this.clear();
    },
    record(game,event) {
      this.sync(game);
      entries[head]=event;
      head=(head+1)%limit;
      size=Math.min(limit,size+1);
      version++;
    },
    clear() {
      entries.fill(undefined);
      head=size=0;
      version++;
      generation++;
    },
    get version() { return version; },
    get generation() { return generation; },
    latest() {
      return Array.from({length:size},(_,i)=>entries[(head+limit-1-i)%limit]);
    }
  };
}
