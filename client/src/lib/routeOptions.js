export const routeColors = ['#2563eb', '#e77908', '#9333ea'];

export function routeLabel(index, replay=false) {
  return replay ? 'Saved route' : index===0 ? 'Fastest estimate' : 'Alternative '+index;
}
