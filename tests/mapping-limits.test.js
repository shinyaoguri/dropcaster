import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_COORDINATE,
  MAX_LAYOUT_ID_LENGTH,
  MAX_LAYOUT_ITEMS,
  MAX_MASK_POINTS,
  MAX_OUTPUTS,
  defaultMappingsState,
  isMaskEntry,
  layoutLimitExceeded,
  parseMappingsState,
  placeQuadCorner,
  withAddedMapping,
  withAddedMask,
  withAddedOutput,
  withDuplicatedItem,
  withMaskPointAppended,
  withOutputLayoutSet,
  withRemovedOutput,
} from '../src/viewer/utils/mappingTransform.ts';
import { MappingsController } from '../src/viewer/windows/control/MappingsController.ts';
import { createProject, exportText, parseProject } from '../src/viewer/practice/project.ts';

// 2D で作れる配置は、必ずプロジェクトとして保存・書き出しできる (#310)。上限の値は手で書いて固定する
// (広げると、広げた範囲で作った配置を以前の版で開けなくなる)。

/** @typedef {import('../src/viewer/utils/mappingTransform.ts').MappingsState} MappingsState */
const json = (/** @type {unknown} */ value) => JSON.parse(JSON.stringify(value));
const face = (/** @type {string} */ id, x = 0) => ({ id, source: { x: 0, y: 0, width: 100, height: 100 },
  quad: { topLeft: { x, y: 0 }, topRight: { x: x + 100, y: 0 }, bottomRight: { x: x + 100, y: 100 }, bottomLeft: { x, y: 100 } } });
const mask = (/** @type {number} */ count, drafting = false) => ({ kind: /** @type {const} */ ('mask'), id: 'mask', drafting: drafting || undefined,
  points: Array.from({ length: count }, (_, i) => ({ x: i, y: i % 2 })) });
const output = (/** @type {string} */ id, x = 0, width = 100) => ({ id, position: { x, y: 0 }, size: { width, height: 100 } });
/** @returns {MappingsState} */
const layout = (outputs = [output('o')], /** @type {MappingsState['mappings']} */ mappings = [face('a')]) => ({
  version: 2, canvas: { width: Math.max(...outputs.map(o => o.position.x + o.size.width)), height: 100 }, outputs, mappings, activeId: mappings[0]?.id ?? '', activeOutputId: outputs[0].id,
});
/** 保存・書き出しと同じ検証を通し、読み戻した配置を返す。 */
const roundTrip = (/** @type {MappingsState} */ state) => parseProject(JSON.parse(exportText(createProject(state), false))).venue.layout;

test('the limits are the ones older versions can read', () => {
  assert.deepEqual([MAX_OUTPUTS, MAX_LAYOUT_ITEMS, MAX_MASK_POINTS, MAX_LAYOUT_ID_LENGTH, MAX_COORDINATE], [4, 256, 4096, 200, 1_000_000]);
});

const faces = (/** @type {number} */ count) => Array.from({ length: count }, (_, i) => face(`m${i}`));
const outputs = (/** @type {number} */ count) => Array.from({ length: count }, (_, i) => output(`o${i}`, i * 100));
/** @type {Array<[string, string, MappingsState, MappingsState]>} */
const cases = [
  ['outputs', 'layoutOutputs', layout(outputs(4)), layout(outputs(5))],
  ['surfaces and masks', 'layoutItems', layout(undefined, faces(256)), layout(undefined, faces(257))],
  ['mask points', 'layoutMaskPoints', layout(undefined, [mask(4096)]), layout(undefined, [mask(4097)])],
  ['long surface id', 'layoutIds', layout(undefined, [face('x'.repeat(200))]), layout(undefined, [face('x'.repeat(201))])],
  ['long output id', 'layoutIds', layout([output('x'.repeat(200))]), layout([output('x'.repeat(201))])],
  ['blank id', 'layoutIds', layout(undefined, [face(' a ')]), layout(undefined, [face('  ')])],
  ['repeated surface id', 'layoutIds', layout(undefined, [face('a'), face('b')]), layout(undefined, [face('a'), face('a')])],
  ['repeated output id', 'layoutIds', layout(outputs(2)), layout([output('o'), output('o', 100)])],
  ['output position', 'layoutRange', layout([output('o', 999_900)]), layout([output('o', 999_901)])],
  ['surface corner', 'layoutRange', layout(undefined, [face('a', 999_900)]), layout(undefined, [face('a', 999_901)])],
  ['negative corner', 'layoutRange', layout(undefined, [face('a', -1_000_000)]), layout(undefined, [face('a', -1_000_001)])],
];
for (const [name, code, allowed, refused] of cases) {
  test(`${name}: at the limit the layout is read and exported; beyond it, refused with the cause`, () => {
    const read = parseMappingsState(json(allowed));
    assert.ok(read); assert.equal(layoutLimitExceeded(read), null); assert.deepEqual(json(roundTrip(read)), json(read));
    const over = parseMappingsState(json(refused)); // 以前の版で作った配置は開ける
    assert.ok(over); assert.equal(layoutLimitExceeded(over), code);
    assert.throws(() => parseProject(createProject(refused)), new RegExp(`${code}$`));
    assert.throws(() => exportText(createProject(refused), false), new RegExp(`${code}$`));
  });
}

