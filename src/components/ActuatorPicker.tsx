import type { Actuator, Project } from '../model/types';
import { useStore } from '../store/projectStore';

/** アクチュエーターの所属ユニット（無いユニットを指していたら未設定＝''） */
export const actuatorUnit = (a: Actuator | undefined, project: Project) =>
  a?.unitId && project.units.some((u) => u.id === a.unitId) ? a.unitId : '';

/** 右パネルの軸選び：ユニットごとの見出しで分けたアクチュエーターから選ぶ */
export function ActuatorPicker({ actuatorId, onChange }: { actuatorId?: string; onChange: (id: string | undefined) => void }) {
  const project = useStore((s) => s.project);
  const { addActuator } = useStore.getState();
  const current = project.actuators.find((a) => a.id === actuatorId);
  const unitId = actuatorUnit(current, project);
  const unitName = project.units.find((u) => u.id === unitId)?.name;

  return (
    <>
      <label className="row">
        <span>アクチュエーター</span>
        <select
          className={current ? '' : 'unset'}
          value={current?.id ?? ''}
          onChange={(e) => {
            const v = e.target.value;
            // 新しい軸は、今の軸と同じユニットに入れる（名前は「ユニット構成」で変更）
            if (v === '__new') onChange(addActuator({ unitId: unitId || undefined }));
            else onChange(v || undefined);
          }}
        >
          <option value="">（未設定）</option>
          <ActuatorOptions project={project} />
          <option value="__new">＋ 新しく追加…</option>
        </select>
      </label>
      <div className="row">
        <span>ユニット</span>
        <span className={unitName ? '' : 'muted'} title="アクチュエーターのユニットに従います（下パネルの「ユニット構成」で変更）">
          {unitName ?? '未設定'}
          <small className="muted">（アクチュエーターから）</small>
        </span>
      </div>
    </>
  );
}

/** 選択欄の中身：ユニットごとの見出しで分けたアクチュエーター */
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
