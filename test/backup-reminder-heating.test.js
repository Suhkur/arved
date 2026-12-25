/* Heating, JSON backup/restore and monthly reminder tests. */
'use strict';
const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const Calc = require('../calc.js');

const base = {
    waterTariff: '2.31', hotTariff: '5.00', elecTariff: '0.24',
    prevWater: '100', currWater: '105.5',
    prevHot: '', currHot: '',
    prevElec: '1000', currElec: '1250'
};

describe('heating in computeReadings', () => {
    test('by area: rate x apartment area, included in total', () => {
        const s = Calc.computeReadings({
            ...base, heatingMode: 'area', heatingRate: '1.20', apartmentArea: '54.5'
        });
        assert.equal(s.heatingCost, 65.4);
        assert.equal(s.total, +(12.71 + 60 + 65.4).toFixed(2));
    });
    test('fixed monthly sum', () => {
        const s = Calc.computeReadings({ ...base, heatingMode: 'fixed', heatingFixed: '85.50' });
        assert.equal(s.heatingCost, 85.5);
        assert.equal(s.total, +(12.71 + 60 + 85.5).toFixed(2));
    });
    test('off/absent/garbage contributes 0, old data unaffected', () => {
        assert.equal(Calc.computeReadings(base).heatingCost, 0);
        assert.equal(Calc.computeReadings({ ...base, heatingMode: 'off', heatingFixed: '99' }).heatingCost, 0);
        assert.equal(Calc.computeReadings({
            ...base, heatingMode: 'area', heatingRate: '-2', apartmentArea: 'abc'
        }).heatingCost, 0);
        assert.equal(Calc.computeReadings({ ...base, heatingMode: 'fixed', heatingFixed: '-5' }).heatingCost, 0);
    });
    test('forecast/budget-free total: forecast uses history totals incl. heating', () => {
        const history = [
            { date: 'Декабрь 2026', total: 140 },
            { date: 'Ноябрь 2026', total: 120 }
        ];
        assert.equal(Calc.forecastNextPeriod(history).amount, 130);
    });
});

describe('CSV with heating, old formats still import', () => {
    const entry = {
        date: 'Декабрь 2026', prevWater: 100, currWater: 105.5, waterDiff: 5.5,
        prevElec: 1000, currElec: 1250, elecDiff: 250,
        waterTariff: 2.31, elecTariff: 0.24,
        heatingMode: 'area', heatingRate: 1.2, apartmentArea: 54.5,
        heatingCost: 65.4, total: 138.11
    };
    test('round-trip preserves heating by area', () => {
        const parsed = Calc.parseCsvHistory(Calc.historyToCsv([entry]));
        assert.equal(parsed.error, null);
        assert.deepEqual(parsed.entries, [entry]);
    });
    test('round-trip preserves fixed heating', () => {
        const fixed = {
            ...entry, heatingMode: 'fixed', heatingFixed: 85.5, heatingCost: 85.5,
            total: 158.21
        };
        delete fixed.heatingRate;
        delete fixed.apartmentArea;
        const parsed = Calc.parseCsvHistory(Calc.historyToCsv([fixed]));
        assert.equal(parsed.error, null);
        assert.deepEqual(parsed.entries, [fixed]);
    });
    test('old 21-column export (pre-heating) imports, no heating fields', () => {
        const headers = 'Период;Холодная вода, предыдущее (м³);Холодная вода, текущее (м³);Холодная вода, расход (м³);Тариф холодной воды (€/м³);Сумма за холодную воду (€);Горячая вода, предыдущее (м³);Горячая вода, текущее (м³);Горячая вода, расход (м³);Тариф горячей воды (€/м³);Сумма за горячую воду (€);Электричество, предыдущее (kWh);Электричество, текущее (kWh);Электричество, расход (kWh);Тариф электричества (€/kWh);Сумма за электричество (€);Тип тарифа электричества;Биржевая цена (€/kWh);Маржа продавца (€/kWh);Сетевая плата (€/kWh);Итого (€)';
        const csv = headers + '\nНоябрь 2026;100,000;105,500;5,500;2,31;12,71;;;;;;1000;1250;250;0,24;60,00;fixed;;;;72,71\n';
        const parsed = Calc.parseCsvHistory(csv);
        assert.equal(parsed.error, null);
        assert.equal(parsed.entries[0].heatingMode, undefined);
        assert.equal(parsed.entries[0].total, 72.71);
    });
    test('broken heating rows are skipped', () => {
        const csv = Calc.historyToCsv([entry]).replace('area;1,2;54,5', 'area;;54,5');
        const parsed = Calc.parseCsvHistory(csv);
        assert.equal(parsed.error, 'no-valid-rows');
        assert.equal(parsed.skipped, 1);
    });
});

