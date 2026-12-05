// A scenario's states and transitions as a small SVG: one box per state in layers from Started, an arrow per
// transition (a curve for one that goes back), the current state filled.
import { For } from 'solid-js';
import { t } from '../../i18n/index.ts';
import { type Graph, NODE_HEIGHT, NODE_WIDTH } from '../../lib/scenarios.ts';

const PAD = 16;
const MAX_LABEL = 16;

function short(state: string): string {
  return state.length > MAX_LABEL ? `${state.slice(0, MAX_LABEL - 1)}…` : state;
}

export function Diagram(props: { graph: Graph; current: string }) {
  const at = (state: string) => props.graph.nodes.find((n) => n.state === state)!;
  const path = (from: string, to: string, back: boolean) => {
    const a = at(from);
    const b = at(to);
    if (!back) {
      const sameColumn = a.x === b.x;
      if (sameColumn) return `M${a.x + NODE_WIDTH / 2},${a.y + NODE_HEIGHT} L${b.x + NODE_WIDTH / 2},${b.y}`;
      return `M${a.x + NODE_WIDTH},${a.y + NODE_HEIGHT / 2} L${b.x},${b.y + NODE_HEIGHT / 2}`;
    }
    // back: leave from the top, arc over, enter the target from the top
    const x1 = a.x + NODE_WIDTH / 2;
    const x2 = b.x + NODE_WIDTH / 2;
    const lift = Math.min(a.y, b.y) - 12 - Math.abs(x1 - x2) / 12;
    return `M${x1},${a.y} C${x1},${lift} ${x2},${lift} ${x2},${b.y}`;
  };
  return (
    <svg
      class="scenario-diagram"
      role="img"
      aria-label={t('scen.diagram', { count: props.graph.nodes.length })}
      viewBox={`${-PAD} ${-PAD - 24} ${props.graph.width + 2 * PAD} ${props.graph.height + 2 * PAD + 24}`}
      width={props.graph.width + 2 * PAD}
      height={props.graph.height + 2 * PAD + 24}
    >
      <defs>
        <marker id="scenario-arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" class="scenario-arrow" />
        </marker>
      </defs>
      <For each={props.graph.edges}>{(edge) => <path class="scenario-edge" d={path(edge.from, edge.to, edge.back)} marker-end="url(#scenario-arrow)" />}</For>
      <For each={props.graph.nodes}>
        {(node) => (
          <g class={node.state === props.current ? 'scenario-node scenario-node-current' : 'scenario-node'} data-state={node.state}>
            <title>{node.state}</title>
            <rect x={node.x} y={node.y} width={NODE_WIDTH} height={NODE_HEIGHT} rx="6" />
            <text x={node.x + NODE_WIDTH / 2} y={node.y + NODE_HEIGHT / 2} dominant-baseline="central" text-anchor="middle">
              {short(node.state)}
            </text>
          </g>
        )}
      </For>
    </svg>
  );
}
