/**
 * Bangladesh government holidays, from the official lists published by the Ministry of Public Administration:
 *  - 2026: circular of November 2025 (28 days; general holidays plus holidays by executive order)
 *  - 2027: gazette notification of 5 November 2026
 * Types: 'general' (public holiday for everyone), 'executive' (holiday by executive order, e.g. the days
 * around Eid), 'regional' (only some districts) and 'school' (a break announced for educational institutions).
 * `moon: true` marks dates that depend on moon sighting and can move by a day when the government announces.
 * The weekly holidays (Friday and Saturday) are handled by the calendar itself and are not listed here.
 */
const h = (date, name, type = 'general', extra = {}) => ({ date, name, type, ...extra });

/** One entry per day from `from` to `to` inclusive (YYYY-MM-DD). */
function span(from, to, name, type, extra) {
  const days = [];
  const cursor = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  while (cursor <= end) {
    days.push(h(cursor.toISOString().slice(0, 10), name, type, extra));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return days;
}

const EID_FITR = 'Eid-ul-Fitr';
const EID_AZHA = 'Eid-ul-Azha';

export const OFFICIAL_HOLIDAYS = {
  2026: [
    h('2026-02-21', 'Shaheed Day & International Mother Language Day'),
    h('2026-03-19', `${EID_FITR} holiday`, 'executive', { moon: true }),
    h('2026-03-20', 'Jumatul Bida', 'general', { moon: true }),
    h('2026-03-21', EID_FITR, 'general', { moon: true }),
    h('2026-03-22', `${EID_FITR} holiday`, 'executive', { moon: true }),
    h('2026-03-23', `${EID_FITR} holiday`, 'executive', { moon: true }),
    h('2026-03-26', 'Independence & National Day'),
    h('2026-04-14', 'Pahela Baishakh (Bangla New Year)', 'executive'),
    h('2026-05-01', 'May Day'),
    h('2026-05-01', 'Buddha Purnima'),
    h('2026-05-26', `${EID_AZHA} holiday`, 'executive', { moon: true }),
    h('2026-05-27', `${EID_AZHA} holiday`, 'executive', { moon: true }),
    h('2026-05-28', EID_AZHA, 'general', { moon: true }),
    ...span('2026-05-29', '2026-05-31', `${EID_AZHA} holiday`, 'executive', { moon: true }),
    h('2026-06-26', 'Ashura', 'executive', { moon: true }),
    h('2026-08-05', 'July Mass Uprising Day'),
    h('2026-08-26', 'Eid-e-Miladunnabi', 'general', { moon: true }),
    h('2026-09-04', 'Janmashtami'),
    h('2026-10-20', 'Durga Puja (Mahanabami)', 'executive'),
    h('2026-10-21', 'Durga Puja (Bijoya Dashami)'),
    h('2026-12-16', 'Victory Day'),
    h('2026-12-25', 'Christmas Day'),
    // Breaks announced for schools in the 2026 academic calendar (Dhaka Tribune).
    ...span('2026-05-24', '2026-06-04', 'School break (Eid-ul-Azha & summer vacation)', 'school'),
    ...span('2026-10-18', '2026-10-22', 'School break (Durga Puja)', 'school'),
  ],
  2027: [
    h('2027-01-24', 'Shab-e-Barat', 'executive', { moon: true }),
    h('2027-02-21', 'Shaheed Day & International Mother Language Day'),
    h('2027-03-05', 'Jumatul Bida', 'general', { moon: true }),
    h('2027-03-07', 'Shab-e-Qadr', 'executive', { moon: true }),
    ...span('2027-03-08', '2027-03-09', `${EID_FITR} holiday`, 'executive', { moon: true }),
    h('2027-03-10', EID_FITR, 'general', { moon: true }),
    ...span('2027-03-11', '2027-03-12', `${EID_FITR} holiday`, 'executive', { moon: true }),
    h('2027-03-26', 'Independence & National Day'),
    h('2027-04-13', 'Chaitra Sankranti (hill districts only)', 'regional'),
    h('2027-04-14', 'Pahela Baishakh (Bangla New Year)', 'executive'),
    h('2027-05-01', 'May Day'),
    ...span('2027-05-15', '2027-05-16', `${EID_AZHA} holiday`, 'executive', { moon: true }),
    h('2027-05-17', EID_AZHA, 'general', { moon: true }),
    ...span('2027-05-18', '2027-05-20', `${EID_AZHA} holiday`, 'executive', { moon: true }),
    h('2027-05-20', 'Buddha Purnima'),
    h('2027-06-16', 'Ashura', 'executive', { moon: true }),
    h('2027-08-05', 'July Mass Uprising Day'),
    h('2027-08-15', 'Eid-e-Miladunnabi', 'general', { moon: true }),
    h('2027-08-25', 'Janmashtami'),
    h('2027-10-09', 'Durga Puja (Nabami)', 'executive'),
    h('2027-10-10', 'Durga Puja (Bijoya Dashami)'),
    h('2027-11-07', 'National Revolution & Solidarity Day'),
    h('2027-12-16', 'Victory Day'),
    h('2027-12-25', 'Christmas Day'),
  ],
};

/** National days that fall on the same date every year; shown for years without an official list yet. */
const FIXED_DAYS = [
  ['02-21', 'Shaheed Day & International Mother Language Day', 'general'],
  ['03-26', 'Independence & National Day', 'general'],
  ['04-14', 'Pahela Baishakh (Bangla New Year)', 'executive'],
  ['05-01', 'May Day', 'general'],
  ['08-05', 'July Mass Uprising Day', 'general'],
  ['12-16', 'Victory Day', 'general'],
  ['12-25', 'Christmas Day', 'general'],
];

export const holidayTypeLabel = {
  general: 'Public holiday',
  executive: 'Government holiday',
  regional: 'Some districts only',
  school: 'School break',
};

export const hasOfficialList = (year) => Boolean(OFFICIAL_HOLIDAYS[year]);

/** Holidays of one year: the official list when there is one, otherwise only the fixed-date national days. */
export function holidaysForYear(year) {
  return OFFICIAL_HOLIDAYS[year] || FIXED_DAYS.map(([monthDay, name, type]) => h(`${year}-${monthDay}`, name, type));
}

/** Groups the holidays of the given years by date: Map<'YYYY-MM-DD', holiday[]>. */
export function holidaysByDate(years) {
  const byDate = new Map();
  [...new Set(years)].forEach((year) => {
    holidaysForYear(year).forEach((holiday) => {
      if (!byDate.has(holiday.date)) byDate.set(holiday.date, []);
      byDate.get(holiday.date).push(holiday);
    });
  });
  return byDate;
}

/** Friday and Saturday are Bangladesh's weekly holidays. */
export const isWeeklyHoliday = (date) => date.getDay() === 5 || date.getDay() === 6;
