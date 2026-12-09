import lunarCalendar from '@nghiavuive/lunar_date_vi';

const { LunarDate, SolarDate } = lunarCalendar;

export function lunarFromIso(iso: string) {
  const [year, month, day] = iso.split('-').map(Number);
  return new SolarDate({ year, month, day }).toLunarDate().get();
}

function solarIso(year: number, month: number, day: number, leap: boolean) {
  // Match LucNham: use the regular month if the leap month is absent,
  // then add the day offset even when it crosses into the next month.
  for (const leapMonth of leap ? [true, false] : [false]) {
    try {
      const first = new LunarDate({ year, month, day: 1, leap_month: leapMonth });
      first.init(true);
      if (first.get().leap_month !== leapMonth) continue;
      const solar = SolarDate.fromJd(first.get().julian + day - 1).get();
      return [solar.year, solar.month, solar.day].map((n, i) => String(n).padStart(i === 0 ? 4 : 2, '0')).join('-');
    } catch {
      // Retry against the ordinary month when a leap-month conversion fails.
    }
  }
  return null;
}

export function nextLunarAnniversary(death: string | null, today: string) {
  if (!death) return null;
  try {
    const original = lunarFromIso(death);
    const { year } = lunarFromIso(today);
    const anniversary = solarIso(year, original.month, original.day, original.leap_month);
    return anniversary && anniversary >= today
      ? anniversary
      : solarIso(year + 1, original.month, original.day, original.leap_month);
  } catch {
    return null;
  }
}
