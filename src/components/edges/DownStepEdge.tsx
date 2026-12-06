import { BaseEdge, getSmoothStepPath, Position, type EdgeProps } from '@xyflow/react';
import { memo } from 'react';

/** 曲がり角を、行き先のノードの上のこの距離に置く */
export const BEND_ABOVE_TARGET = 20;
/** 分岐の出口の名前（OK/NG など）を、出口の下のこの距離に出す */
const LABEL_BELOW_SOURCE = 14;

/**
 * 上から下へつなぐ矢印。React Flow の smoothstep は2つのノードの中間で曲がるが、
 * フローは上から下へ描くので、真下へ伸ばしてから行き先の手前で曲げる（合流も行き先の手前で集まる）。
 * 下から上へ戻る矢印や、横の口（インターロック信号）へつなぐ矢印は smoothstep のまま。
 */
export const DownStepEdge = memo((p: EdgeProps) => {
  const down = p.sourcePosition === Position.Bottom && p.targetPosition === Position.Top && p.targetY - p.sourceY > BEND_ABOVE_TARGET * 2;
  const [path, labelX, labelY] = getSmoothStepPath({
    sourceX: p.sourceX,
    sourceY: p.sourceY,
    sourcePosition: p.sourcePosition,
    targetX: p.targetX,
    targetY: p.targetY,
    targetPosition: p.targetPosition,
    centerY: down ? p.targetY - BEND_ABOVE_TARGET : undefined,
  });
  return (
    <BaseEdge
      id={p.id}
      path={path}
      markerEnd={p.markerEnd}
      style={p.style}
      interactionWidth={p.interactionWidth}
      label={p.label}
      labelX={down ? p.sourceX : labelX}
      labelY={down ? p.sourceY + LABEL_BELOW_SOURCE : labelY}
      labelStyle={p.labelStyle}
      labelShowBg={p.labelShowBg}
      labelBgStyle={p.labelBgStyle}
      labelBgPadding={p.labelBgPadding}
      labelBgBorderRadius={p.labelBgBorderRadius}
    />
  );
});

export const edgeTypes = { down: DownStepEdge };
