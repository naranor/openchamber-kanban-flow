import { bootstrapHostSurface } from './host/index.ts';
import { createBoardReady } from './ui/boardReady.ts';
import { SurfaceRenderer } from './ui/index.ts';

function resolveRootElement(): HTMLElement {
  const element = document.querySelector<HTMLElement>('#root');
  if (!element) {
    throw new Error('Root element #root is missing in panel/index.html');
  }
  return element;
}

const renderer = new SurfaceRenderer(resolveRootElement(), 'panel');
renderer.showBoardLoading();
const ready = createBoardReady(renderer, { surface: 'panel' });

bootstrapHostSurface({
  themeRoot: document.documentElement,
  onContextReady: (_context, host) => {
    void ready(host);
  },
});
