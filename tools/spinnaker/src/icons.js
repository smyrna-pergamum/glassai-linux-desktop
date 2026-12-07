// Lucide icons (ISC license) rendered as inline SVG strings.
import * as L from 'lucide';

const pascal = (name) => name.split('-').map((p) => p[0].toUpperCase() + p.slice(1)).join('');

export function icon(name, size = 18, stroke = 2) {
  const node = L[pascal(name)] || L.icons?.[pascal(name)] || L.Circle;
  const kids = node.map(([tag, attrs]) => `<${tag} ${Object.entries(attrs).map(([k, v]) => `${k}="${v}"`).join(' ')}/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${kids}</svg>`;
}
