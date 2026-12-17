import { connectHost, type HostClient, type HostReadyContext } from '@openchamber/sdk';
import { applyHostReady, type ThemeRoot } from '@openchamber/sdk/ui';

export interface HostBootstrapOptions {
  readonly themeRoot: ThemeRoot;
  readonly onContextReady: (context: HostReadyContext, host: HostClient) => void;
}

export function bootstrapHostSurface(options: HostBootstrapOptions): HostClient {
  const host = connectHost();

  host.onReady((context) => {
    applyHostReady(context, options.themeRoot);
    options.onContextReady(context, host);
  });

  return host;
}
