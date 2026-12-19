// Shared by the helper and desktop. A default applies to one local environment.
export type ProjectAccess = {
  scopes: string[];
  allProjects?: { environment: string; excluded: string[] };
};

export function scopeEnvironment(scope: unknown): string | null {
  if (typeof scope !== "string" || scope.length > 512) return null;
  try {
    const value = JSON.parse(scope);
    return Array.isArray(value) &&
      value.length === 2 &&
      value.every((s) => typeof s === "string" && s.trim()) &&
      JSON.stringify(value) === scope
      ? value[0]
      : null;
  } catch {
    return null;
  }
}

export function validScope(scope: unknown): scope is string {
  return scopeEnvironment(scope) !== null;
}

export function allowsProject(graph: ProjectAccess, scope: string) {
  const environment = scopeEnvironment(scope);
  if (!environment) return false;
  const policy = graph.allProjects;
  return policy?.environment === environment
    ? !policy.excluded.includes(scope)
    : graph.scopes.includes(scope);
}
