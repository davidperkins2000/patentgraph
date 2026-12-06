// One claim as a force graph. Structural elements are vertices; the claim's own wording labels the edges.
// Layout is seeded and fixed-tick, so a claim always draws the same way. Uses the global d3.
const W = 1000, H = 700;

function wrap(sel, text, width = 30) {
  const lines = [''];
  for (const w of text.split(/\s+/)) {
    if (lines.at(-1) && (lines.at(-1) + ' ' + w).length > width) lines.push(w); else lines[lines.length - 1] += (lines.at(-1) ? ' ' : '') + w;
  }
  lines.forEach((l, i) => sel.append('tspan').attr('x', 0).attr('dy', i ? '1.15em' : `${-(lines.length - 1) * 0.575}em`).text(l));
}

export function renderClaim(svgEl, graph) {
  const d3 = window.d3, svg = d3.select(svgEl); svg.selectAll('*').remove();
  const nodes = graph.nodes.map((n, i) => ({ ...n, x: W / 2 + 280 * Math.cos(2 * Math.PI * i / graph.nodes.length), y: H / 2 + 220 * Math.sin(2 * Math.PI * i / graph.nodes.length) }));
  // links between the same two elements fan out as separate curves
  const seen = new Map();
  const links = graph.links.map(l => { const k = [l.source, l.target].sort().join('|'), i = seen.get(k) || 0; seen.set(k, i + 1); return { ...l, k, i, flip: l.source > l.target ? -1 : 1 }; });
  links.forEach(l => l.of = seen.get(l.k));

  // each label takes part in the layout as a point mid-link, so labels push each other and the vertices apart
  const byId = new Map(nodes.map(n => [n.id, n]));
  for (const l of links) {
    l.source = byId.get(l.source); l.target = byId.get(l.target);
    const side = (l.i - (l.of - 1) / 2) * 60 * l.flip;
    l.mid = { x: (l.source.x + l.target.x) / 2 + side, y: (l.source.y + l.target.y) / 2 + side, r: Math.min(75, 22 + l.label.length * 0.7) };
  }
  const points = [...nodes, ...links.map(l => l.mid)];
  const halves = links.flatMap(l => [{ source: l.source, target: l.mid }, { source: l.mid, target: l.target }]);
  const sim = d3.forceSimulation(points).randomSource(d3.randomLcg(42))
    .force('link', d3.forceLink(halves).distance(130).strength(0.4))
    .force('charge', d3.forceManyBody().strength(d => d.r ? -250 : -900))
    .force('x', d3.forceX(W / 2).strength(0.04)).force('y', d3.forceY(H / 2).strength(0.07))
    .force('collide', d3.forceCollide(d => d.r || 80).iterations(3)).stop();
  for (let i = 0; i < 500; i++) sim.tick();

  svg.append('defs').append('marker').attr('id', 'cl-arrow').attr('viewBox', '0 -5 10 10').attr('refX', 9).attr('markerWidth', 7).attr('markerHeight', 7).attr('orient', 'auto')
    .append('path').attr('d', 'M0,-4L10,0L0,4').attr('fill', '#55554f');
  const g = svg.append('g');
  const zoom = d3.zoom().scaleExtent([0.2, 4]).on('zoom', ev => g.attr('transform', ev.transform));
  svg.call(zoom);

  const link = g.append('g').selectAll('g').data(links).join('g').attr('class', d => 'link' + (d.inherited ? ' inherited' : '') + (d.cond ? ' cond' : ''));
  link.append('path').attr('marker-end', 'url(#cl-arrow)');
  link.append('text').attr('class', 'lbl').each(function (d) { wrap(d3.select(this), (d.cond && !d.label.includes(d.cond) ? `${d.cond}: ` : '') + d.label); });
  link.append('title').text(d => `claim ${d.claim}: ${d.label}`);

  const node = g.append('g').selectAll('g').data(nodes).join('g').attr('class', d => `vertex ${d.kind}${d.inherited ? ' inherited' : ''}`)
    .call(d3.drag().on('drag', (ev, d) => {
      for (const l of links) if (l.source === d || l.target === d) { l.mid.x += (ev.x - d.x) / 2; l.mid.y += (ev.y - d.y) / 2; }
      d.x = ev.x; d.y = ev.y; tick();
    }));
  node.each(function (d) {
    const s = d3.select(this);
    const t = s.append('text').attr('class', 'name'); wrap(t, d.label, 18);
    const b = t.node().getBBox();
    s.insert('rect', 'text').attr('x', b.x - 10).attr('y', b.y - 7).attr('width', b.width + 20).attr('height', b.height + 14).attr('rx', d.kind === 'definition' ? 2 : 14);
    d.hw = b.width / 2 + 12; d.hh = b.height / 2 + 9;
    if (d.notes.length) s.append('g').attr('transform', `translate(0,${d.hh + 12})`).append('text').attr('class', 'note').call(sel => wrap(sel, '↻ ' + d.notes.join(' / '), 34));
  });

  function tick() {
    link.each(function (d) {
      const a = d.source, b = d.target, m = d.mid, cx = 2 * m.x - (a.x + b.x) / 2, cy = 2 * m.y - (a.y + b.y) / 2; // curve passes through the label
      // stop the arrow at the edge of the target box
      const ux = b.x - cx, uy = b.y - cy, k = Math.min(b.hw / Math.abs(ux || 1e-6), b.hh / Math.abs(uy || 1e-6), 1);
      d3.select(this).select('path').attr('d', `M${a.x},${a.y}Q${cx},${cy} ${b.x - ux * k},${b.y - uy * k}`);
      d3.select(this).select('.lbl').attr('transform', `translate(${m.x},${m.y})`);
    });
    node.attr('transform', d => `translate(${d.x},${d.y})`);
  }
  tick();
  const box = g.node().getBBox();
  if (box.width) {
    const k = Math.min(W / (box.width + 40), H / (box.height + 40), 1.4);
    svg.call(zoom.transform, d3.zoomIdentity.translate(W / 2 - k * (box.x + box.width / 2), H / 2 - k * (box.y + box.height / 2)).scale(k));
  }
}
