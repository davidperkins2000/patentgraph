// D3 rendering. Layout is deterministic (seeded, fixed tick count) so the same graph always looks the same,
// which is what makes two patents comparable at a glance. Uses the global d3 from vendor/d3.min.js.
export const EDGE_STYLE = {
  contains:     { color: '#1b1b1b', width: 2.2, dash: null,  arrow: true,  label: 'contains' },
  connected_to: { color: '#1b1b1b', width: 1.2, dash: null,  arrow: false, label: 'connected to' },
  communicates: { color: '#2b6cb0', width: 1.4, dash: '5,3', arrow: false, label: 'communicates' },
  acts_on:      { color: '#2f855a', width: 1.4, dash: null,  arrow: true,  label: 'acts on' },
  shown_in:     { color: '#c99a1e', width: 1,   dash: '2,3', arrow: false, label: 'shown in figure' },
  claims:       { color: '#ce2029', width: 1,   dash: '1,3', arrow: false, label: 'claim → component' },
  depends_on:   { color: '#ce2029', width: 1.4, dash: null,  arrow: true,  label: 'claim depends on' },
  cooccurs:     { color: '#bdbdb4', width: 0.8, dash: null,  arrow: false, label: 'same sentence only' },
};
const DEFAULT_ON = new Set(['contains', 'connected_to', 'communicates', 'acts_on']);

