import { bootstrapHostSurface } from './host/index.ts';
import { createBoardReady } from './ui/boardReady.ts';
import { SurfaceRenderer } from './ui/index.ts';

function resolveRootElement(): HTMLElement {
  const element = document.querySelector<HTMLElement>('#root');
  if (!element) {
    throw new Error('Root element #root is missing in panel/page.html');
  }
  return element;
}

const renderer = new SurfaceRenderer(resolveRootElement(), 'page');
renderer.showBoardLoading();
const ready = createBoardReady(renderer, { surface: 'page' });

bootstrapHostSurface({
  themeRoot: document.documentElement,
  onContextReady: (_context, host) => {
    void ready(host);
  },
});
