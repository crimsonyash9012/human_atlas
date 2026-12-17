"use client";

import { BaseEdge, getStraightPath, useInternalNode, type EdgeProps, type InternalNode } from "@xyflow/react";

/**
 * A straight edge that leaves and enters each card at the border facing the other node, so
 * relations read clearly whatever direction the nodes sit in relative to each other.
 */
function borderPoint(node: InternalNode, toward: InternalNode) {
  const width = node.measured.width ?? 220;
  const height = node.measured.height ?? 110;
  const position = node.internals.positionAbsolute;
  const otherPosition = toward.internals.positionAbsolute;
  const w = width / 2;
  const h = height / 2;
  const cx = position.x + w;
  const cy = position.y + h;
  const tx = otherPosition.x + (toward.measured.width ?? 220) / 2;
  const ty = otherPosition.y + (toward.measured.height ?? 110) / 2;
  const xx1 = (tx - cx) / (2 * w) - (ty - cy) / (2 * h);
  const yy1 = (tx - cx) / (2 * w) + (ty - cy) / (2 * h);
  const scale = 1 / (Math.abs(xx1) + Math.abs(yy1) || 1);
  const xx3 = scale * xx1;
  const yy3 = scale * yy1;
  return { x: w * (xx3 + yy3) + cx, y: h * (-xx3 + yy3) + cy };
}

export function FloatingEdge({
  id,
  source,
  target,
  markerEnd,
  style,
  label,
  labelStyle,
  labelShowBg,
  labelBgStyle,
  labelBgPadding,
  labelBgBorderRadius,
}: EdgeProps) {
  const sourceNode = useInternalNode(source);
  const targetNode = useInternalNode(target);
  if (!sourceNode || !targetNode) return null;
  const start = borderPoint(sourceNode, targetNode);
  const end = borderPoint(targetNode, sourceNode);
  const [path, labelX, labelY] = getStraightPath({ sourceX: start.x, sourceY: start.y, targetX: end.x, targetY: end.y });
  return (
    <BaseEdge
      id={id}
      path={path}
      markerEnd={markerEnd}
      style={style}
      label={label}
      labelX={labelX}
      labelY={labelY}
      labelStyle={labelStyle}
      labelShowBg={labelShowBg}
      labelBgStyle={labelBgStyle}
      labelBgPadding={labelBgPadding}
      labelBgBorderRadius={labelBgBorderRadius}
    />
  );
}
