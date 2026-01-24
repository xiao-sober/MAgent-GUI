import type { CSSProperties } from 'react';

type FocusPoint = {
  x: number;
  y: number;
  label: string;
};

type DesktopStageProps = {
  haloOn: boolean;
  scanOn: boolean;
  displayMode: 'focus' | 'clean' | 'demo';
  focusPoint?: FocusPoint;
  hudIntensity: number;
  inkIntensity: number;
  modeLabel: string;
};

export function DesktopStage({
  haloOn,
  scanOn,
  displayMode,
  focusPoint,
  hudIntensity,
  inkIntensity,
  modeLabel,
}: DesktopStageProps) {
  const style = {
    '--hud-opacity': `${Math.min(1, Math.max(0.2, hudIntensity / 100))}`,
    '--ink-opacity': `${Math.min(0.7, Math.max(0.15, inkIntensity / 120))}`,
  } as CSSProperties;

  return (
    <div className="screen-stage" data-display={displayMode} style={style}>
      <div className="screen-header">
        <span className="screen-title">当前交互屏幕</span>
        <span className="screen-mode">{modeLabel}</span>
      </div>
      <div className="screen-canvas">
        <div className={`screen-glow${haloOn ? ' on' : ''}`} />
        <div className="screen-orbit" />
        {scanOn ? <div className="scan-line" /> : null}
        <div className="hud-corner tl" />
        <div className="hud-corner tr" />
        <div className="hud-corner bl" />
        <div className="hud-corner br" />
        <div className="ink-pattern" />
        {focusPoint ? (
          <div
            className="focus-point"
            style={{ left: `${focusPoint.x}%`, top: `${focusPoint.y}%` }}
          >
            <span className="focus-dot" />
            <span className="focus-label">{focusPoint.label}</span>
          </div>
        ) : null}
      </div>
      <div className="screen-footer">
        <div className="screen-status">
          <span className="status-indicator active" />
          正在观测 · HUD 强度 {hudIntensity}%
        </div>
        <div className="screen-status">古风纹样 {inkIntensity}%</div>
      </div>
    </div>
  );
}
