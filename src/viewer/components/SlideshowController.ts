import type { Sketch } from '../types/sketch.js';
import { SlideshowView } from './SlideshowView';
import { routeHref } from '../utils/paths.js';
import { t, type MessageKey } from '../i18n/index.js';
import type { DecodedAssets, Project } from '../practice/project';

export class SlideshowController {
  private view: SlideshowView;

  constructor() {
    this.view = new SlideshowView();
  }

  /**
   * スライドショーを開始
   */
  public start(sketches: Sketch[], show?: { currentIndex: number; intervalSeconds: number }): void {
    if (sketches.length === 0) {
      this.showEmptyState();
      return;
    }
    this.view.render(sketches.map(s => s.id), sketches, show);
  }

  /**
   * スケッチがない場合の表示
   */
  private showEmptyState(): void {
    const app = document.getElementById('app');
    if (!app) return;

    app.innerHTML = `
      <div style="
        width: 100vw;
        height: 100vh;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        background: #000;
        color: #fff;
      ">
        <h2 style="margin-bottom: 20px;">${t('slideshow.empty.title')}</h2>
        <p style="margin-bottom: 30px; color: #888;">${t('slideshow.empty.message')}</p>
        <button onclick="window.location.href='${routeHref('/')}'" style="
          padding: 12px 24px;
          background: #333;
          border: 1px solid #555;
          color: #fff;
          border-radius: 5px;
          cursor: pointer;
          font-size: 16px;
        ">
          ${t('slideshow.empty.back')}
        </button>
      </div>
    `;
  }

  public destroy(): void {
    this.view.destroy();
  }
  public async openProject(project: Project, decoded?: DecodedAssets): Promise<void> { await this.view.openProject(project, decoded); }
  public reportMappingError(key: MessageKey): boolean { return this.view.reportMappingError(key); }
}
