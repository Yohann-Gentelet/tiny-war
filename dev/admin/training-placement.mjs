// The console and paired replays need exactly the same deployment area.
// Keep these adapters independent from combat probes and other admin rules.
function replace(source,before,after) {
  if (source.split(before).length!==2) throw new Error('Ancre de placement absente ou ambiguë : '+before);
  return source.replace(before,after);
}

export function developmentOrders(source) {
  // Only player orders on a solo board get the extra area. Never trust a
  // flag on the incoming command, or change automatic AI deployments.
  return replace(source,'true,{formation,spawn,engineer}]',
    'true,{formation,spawn,engineer,devFreePlacement:game.devFreePlacement}]');
}

export function trainingPlacement(source) {
  for (const [before,after] of [
    ['if (!openGround(team,x,z,s)) return null;',
      `if (options.devFreePlacement
      ? !onField(s,x,z) || insideCastle(s,x,z,0) || terrainBlocked(s,x,z,0)
      : !openGround(team,x,z,s)) return null;`],
    ['const {halfWidth,halfDepth}=battlefieldBounds(s.map), line=deploymentLine(s);',
      `const freeArea=!tower && options.devFreePlacement;
  const {halfWidth,halfDepth}=freeArea ? movementBounds(s.map) : battlefieldBounds(s.map);
  const line=freeArea ? -halfDepth : deploymentLine(s);`],
    ['clamp(Math.abs(z),line+radius+rowMargin', 'clamp(z*side,line+radius+rowMargin'],
    ['if (!onBattlefield(s.map,px,pz,radius) || !clearPlacement(s,px,pz,radius)',
      'if ((!freeArea && !onBattlefield(s.map,px,pz,radius)) || !clearPlacement(s,px,pz,radius)']
  ]) source=replace(source,before,after);
  return source;
}
