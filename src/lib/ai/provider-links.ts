/** Match catalog model IDs against provider-qualified slugs stored by CTRLON. */
export function findProviderModelUrl<T extends { id: string; url?: string | null }>(
  models: T[] | undefined,
  modelSlug: string,
): string | null {
  if (!models?.length || !modelSlug) return null;
  const match = models.find(({ id }) =>
    modelSlug === id || modelSlug.endsWith(`/${id}`),
  );
  return match?.url ?? null;
}
