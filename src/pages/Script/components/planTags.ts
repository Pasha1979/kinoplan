// Ремап/чистка тегов персонажей и локаций в планах серий после merge/delete.
// charTags/locTag хранят id — без ремапа в пунктах плана остаются «мёртвые»
// ссылки (чип «?», locTag не подставится в шапку при пуше).
// map: oldId → newId (merge) | null (delete). Чистая функция.
import type { DevPlannedScene, ProjectDevelopment } from '../../../types/development'

export function remapPlanTags(
  dev: ProjectDevelopment,
  charMap: Record<string, string | null> = {},
  locMap: Record<string, string | null> = {},
): Pick<ProjectDevelopment, 'episodes' | 'episodeDrafts' | 'scenePlan'> | null {
  const remapItem = (p: DevPlannedScene): DevPlannedScene => {
    const deduped = p.charTags
      ? [...new Set(p.charTags.map((id) => (id in charMap ? charMap[id] : id)).filter((x): x is string => !!x))]
      : undefined
    const tagsChanged = JSON.stringify(deduped ?? null) !== JSON.stringify(p.charTags ?? null)
    const locTag = p.locTag && p.locTag in locMap ? locMap[p.locTag] ?? undefined : p.locTag
    if (!tagsChanged && locTag === p.locTag) return p
    return { ...p, charTags: deduped?.length ? deduped : undefined, locTag }
  }
  const remapPlan = (plan?: DevPlannedScene[]) => {
    if (!plan?.length) return plan
    const next = plan.map(remapItem)
    return next.some((p, i) => p !== plan[i]) ? next : plan
  }
  const episodes = dev.episodes?.map((ep) => {
    const sp = remapPlan(ep.scenePlan)
    return sp === ep.scenePlan ? ep : { ...ep, scenePlan: sp }
  })
  const episodeDrafts = dev.episodeDrafts
    ? Object.fromEntries(Object.entries(dev.episodeDrafts).map(([k, d]) => {
        const sp = remapPlan(d.scenePlan)
        return [k, sp === d.scenePlan ? d : { ...d, scenePlan: sp }]
      }))
    : undefined
  const scenePlan = remapPlan(dev.scenePlan)
  const changed =
    (episodes ?? []).some((e, i) => e !== dev.episodes![i]) ||
    Object.entries(episodeDrafts ?? {}).some(([k, d]) => d !== dev.episodeDrafts?.[Number(k)]) ||
    scenePlan !== dev.scenePlan
  if (!changed) return null
  return { episodes, episodeDrafts, scenePlan }
}
