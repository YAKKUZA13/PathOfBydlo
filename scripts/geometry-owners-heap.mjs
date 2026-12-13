import assert from 'node:assert/strict';

/**
 * Counts V8 Array objects and their elements allocations reached through explicitly pinned Babylon CPU
 * source owners, plus unique ArrayBuffer data stores. The pins are for attribution and add no payload.
 */
export function readGeometryHeap(snapshot) {
  const { snapshot: { meta }, nodes, edges, strings } = snapshot;
  const { node_fields: nf, edge_fields: ef, node_types: nt, edge_types: et } = meta;
  const nameAt = nf.indexOf('name'), sizeAt = nf.indexOf('self_size'), degreeAt = nf.indexOf('edge_count');
  const typeAt = ef.indexOf('type'), labelAt = ef.indexOf('name_or_index'), targetAt = ef.indexOf('to_node');
  const steps = new Uint32Array(nodes.length / nf.length + 1);
  for (let i = 0, offset = 0; i < steps.length - 1; i++, offset += nf.length) {
    steps[i + 1] = steps[i] + nodes[offset + degreeAt] * ef.length;
  }
  const childName = node => strings[nodes[node + nameAt]];
  const nodeType = node => nt[nf.indexOf('type')][nodes[node + nf.indexOf('type')]];
  function links(node, edgeType, edgeName) {
    const row = node / nf.length;
    const records = [];
    for (let edge = steps[row]; edge < steps[row + 1]; edge += ef.length) {
      const type = et[typeAt][edges[edge + typeAt]];
      if (edgeType !== type) continue;
      const label = type === 'element' ? edges[edge + labelAt] : strings[edges[edge + labelAt]];
      if (edgeName === undefined || label === edgeName) records.push([label, edges[edge + targetAt]]);
    }
    return records;
  }
  const seenRoot = new Set();
  for (let edge = 0; edge < edges.length; edge += ef.length) {
    if (et[typeAt][edges[edge + typeAt]] === 'property' &&
      strings[edges[edge + labelAt]] === '__stageIvR12GeometryOwners') seenRoot.add(edges[edge + targetAt]);
  }
  assert.equal(seenRoot.size, 1, 'Expected one pinned Babylon CPU geometry owner root');
  const root = [...seenRoot][0];
  const seenArrays = new Set(), seenExternal = new Set();
  const byGroup = {};
  for (const [group, list] of links(root, 'property')) {
    const sum = { numberHeadersBytes: 0, numberElementsBytes: 0, arrayBufferBackingBytes: 0,
      arrayCount: 0, arrayBufferCount: 0, missing: [] };
    for (const [, source] of links(list, 'element')) {
      const type = childName(source);
      if (type === 'Array') {
        if (seenArrays.has(source)) continue;
        seenArrays.add(source);
        sum.numberHeadersBytes += nodes[source + sizeAt];
        sum.arrayCount++;
        const elements = links(source, 'internal', 'elements')[0]?.[1];
        if (elements !== undefined && !seenArrays.has(elements)) {
          seenArrays.add(elements);
          sum.numberElementsBytes += nodes[elements + sizeAt];
        }
      } else {
        const buffer = type === 'ArrayBuffer' ? source : links(source, 'internal', 'buffer')[0]?.[1];
        if (buffer === undefined) { sum.missing.push(type); continue; }
        const external = links(buffer, 'internal', 'backing_store')[0]?.[1];
        if (external === undefined) {
          sum.missing.push(childName(buffer) + ' (' + nodeType(buffer) + ')');
          continue;
        }
        if (seenExternal.has(external)) continue;
        seenExternal.add(external);
        sum.arrayBufferBackingBytes += nodes[external + sizeAt];
        sum.arrayBufferCount++;
      }
    }
    byGroup[group] = sum;
  }
  return byGroup;
}
