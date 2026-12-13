const terrain=new Set(['earth','grass','gravel','snow','mud','water']);

export function footstepSound(mounted,paired,surface) {
  if (!mounted) return terrain.has(surface) ? surface : 'earth';
  if (surface==='water') return 'splash';
  return paired ? 'pair' : 'hoof';
}
