import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMappingsState, withAddedMapping, withRemovedMapping } from '../src/viewer/utils/mappingTransform.ts';
import { createProject, parseProject, portableProject } from '../src/viewer/practice/project.ts';

// 最後の 1 個の面・マスクも削除でき、空の一覧を許す (#327)。作品 (ソース) は消えないので、空からまた追加できればよい。
// 期待値は手で書いた id・座標で、実装の計算を呼び直さない。

const output = { id: 'o1', name: 'o1', position: { x: 0, y: 0 }, size: { width: 1920, height: 1080 } };
const face = (id, extra = {}) => ({
  id, name: id, source: { x: 0, y: 0, width: 100, height: 100 },
  quad: { topLeft: { x: 0, y: 0 }, topRight: { x: 400, y: 0 }, bottomRight: { x: 400, y: 300 }, bottomLeft: { x: 0, y: 300 } },
  ...extra,
});
const mask = (id, extra = {}) => ({ kind: 'mask', id, name: id, points: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 50, y: 80 }], ...extra });
/** @returns {import('../src/viewer/utils/mappingTransform.ts').MappingsState} */
const stateOf = (mappings, activeId = mappings[0]?.id ?? '') => ({
  version: 2, canvas: { width: 1920, height: 1080 }, outputs: [output], mappings, activeId,
});

test('the only remaining mask can be removed, leaving an empty list with no active item', () => {
  const removed = withRemovedMapping(stateOf([mask('k1')]), 'k1');
  assert.deepEqual(removed.mappings, []);
  assert.equal(removed.activeId, '');
});

test('the only remaining mapping can be removed too', () => {
  const removed = withRemovedMapping(stateOf([face('m1')]), 'm1');
  assert.deepEqual(removed.mappings, []);
  assert.equal(removed.activeId, '');
});

test('a locked last item is still kept', () => {
  const locked = stateOf([mask('k1', { locked: true })]);
  assert.equal(withRemovedMapping(locked, 'k1'), locked);
});

test('removing the active item of two moves the selection to the one left', () => {
  const removed = withRemovedMapping(stateOf([mask('k1'), face('m1')], 'k1'), 'k1');
  assert.deepEqual(removed.mappings.map(m => m.id), ['m1']);
  assert.equal(removed.activeId, 'm1');
});

test('a mapping can be added back to an empty list and becomes active', () => {
  const added = withAddedMapping(stateOf([]));
  assert.equal(added.mappings.length, 1);
  assert.equal(added.activeId, added.mappings[0].id);
  assert.equal(added.mappings[0].name, 'Mapping 1');
});

test('an empty list survives saving and loading (autosave / settings JSON)', () => {
  const parsed = parseMappingsState(JSON.parse(JSON.stringify(stateOf([]))));
  assert.ok(parsed, 'an empty list is a valid saved state');
  assert.deepEqual(parsed.mappings, []);
  assert.equal(parsed.activeId, '');
  assert.deepEqual(parsed.outputs.map(o => o.id), ['o1']);
});

test('a saved state whose activeId points nowhere loads with an empty selection when the list is empty', () => {
  const parsed = parseMappingsState({ ...stateOf([]), activeId: 'gone' });
  assert.equal(parsed?.activeId, '');
});

test('an exported project with no mappings imports back with no mappings', () => {
  const project = createProject(stateOf([]));
  const copy = parseProject(JSON.parse(JSON.stringify(portableProject(project))));
  assert.deepEqual(copy.venue.layout.mappings, []);
  assert.equal(copy.venue.layout.activeId, '');
});
