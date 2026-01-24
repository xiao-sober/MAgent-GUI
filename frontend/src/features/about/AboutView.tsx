import { Button } from '@/components/common';
import { PageHeader } from '@/components/layout';

const highlights = [
  '多模态交互：文字 / 语音 / 视频一键切换',
  '可解释过程：任务拆解、状态追踪、日志占位',
  '桌面交互感知：光环、扫描线、HUD 角标',
  '设置中心：模型、权限、主题、快捷键集中管理',
];

const shortcuts = [
  { label: '呼出助手', value: 'Ctrl + Space' },
  { label: '开始语音', value: 'Ctrl + Shift + V' },
  { label: '开启光环', value: 'Alt + H' },
];

export function AboutView() {
  return (
    <div className="page">
      <PageHeader
        title="关于与帮助"
        subtitle="演示用 UI 原型，强调沉浸与秩序感。"
        actions={
          <>
            <Button variant="soft">查看项目结构</Button>
            <Button variant="outline">论文链接占位</Button>
          </>
        }
      />

      <div className="about-grid">
        <section className="panel about-hero">
          <div className="hero-title">多模态 Agent 桌面助手</div>
          <p className="hero-text">
            本界面用于毕业设计演示，展示“看屏幕 + 理解 + 规划 + 操作”的产品形态。
            当前版本仅包含 UI 与交互状态，不会执行真实的系统操作。
          </p>
          <div className="hero-tags">
            <span className="tag">UI Prototype</span>
            <span className="tag">Local Only</span>
            <span className="tag">Explainable</span>
          </div>
          <div className="hero-actions">
            <Button>进入 Workbench</Button>
            <Button variant="outline">查看历史演示</Button>
          </div>
        </section>

        <section className="panel about-card">
          <h3>核心亮点</h3>
          <ul className="highlight-list">
            {highlights.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>

        <section className="panel about-card">
          <h3>快捷键</h3>
          <div className="shortcut-list">
            {shortcuts.map((shortcut) => (
              <div key={shortcut.label} className="shortcut-item">
                <span>{shortcut.label}</span>
                <span className="shortcut-key">{shortcut.value}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="panel about-card">
          <h3>隐私提示</h3>
          <p className="hero-text">
            当前版本不会上传日志，也不会调用真实模型或屏幕捕获。所有交互仅在本地
            假数据范围内展示。
          </p>
          <div className="hint-callout">
            若用于演示，请说明：该原型仅展示产品形态与交互流程。
          </div>
        </section>
      </div>
    </div>
  );
}
