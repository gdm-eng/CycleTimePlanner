import { useState } from 'react';
import type { Actuator, Project } from '../model/types';
import { useStore } from '../store/projectStore';

/** アクチュエーターの所属ユニット（無いユニットを指していたら未設定＝''） */
export const actuatorUnit = (a: Actuator | undefined, project: Project) =>
  a?.unitId && project.units.some((u) => u.id === a.unitId) ? a.unitId : '';

/** 最後に選んだユニット（軸がまだ無い動作で、最初に出すユニット） */
let lastUnit: string | null = null;

/**
 * 右パネルの軸選び：まずユニット、次にそのユニットのアクチュエーター。
 * コピーした動作は元のユニットが選ばれた状態で開くので、同じユニットの別の軸に付け替えやすい。
 */
export function ActuatorPicker({ actuatorId, onChange }: { actuatorId?: string; onChange: (id: string | undefined) => void }) {
  const project = useStore((s) => s.project);
  const { addActuator } = useStore.getState();
  const current = project.actuators.find((a) => a.id === actuatorId);
  const [unitPick, setUnitPick] = useState<string>(() =>
    current ? actuatorUnit(current, project) : lastUnit !== null && (lastUnit === '' || project.units.some((u) => u.id === lastUnit)) ? lastUnit : project.units[0]?.id ?? '',
  );
  const inUnit = project.actuators.filter((a) => actuatorUnit(a, project) === unitPick);
  // 候補を開いているときだけ軸の数を出す（閉じているとユニット名だけ）
  const [open, setOpen] = useState(false);
  // 選んでいるユニットは閉じているとき名前だけ。ほかの候補には常に数を出す
  const count = (id: string) => (open || id !== unitPick ? `（${project.actuators.filter((a) => actuatorUnit(a, project) === id).length}）` : '');
  const currentHere = !!current && actuatorUnit(current, project) === unitPick;

  return (
    <>
      <label className="row">
        <span>ユニット</span>
        <select
          value={unitPick}
          onMouseDown={() => setOpen(true)}
          onKeyDown={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onChange={(e) => {
            setOpen(false);
            setUnitPick(e.target.value);
            lastUnit = e.target.value;
          }}
          title="先にユニットを選ぶと、下の欄にそのユニットのアクチュエーターだけが出ます"
        >
          {project.units.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
              {count(u.id)}
            </option>
          ))}
          <option value="">ユニット未設定{count('')}</option>
        </select>
      </label>
      <label className="row">
        <span>アクチュエーター</span>
        <select
          className={currentHere ? '' : 'unset'}
          value={currentHere ? current!.id : ''}
          onChange={(e) => {
            const v = e.target.value;
            lastUnit = unitPick;
            if (v === '__new') onChange(addActuator({ unitId: unitPick || undefined }));
            else if (v) onChange(v);
          }}
        >
          <option value="" disabled={!!current && !currentHere}>
            {current && !currentHere ? `（今は「${current.name}」）選んでください` : '（選んでください）'}
          </option>
          {inUnit.map((a) => (
            <option key={a.id} value={a.id}>{a.name}</option>
          ))}
          <option value="__new">＋ このユニットに新しく追加…</option>
        </select>
      </label>
    </>
  );
}

/** 選択欄の中身：ユニットごとにまとめたアクチュエーター */
export function ActuatorOptions({ project }: { project: Project }) {
  const groups = [
    ...project.units.map((u) => ({ id: u.id, name: u.name })),
    { id: '', name: 'ユニット未設定' },
  ];
  return (
    <>
      {groups.map((g) => {
        const acts = project.actuators.filter((a) => actuatorUnit(a, project) === g.id);
        return acts.length ? (
          <optgroup key={g.id || '__none'} label={g.name}>
            {acts.map((a) => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
          </optgroup>
        ) : null;
      })}
    </>
  );
}
