// Menu and theme buttons on the plain pages. The map has its own versions in app.js.
const $ = s => document.querySelector(s);
$('#menu').onclick = () => $('#menu').setAttribute('aria-expanded', !document.body.classList.toggle('slim'));
$('#theme').onclick = () => { const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = t; try { localStorage.theme = t; } catch {} };
