import plugin, { type PluginSetupContext } from '../src/plugin/index.ts';

export type PluginTool = {
  description?: string;
  execute: (
    args: Record<string, unknown>,
    context?: { sessionID?: string },
  ) => Promise<{ content: string }>;
  input: {
    type?: string;
    properties: Record<string, unknown>;
    required?: string[];
  };
};

/** Load tools the OpenCode V2 way: setup(ctx) → ctx.tool.transform → editor.add. */
export async function loadPluginTools(sessionID = 'orch'): Promise<Record<string, PluginTool>> {
  const registered: Record<string, PluginTool> = {};
  const ctx: PluginSetupContext = {
    tool: {
      transform(edit) {
        edit({
          add(def) {
            registered[def.name] = {
              description: def.description,
              input: def.input as PluginTool['input'],
              execute: def.execute,
            };
          },
        });
      },
    },
  };
  await plugin.setup(ctx);
  const wrapped: Record<string, PluginTool> = {};
  for (const [id, tool] of Object.entries(registered)) {
    wrapped[id] = {
      ...tool,
      execute: (args, context) => tool.execute(args, context ?? { sessionID }),
    };
  }
  return wrapped;
}

export function requireTool(api: Record<string, PluginTool>, id: string): PluginTool {
  const tool = api[id];
  if (tool === undefined) {
    throw new Error(`missing tool: ${id}`);
  }
  return tool;
}
