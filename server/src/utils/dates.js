const { env } = require('../config/env');
const AppError = require('./AppError');

const DAY_MS = 24 * 60 * 60 * 1000;
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Today's calendar date at the school (not the server), as YYYY-MM-DD. */
function todayString(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: env.SCHOOL_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** "2026-11-30" -> Date at UTC midnight. Throws a 400 for anything that is not a real calendar day. */
function parseDay(value, label = 'Date') {
  if (typeof value !== 'string' || !DAY_PATTERN.test(value)) throw new AppError(`${label} must look like 2026-11-30.`, 400);
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) throw new AppError(`${label} is not a real date.`, 400);
  return date;
}

const toDay = (date) => date.toISOString().slice(0, 10);
const addDays = (value, days) => toDay(new Date(parseDay(value).getTime() + days * DAY_MS));
/** Day of week for a YYYY-MM-DD string: 0 = Sunday ... 6 = Saturday. */
const dayOfWeek = (value) => parseDay(value).getUTCDay();
/** The Sunday on or before the given day (the school week starts on Sunday). */
const weekStart = (value) => addDays(value, -dayOfWeek(value));

/**
 * The moment a school day ends (23:59 school time) on the given YYYY-MM-DD, as a Date. A due date "in 3 days" should
 * mean the end of that day for students, not whatever time the teacher happened to apply the template.
 */
function endOfSchoolDay(value) {
  const [year, month, day] = value.split('-').map(Number);
  const wanted = Date.UTC(year, month - 1, day, 23, 59, 0);
  const offsetAt = (instant) => {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
      timeZone: env.SCHOOL_TIMEZONE, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
    }).formatToParts(new Date(instant)).map((part) => [part.type, Number(part.value)]));
    return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) - instant;
  };
  let instant = wanted - offsetAt(wanted);
  instant = wanted - offsetAt(instant); // second pass settles daylight-saving edges
  return new Date(instant);
}

module.exports = {
  endOfSchoolDay, DAY_MS, todayString, parseDay, toDay, addDays, dayOfWeek, weekStart };
