import type { ProjectsState } from './projects.ts';

// Loading publishes nothing. Ready and error each replace the previous catalog snapshot.
export function projectCatalogBody(state: ProjectsState): Record<string, unknown> | undefined {
  if (state.status === 'loading') {
    return undefined;
  }
  if (state.status === 'error') {
    return { unavailable: true, message: state.message };
  }
  return {
    projects: state.projects.map((project) => ({
      id: project.id,
      name: project.name,
      directory: project.directory,
    })),
  };
}