describe('JSON backup serialize/parse', () => {
    const state = {
        history: [{
            id: '1', createdAt: 1, date: 'Декабрь 2026',
            prevWater: 100, currWater: 105.5, waterDiff: 5.5,
            prevElec: 1000, currElec: 1250, elecDiff: 250,
            waterTariff: 2.31, elecTariff: 0.24,
            heatingMode: 'area', heatingRate: 1.2, apartmentArea: 54.5,
            heatingCost: 65.4, total: 138.11
        }],
        inputs: {
            waterTariff: '2.31', elecTariffMode: 'exchange', heatingMode: 'area',
            heatingRate: '1.20', apartmentArea: '54.5', splitOpen: true, baseOpen: false, budgetGoal: '80', evil: 'x'
        },
        base: { water: '100', elec: '1000', hot: '' },
        lang: 'et', theme: 'light',
        reminder: { enabled: true, day: 25, lastDoneMonth: '2026-12' }
    };
    test('round-trip keeps everything, drops unknown keys', () => {
        const backup = Calc.serializeBackup(state, Date.UTC(2026, 11, 25));
        assert.equal(backup.app, 'arved');
        assert.equal(backup.version, 1);
        const parsed = Calc.parseBackup(JSON.stringify(backup));
        assert.equal(parsed.ok, true);
        assert.equal(parsed.skipped, 0);
        assert.deepEqual(parsed.data.history, state.history);
        assert.equal(parsed.data.inputs.heatingMode, 'area');
        assert.equal(parsed.data.inputs.splitOpen, 'true');
        assert.equal(parsed.data.inputs.baseOpen, 'false');
        assert.equal(parsed.data.inputs.budgetGoal, undefined);
        assert.equal(parsed.data.inputs.evil, undefined);
        assert.deepEqual(parsed.data.base, state.base);
        assert.equal(parsed.data.lang, 'et');
        assert.equal(parsed.data.theme, 'light');
        assert.deepEqual(parsed.data.reminder, state.reminder);
    });
    test('simple mode, hot-meter answer and signature theme round-trip', () => {
        const backup = Calc.serializeBackup({
            ...state, theme: 'signature',
            inputs: { ...state.inputs, simpleMode: true, hasHotMeter: false, onboardingOpen: false }
        });
        const parsed = Calc.parseBackup(JSON.stringify(backup));
        assert.equal(parsed.ok, true);
        assert.equal(parsed.data.theme, 'signature');
        assert.equal(parsed.data.inputs.simpleMode, 'true');
        assert.equal(parsed.data.inputs.hasHotMeter, 'false');
        assert.equal(parsed.data.inputs.onboardingOpen, 'false');
    });
    test('invalid JSON / foreign file / newer version rejected', () => {
        assert.equal(Calc.parseBackup('{oops').error, 'invalid-json');
        assert.equal(Calc.parseBackup('{"app":"other","data":{}}').error, 'not-arved-backup');
        assert.equal(Calc.parseBackup('[]').error, 'not-arved-backup');
        const newer = Calc.serializeBackup(state);
        newer.version = 99;
        assert.equal(Calc.parseBackup(JSON.stringify(newer)).error, 'newer-version');
    });
    test('broken history entries skipped and counted, good kept', () => {
        const backup = Calc.serializeBackup({
            ...state,
            history: [...state.history, { date: 'Bad', prevWater: 'x' }, null, { date: '' }]
        });
        const parsed = Calc.parseBackup(JSON.stringify(backup));
        assert.equal(parsed.ok, true);
        assert.equal(parsed.data.history.length, 1);
        assert.equal(parsed.skipped, 3);
    });
    test('settings coerced to known values', () => {
        const parsed = Calc.parseBackup(JSON.stringify({
            app: 'arved', version: 1,
            data: {
                history: [], inputs: { elecTariffMode: 'weird', heatingMode: 'weird' },
                lang: 'de', theme: 'blue', reminder: { enabled: 1, day: 99 }
            }
        }));
        assert.equal(parsed.ok, true);
        assert.equal(parsed.data.inputs.elecTariffMode, 'fixed');
        assert.equal(parsed.data.inputs.heatingMode, 'off');
        assert.equal(parsed.data.lang, 'ru');
        assert.equal(parsed.data.theme, 'dark');
        assert.equal(parsed.data.reminder.day, 28);
    });
});

