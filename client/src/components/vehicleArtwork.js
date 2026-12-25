// Overhead silhouettes face north. Leaflet owns positioning, the SVG owns heading.
const car = `
  <path fill="#162535" d="M13 12h22v8H13zm0 18h22v8H13z"/>
  <path fill="url(#vehicle-paint)" stroke="#f5fbff" d="M15 9Q15 4 20 3h8q5 1 5 6v30q0 5-5 6h-8q-5 0-5-6Z"/>
  <path fill="#1754a7" d="M17 9l2-3h10l2 3-2 4H19z"/>
  <path fill="#09223c" d="M16 14q8-3 16 0l-2 7H18zm2 18h12l2 6q-8 2-16 0zm-2-13 2 5v6l-2 5zm16 0-2 5v6l2 5z"/>
  <path fill="#9bdcff" d="M17 14q6-2 13 0l-12 4zM12 19h4v2h-5zm20 0h4l1 2h-5z"/>
  <rect x="19" y="22" width="10" height="9" rx="2" fill="#4daaff"/>
  <path stroke="white" stroke-width="2" d="m16 9 3-3m13 3-3-3"/>
  <path stroke="#ff5147" stroke-width="2.5" d="m16 41 4 2m12-2-4 2"/>
`;

const ship = `
  <path fill="#fff" opacity=".55" d="M16 18 9 45l6-7 3 9h12l3-9 6 7-7-27z"/>
  <path fill="#143349" stroke="#e5f8ff" stroke-width="1.4" d="M24 2q9 7 9 18l-1 22H16l-1-22Q15 9 24 2Z"/>
  <path fill="#c84c35" d="m24 5 5 8H19zM17 37h14v4H17z"/>
  <path stroke="#f58a35" stroke-width="4" stroke-dasharray="4 1" d="M19 15v15m10-15v15"/>
  <path stroke="#42a1ce" stroke-width="4" stroke-dasharray="4 1" d="M24 15v15"/>
  <path fill="#fff" d="M15 31h18v3H15zm4 3h10v3H19z"/>
  <path stroke="#203545" d="M18 33h12"/>
`;

const air = `
  <path fill="url(#vehicle-metal)" stroke="#385270" stroke-width=".8" d="M21 16 2 27v3l20-6h4l20 6v-3L27 16Z"/>
  <path fill="#3281cf" d="M10 20h4v6h-4zm24 0h4v6h-4zM2 26l3-2v5H2zm44 0-3-2v5h3z"/>
  <path fill="url(#vehicle-metal)" stroke="#516884" stroke-width=".7" d="M24 1q3 2 3 8v24l7 7v2l-9-2-1 6-1-6-9 2v-2l7-7V9q0-6 3-8Z"/>
  <path fill="#143451" d="M22 8q2-3 4 0v1h-4z"/>
  <path fill="#167de2" d="m24 32 2 7-2 6-2-6z"/>
`;

export function vehicleArtwork(mode) {
  const body = { air, ship, truck: car }[mode];
  return `<svg viewBox="0 0 48 48" aria-hidden="true">
    <defs>
      <linearGradient id="vehicle-paint">
        <stop stop-color="#1751a4"/><stop offset=".25" stop-color="#58bcff"/>
        <stop offset=".72" stop-color="#2684fb"/><stop offset="1" stop-color="#104397"/>
      </linearGradient>
      <linearGradient id="vehicle-metal">
        <stop stop-color="#abc7e2"/><stop offset=".46" stop-color="white"/>
        <stop offset="1" stop-color="#99b8d9"/>
      </linearGradient>
    </defs>${body}</svg>`;
}
