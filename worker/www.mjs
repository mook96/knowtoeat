// www.knowtoeat.com -> knowtoeat.com, keeping the rest of the address
export default { fetch(req) { const u = new URL(req.url); return Response.redirect(`https://knowtoeat.com${u.pathname}${u.search}`, 301); } };