describe('monthly reminder', () => {
    test('due on/after the day, not before, not when done this month', () => {
        assert.equal(Calc.reminderStatus(25, new Date(2026, 11, 24), '').due, false);
        assert.equal(Calc.reminderStatus(25, new Date(2026, 11, 25), '').due, true);
        assert.equal(Calc.reminderStatus(25, new Date(2026, 11, 26), '').due, true);
        assert.equal(Calc.reminderStatus(25, new Date(2026, 11, 26), '2026-12').due, false);
        assert.equal(Calc.reminderStatus(25, new Date(2027, 0, 26), '2026-12').due, true);
    });
    test('day clamped to 1..28, next date rolls over month/year', () => {
        assert.equal(Calc.reminderStatus(31, new Date(2026, 1, 1), '').day, 28);
        assert.equal(Calc.reminderStatus(0, new Date(2026, 1, 1), '').day, 1);
        const next = Calc.reminderStatus(25, new Date(2026, 11, 26), '').nextDate;
        assert.deepEqual([next.getFullYear(), next.getMonth(), next.getDate()], [2027, 0, 25]);
    });
    test('ics is a monthly recurring event with alarm, escaped text', () => {
        const ics = Calc.buildReminderIcs(25, 'Снять показания; счётчики',
            'Arved: вода, свет', new Date(2026, 11, 20, 12, 0, 0));
        assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
        assert.ok(ics.includes('DTSTART:20261225T100000'));
        assert.ok(ics.includes('RRULE:FREQ=MONTHLY;BYMONTHDAY=25'));
        assert.ok(ics.includes('SUMMARY:Снять показания\\; счётчики'));
        assert.ok(ics.includes('BEGIN:VALARM'));
        assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
    });
});

describe('other fixed costs + yearly total', () => {
    test('other costs included in total, garbage/negative -> 0', () => {
        const s = Calc.computeReadings({ ...base, otherCosts: '18.50' });
        assert.equal(s.otherCost, 18.5);
        assert.equal(s.total, +(12.71 + 60 + 18.5).toFixed(2));
        assert.equal(Calc.computeReadings({ ...base, otherCosts: '-3' }).otherCost, 0);
        assert.equal(Calc.computeReadings(base).otherCost, 0);
    });
    test('CSV round-trip preserves other costs, 25-col file imports', () => {
        const entry = {
            date: 'Декабрь 2026', prevWater: 100, currWater: 105.5, waterDiff: 5.5,
            prevElec: 1000, currElec: 1250, elecDiff: 250,
            waterTariff: 2.31, elecTariff: 0.24,
            otherCosts: 18.5, otherCost: 18.5, total: 91.21
        };
        const parsed = Calc.parseCsvHistory(Calc.historyToCsv([entry]));
        assert.equal(parsed.error, null);
        assert.deepEqual(parsed.entries, [entry]);
        const old25 = Calc.historyToCsv([entry])
            .replace('Other costs (€);', '')
            .replace(';18,50;91,21', ';91,21');
        const parsedOld = Calc.parseCsvHistory(old25);
        assert.equal(parsedOld.error, null);
        assert.equal(parsedOld.entries[0].otherCost, undefined);
    });
    test('yearlyTotal sums last 12 periods only', () => {
        const history = Array.from({ length: 14 }, (_, i) => ({ date: `P${i}`, total: 10 }));
        assert.deepEqual(Calc.yearlyTotal(history), { amount: 120, periodsUsed: 12 });
        assert.deepEqual(Calc.yearlyTotal(history.slice(0, 3)), { amount: 30, periodsUsed: 3 });
        assert.equal(Calc.yearlyTotal([]), null);
        assert.equal(Calc.yearlyTotal(null), null);
    });
});

describe('English language support', () => {
    const EN_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
        'July', 'August', 'September', 'October', 'November', 'December'];
    const RU_MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
        'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
    test('EN period labels parse and render, cross-language both ways', () => {
        assert.equal(Calc.nextPeriodName('December 2026', EN_MONTHS), 'January 2027');
        assert.equal(Calc.nextPeriodName('Декабрь 2026', EN_MONTHS), 'January 2027');
        assert.equal(Calc.nextPeriodName('December 2026', RU_MONTHS), 'Январь 2027');
        assert.equal(Calc.defaultPeriodName(EN_MONTHS, new Date(2026, 11, 25)), 'December 2026');
    });
    test('EN CSV headers round-trip (fallback headers are English)', () => {
        const entry = {
            date: 'December 2026', prevWater: 100, currWater: 105.5, waterDiff: 5.5,
            prevElec: 1000, currElec: 1250, elecDiff: 250,
            waterTariff: 2.31, elecTariff: 0.24, total: 72.71
        };
        const csv = Calc.historyToCsv([entry]);
        assert.ok(csv.includes('Period;Cold water prev'));
        const parsed = Calc.parseCsvHistory(csv);
        assert.equal(parsed.error, null);
        assert.deepEqual(parsed.entries, [entry]);
    });
    test('backup keeps en language', () => {
        const parsed = Calc.parseBackup(JSON.stringify(
            Calc.serializeBackup({ history: [], lang: 'en' })));
        assert.equal(parsed.ok, true);
        assert.equal(parsed.data.lang, 'en');
    });
});
