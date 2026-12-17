import type { GenerateRequest, GenerateResult, HostClient } from '@openchamber/sdk';

export async function generateText(
  host: HostClient,
  request: GenerateRequest,
): Promise<GenerateResult> {
  return host.generate({
    prompt: request.prompt,
    ...(request.system === undefined ? {} : { system: request.system }),
  });
}