export function renderGraph(svgEl, graph, { onSelect, state }) {
  const d3 = window.d3;
  const svg = d3.select(svgEl); svg.selectAll('*').remove();
  const on = state.kinds || (state.kinds = new Set(DEFAULT_ON));
  const showKind = k => on.has(k);
  const nodes = graph.nodes.filter(n => (n.kind === 'component') || (n.kind === 'figure' && (on.has('shown_in'))) || (n.kind === 'claim' && (on.has('claims') || on.has('depends_on'))))
    .map(n => ({ ...n }));
  const idx = new Map(nodes.map(n => [n.id, n]));
  const links = graph.edges.filter(e => showKind(e.kind) && idx.has(e.src) && idx.has(e.dst)).map(e => ({ ...e, source: e.src, target: e.dst }));
  // deterministic start: sorted by numeral, laid on a circle
  nodes.sort((a, b) => (a.kind + (a.numeral || '').padStart(5, '0') + a.key).localeCompare(b.kind + (b.numeral || '').padStart(5, '0') + b.key));
  nodes.forEach((n, i) => { const t = (i / nodes.length) * 2 * Math.PI; n.x = 500 + 260 * Math.cos(t); n.y = 350 + 260 * Math.sin(t); });

  const defs = svg.append('defs');
  for (const [k, s] of Object.entries(EDGE_STYLE)) if (s.arrow)
    defs.append('marker').attr('id', 'a-' + k).attr('viewBox', '0 -5 10 10').attr('refX', 22).attr('refY', 0).attr('markerWidth', 6).attr('markerHeight', 6).attr('orient', 'auto')
      .append('path').attr('d', 'M0,-4L10,0L0,4').attr('fill', s.color);

  const g = svg.append('g');
  const zoom = d3.zoom().scaleExtent([0.3, 4]).on('zoom', ev => g.attr('transform', ev.transform));
  svg.call(zoom);

  const sim = d3.forceSimulation(nodes).randomSource(d3.randomLcg(42))
    .force('link', d3.forceLink(links).id(d => d.id).distance(l => l.kind === 'contains' ? 70 : 110).strength(l => l.kind === 'cooccurs' ? 0.05 : 0.5))
    .force('charge', d3.forceManyBody().strength(-260))
    .force('x', d3.forceX(500).strength(0.07)).force('y', d3.forceY(350).strength(0.1))
    .force('collide', d3.forceCollide(26))
    .stop();
  for (let i = 0; i < 300; i++) sim.tick();

  const link = g.append('g').selectAll('line').data(links).join('line')
    .attr('stroke', d => EDGE_STYLE[d.kind].color).attr('stroke-width', d => EDGE_STYLE[d.kind].width * (1 + Math.min(d.weight - 1, 3) * 0.15))
    .attr('stroke-dasharray', d => EDGE_STYLE[d.kind].dash).attr('opacity', d => d.kind === 'cooccurs' ? 0.6 : 0.85)
    .attr('marker-end', d => EDGE_STYLE[d.kind].arrow ? `url(#a-${d.kind})` : null);
  link.append('title').text(d => `${EDGE_STYLE[d.kind].label} (×${d.weight}, conf ${d.confidence})`);

  const node = g.append('g').selectAll('g').data(nodes).join('g').attr('class', 'node').style('cursor', 'pointer')
    .on('click', (ev, d) => { node.classed('sel', n => n === d); onSelect(d); })
    .call(d3.drag().on('start', (ev, d) => { d.fx = d.x; d.fy = d.y; }).on('drag', (ev, d) => { d.fx = ev.x; d.fy = ev.y; d.x = ev.x; d.y = ev.y; tick(); }).on('end', (ev, d) => { d.fx = d.fy = null; }));
  node.each(function (d) {
    const s = d3.select(this);
    const r = 9 + Math.min(d.degree || 0, 8) * 1.4;
    if (d.kind === 'component') {
      s.append('circle').attr('r', r).attr('fill', d.attrs.in_claims ? '#1b1b1b' : '#6b6b64');
      s.append('text').attr('dy', 3).attr('text-anchor', 'middle').attr('fill', '#fff').style('font-size', '9px').text(d.numeral);
      s.append('text').attr('dy', r + 11).attr('text-anchor', 'middle').attr('fill', '#1b1b1b').text(d.label);
    } else if (d.kind === 'figure') {
      s.append('rect').attr('x', -11).attr('y', -9).attr('width', 22).attr('height', 18).attr('rx', 2).attr('fill', '#f0b429');
      s.append('text').attr('dy', 3).attr('text-anchor', 'middle').text(d.label.replace('FIG. ', ''));
    } else {
      s.append('path').attr('d', 'M0,-12L12,0L0,12L-12,0Z').attr('fill', d.attrs.independent ? '#ce2029' : '#e8a3a6');
      s.append('text').attr('dy', 3).attr('text-anchor', 'middle').attr('fill', '#fff').text(d.key.slice(2));
    }
  });
  function tick() {
    link.attr('x1', d => d.source.x).attr('y1', d => d.source.y).attr('x2', d => d.target.x).attr('y2', d => d.target.y);
    node.attr('transform', d => `translate(${d.x},${d.y})`);
  }
  tick();
  // fit the settled layout into the viewBox (deterministic, so comparable between patents)
  if (nodes.length) {
    const xs = nodes.map(n => n.x), ys = nodes.map(n => n.y);
    const [x0, x1, y0, y1] = [Math.min(...xs) - 50, Math.max(...xs) + 50, Math.min(...ys) - 40, Math.max(...ys) + 50];
    const k = Math.min(1000 / (x1 - x0), 700 / (y1 - y0), 1.6);
    svg.call(zoom.transform, d3.zoomIdentity.translate(500 - k * (x0 + x1) / 2, 350 - k * (y0 + y1) / 2).scale(k));
  }
}

export function renderToolbar(el, state, rerender) {
  el.innerHTML = '';
  for (const [k, s] of Object.entries(EDGE_STYLE)) {
    const lab = document.createElement('label');
    const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = state.kinds.has(k);
    cb.onchange = () => { cb.checked ? state.kinds.add(k) : state.kinds.delete(k); rerender(); };
    const sw = document.createElement('i'); sw.style.borderColor = s.color; if (s.dash) sw.style.borderTopStyle = 'dashed';
    lab.append(cb, sw, document.createTextNode(s.label)); el.append(lab);
  }
}