test('adding and duplicating stop at 256 surfaces and masks', () => {
  let state = layout(undefined, faces(255));
  state = withAddedMapping(state); assert.equal(state.mappings.length, 256);
  assert.equal(withAddedMapping(state), state); assert.equal(withAddedMask(state), state); assert.equal(withDuplicatedItem(state, 'm3'), state);
  assert.equal(withAddedMask(layout(undefined, faces(255))).mappings.length, 256);
  // 描きかけの空のマスクは置き換わるので、256 個目が空のマスクならマスクは足せる
  const pen = withAddedMask(layout(undefined, faces(255)));
  assert.equal(withAddedMask(pen).mappings.length, 256);
});

test('the pen stops at 4,096 points and at the coordinate limit', () => {
  const state = layout(undefined, [mask(4095, true)]);
  const full = withMaskPointAppended(state, 'mask', { x: 5, y: 5 });
  const points = (/** @type {MappingsState} */ s) => { const item = s.mappings[0]; assert.ok(isMaskEntry(item)); return item.points.length; };
  assert.equal(points(full), 4096); assert.equal(withMaskPointAppended(full, 'mask', { x: 6, y: 6 }), full);
  assert.equal(withMaskPointAppended(state, 'mask', { x: 1_000_001, y: 0 }), state);
});

test('numeric corner input outside the range is refused with its own reason', () => {
  const quad = face('a').quad;
  assert.deepEqual(placeQuadCorner(quad, 'topRight', { x: 1_000_001, y: 0 }), { ok: false, reason: 'outOfRange', nearest: { x: 100, y: 0 } });
});

test('dragging past the range keeps the last position that can be saved', () => {
  /** @type {MappingsState | null} */ let committed = null;
  const controller = new MappingsController(state => { committed = state; });
  controller.replaceState(layout([output('o', 0, 1000)], [face('a'), mask(3)]));
  controller.setActiveQuad(face('a', 999_900).quad); controller.setActiveQuad(face('a', 999_901).quad);
  assert.equal(controller.getActiveQuad().topRight.x, 1_000_000);
  controller.mutateOutputLayout('o', { position: { x: 5_000_000, y: 0 } }); assert.equal(controller.getState().outputs[0].position.x, 1_000_000);
  controller.mutateOutputLayout('o', { size: { width: 5_000_000, height: 5_000_000 } });
  assert.deepEqual(controller.getState().outputs[0].size, { width: 1_000_000, height: 1_000_000 });
  controller.replaceState({ ...controller.getState(), activeId: 'mask' });
  controller.mutateActiveMaskPoints(points => { for (const p of points) p.x += 2_000_000; });
  assert.deepEqual(controller.getActiveMaskPoints(), mask(3).points);
  controller.setActiveMaskPoints(mask(4097).points); assert.equal(controller.getActiveMaskPoints()?.length, 3);
  controller.commitOutputLayoutBounds(); controller.commit();
  assert.ok(committed); assert.equal(layoutLimitExceeded(committed), null); roundTrip(committed);
});

test('removing an output does not move a surface beyond the range', () => {
  const wide = { ...face('a'), quad: { topLeft: { x: 0, y: 0 }, topRight: { x: 4000, y: 0 }, bottomRight: { x: 4000, y: 100 }, bottomLeft: { x: 0, y: 100 } } };
  const state = { ...layout([output('a', 0, 1920), output('b', 998_080, 1920)], [wide]) };
  assert.equal(withRemovedOutput(state, 'a'), state);
});

test('the canvas stays within the range even when the outputs do not fit in it', () => {
  const state = layout([output('a', 0, 1920), output('b', 999_000, 1920)]);
  const moved = withOutputLayoutSet({ ...state, canvas: { width: 1920, height: 100 } }, 'a', { position: { x: 10, y: 0 } });
  assert.equal(moved.canvas.width, 1_000_000); roundTrip(moved);
});

test('a layout already beyond the limits can still be edited back into them', () => {
  const over = layout([output('o', 2_000_000), output('p')]);
  assert.equal(withOutputLayoutSet(over, 'p', { position: { x: 50, y: 0 } }).outputs[1].position.x, 50);
  assert.equal(layoutLimitExceeded(withOutputLayoutSet(over, 'o', { position: { x: 100, y: 0 } })), null);
});

test('an output added at the far edge is not created beyond the range', () => {
  const state = withOutputLayoutSet(defaultMappingsState(), defaultMappingsState().outputs[0].id, {});
  const moved = withOutputLayoutSet(state, state.outputs[0].id, { position: { x: 999_000, y: 0 } });
  assert.equal(withAddedOutput(moved), moved);
});
