// Always use the secure address on the live site
if (location.protocol === 'http:' && location.hostname === 'knowtoeat.com') location.replace('https:' + location.href.slice(5));
try { document.documentElement.dataset.theme = localStorage.theme || 'dark'; } catch {}
