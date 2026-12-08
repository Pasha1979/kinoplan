/**
 * T-338: «YYYY-MM-DD» по ЛОКАЛЬНОЙ дате.
 * toISOString() даёт UTC — для UTC+ после полуночи дата «уезжала»
 * на день назад (дашборд, титульник). MiniCalendar/alertStore — локальные.
 */
export const localISODate = (d: Date = new Date()): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
