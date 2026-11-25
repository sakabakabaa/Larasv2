export type RouteCandidate = { id: string; model: string; isDefault?: boolean; incompatible?: boolean };
export function resolveAiRoute(input: {
  featureChoice?: { providerId: string; model: string } | null;
  providers: RouteCandidate[];
  deploymentDefault: { id: string; model: string } | null;
}) {
  const selected = input.featureChoice && input.providers.find((p) => p.id === input.featureChoice!.providerId);
  if (selected?.incompatible) return { error: 'Selected provider is incompatible with this feature.' } as const;
  if (selected) return { providerId: selected.id, model: input.featureChoice!.model || selected.model, source: 'feature' } as const;
  const fallback = input.providers.find((p) => p.isDefault && !p.incompatible);
  if (fallback) return { providerId: fallback.id, model: fallback.model, source: 'lecturer-default' } as const;
  if (input.deploymentDefault) return { providerId: input.deploymentDefault.id, model: input.deploymentDefault.model, source: 'deployment-default' } as const;
  return { error: 'No compatible AI provider is configured.' } as const;
}
