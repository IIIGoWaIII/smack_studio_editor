import { readFileSync } from 'node:fs';
import { beforeEach, expect, it } from 'vitest';
import { exportCharacter, sampleRig, type CharacterProject, type TextureIndex } from '@smack/core';
import { useEditor } from '../src/editor/store';

const project: CharacterProject = JSON.parse(readFileSync('Ari-character_ref/character.txt', 'utf8'));
const state = useEditor.getState;
const ref = (frame: number) => ({
  timelineId: state().rigTrack()!.timelineId,
  boneIndex: state().rigTrack()!.bones[0]!.boneIndex,
  frame, channel: 'x' as const,
});
function write(frame: number, x: number) {
  state().select([ref(frame)]);
  state().setSelectedValue('x', x);
}
function at(frame: number) {
  return state().rigTrack()!.bones[0]!.x.find(k => k.frame === frame);
}

beforeEach(() => state().load(project, {} as TextureIndex, 0));

it('keeps edits and history across animation switches and exports inactive edits', () => {
  write(1, 101);
  state().setAnimation(0);
  state().setAnimation(1);
  const out = state().exportProject()!;
  expect(out.animations[0]!.animationRigKeyframesDict_keys).toContain(1);
  expect(project.animations[0]!.animationRigKeyframesDict_keys).not.toContain(1);
  expect(out.animations[1]).toBe(project.animations[1]);
  state().setAnimation(0);
  expect(at(1)?.value).toBe(101);
  state().undo();
  expect(state().hasChanges()).toBe(false);
  state().redo();
  expect(at(1)?.value).toBe(101);
});

it.each(['move', 'duplicate'])('preserves both adjacent source values during %s', operation => {
  write(1, 101);
  write(2, 102);
  state().select([ref(1), ref(2)]);
  if (operation === 'move') state().moveSelected(1);
  else state().duplicateSelected(1);
  expect([at(2)?.value, at(3)?.value]).toEqual([101, 102]);
  expect(at(1)?.value).toBe(operation === 'move' ? undefined : 101);
  state().undo();
  expect([at(1)?.value, at(2)?.value]).toEqual([101, 102]);
});

it('rejects a partial out-of-range drag or duplicate with selection intact', () => {
  write(1, 101);
  const refs = [ref(0), ref(1)];
  state().select(refs);
  state().moveSelected(-1);
  state().duplicateSelected(-1);
  expect(state().selection).toEqual(refs);
  expect(at(1)?.value).toBe(101);
  expect(state().undoStack).toHaveLength(1);
});

it('keeps easing through edits and samples a one-channel hold between snapshots', () => {
  state().select([ref(9)]);
  state().setSelectedEasing({ kind: 'hold' });
  state().setSelectedValue('x', 20);
  expect(at(9)?.easing.kind).toBe('hold');
  const anim = state().exportProject()!.animations[0]!;
  const pose = (frame: number) => sampleRig(anim, frame)!.bones[0]!.offset;
  expect(pose(4).x).toBeCloseTo(pose(0).x, 5);
  expect(pose(4).y).not.toBeCloseTo(pose(0).y, 5);
  expect(pose(9).x).not.toBeCloseTo(pose(0).x, 5);
});

it('preserves tiny numbers even without source lexemes', () => {
  const value = 4.591354418360263e-41;
  expect(JSON.parse(exportCharacter({ value } as unknown as CharacterProject)).value).toBe(value);
});
