/* Hot water, exchange tariff and forecast tests. */
'use strict';
const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const Calc = require('../calc.js');

const base = {
    waterTariff: '2.31', hotTariff: '5.00', elecTariff: '0.24',
    prevWater: '100', currWater: '105.5',
    prevHot: '50', currHot: '52.25',
    prevElec: '1000', currElec: '1250'
};

describe('hot water in computeReadings', () => {
    test('hot diff/cost included in total', () => {
        const s = Calc.computeReadings(base);
        assert.equal(s.hotDiff, 2.25);
        assert.equal(s.hotCost, 11.25);
        assert.equal(s.hasHot, true);
        assert.equal(s.isComplete, true);
        assert.equal(s.total, +(12.71 + 11.25 + 60).toFixed(2));
    });
    test('both hot readings absent: optional, complete, zero', () => {
        const s = Calc.computeReadings({ ...base, prevHot: '', currHot: '' });
        assert.equal(s.hasHot, false);
        assert.equal(s.isComplete, true);
        assert.equal(s.hotCost, 0);
    });
    test('one hot reading only: incomplete', () => {
        assert.equal(Calc.computeReadings({ ...base, currHot: '' }).isComplete, false);
    });
    test('hot current below previous is an error, others unaffected', () => {
        const s = Calc.computeReadings({ ...base, currHot: '49' });
        assert.equal(s.hasHotError, true);
        assert.equal(s.hasError, true);
        assert.equal(s.hotCost, 0);
        assert.equal(s.waterCost, 12.71);
    });
    test('sanity warning for hot jump vs last hot entry', () => {
        const history = [{ waterDiff: 5, hotDiff: 2, elecDiff: 200 }];
        const issues = Calc.sanityIssues(5, 200, history, 6);
        assert.deepEqual(issues.map(i => [i.kind, i.type]), [['hot', 'jump']]);
        assert.deepEqual(Calc.sanityIssues(5, 200, [{ waterDiff: 5, elecDiff: 200 }], 6), []);
    });
    test('base + since move-in include hot', () => {
        assert.deepEqual(Calc.parseBase('100', '1000', { water: 0, elec: 0, hot: 0 }, '50'),
            { water: 100, elec: 1000, hot: 50 });
        assert.deepEqual(
            Calc.sinceMoveIn({ water: 100, elec: 1000, hot: 50 }, 110, 115, 1200, 1500, 55, 58.5),
            { water: 15, elec: 500, hot: 8.5 });
    });
});

describe('exchange electricity tariff', () => {
    test('effective tariff = spot + margin + network', () => {
        const s = Calc.computeReadings({
            ...base, elecTariffMode: 'exchange',
            spotPrice: '0.10', sellerMargin: '0.01', networkFee: '0.05'
        });
        assert.equal(s.eTariff, 0.16);
        assert.equal(s.elecCost, 40);
        assert.equal(s.elecTariffMode, 'exchange');
    });
    test('fixed mode ignores exchange components', () => {
        const s = Calc.computeReadings({ ...base, spotPrice: '9', sellerMargin: '9', networkFee: '9' });
        assert.equal(s.eTariff, 0.24);
        assert.equal(s.elecTariffMode, 'fixed');
    });
    test('negative/garbage components clamp to 0', () => {
        const s = Calc.computeReadings({
            ...base, elecTariffMode: 'exchange',
            spotPrice: '-1', sellerMargin: 'abc', networkFee: '0.05'
        });
        assert.equal(s.eTariff, 0.05);
    });
});

describe('CSV with hot + exchange, old CSV still imports', () => {
    const entry = {
        date: 'Декабрь 2026', prevWater: 100, currWater: 105.5, waterDiff: 5.5,
        prevHot: 50, currHot: 52.25, hotDiff: 2.25, hotTariff: 5,
        prevElec: 1000, currElec: 1250, elecDiff: 250,
        waterTariff: 2.31, elecTariff: 0.16, elecTariffMode: 'exchange',
        spotPrice: 0.1, sellerMargin: 0.01, networkFee: 0.05, total: 63.96
    };
    test('round-trip preserves hot and exchange fields', () => {
        const parsed = Calc.parseCsvHistory(Calc.historyToCsv([entry]));
        assert.equal(parsed.error, null);
        assert.deepEqual(parsed.entries, [entry]);
    });
    test('old 12-column RU export imports without hot/exchange', () => {
        const csv = 'Период;Вода, предыдущее (м³);Вода, текущее (м³);Вода, расход (м³);Тариф воды (€/м³);Сумма за воду (€);Электричество, предыдущее (kWh);Электричество, текущее (kWh);Электричество, расход (kWh);Тариф электричества (€/kWh);Сумма за электричество (€);Итого (€)\n' +
            'Ноябрь 2026;100,000;105,500;5,500;2,31;12,71;1000;1250;250;0,24;60,00;72,71\n';
        const parsed = Calc.parseCsvHistory(csv);
        assert.equal(parsed.error, null);
        assert.equal(parsed.entries[0].prevHot, undefined);
        assert.equal(parsed.entries[0].elecTariffMode, undefined);
        assert.equal(parsed.entries[0].total, 72.71);
    });
    test('partial hot readings in new format are skipped', () => {
        const csv = Calc.historyToCsv([entry]).replace('50,000;52,250', '50,000;');
        const parsed = Calc.parseCsvHistory(csv);
        assert.equal(parsed.error, 'no-valid-rows');
        assert.equal(parsed.skipped, 1);
    });
});

describe('forecastNextPeriod', () => {
    const hist = totals => totals.map((total, i) => ({ date: `Период ${i}`, total }));
    test('less than 2 usable periods -> null', () => {
        assert.equal(Calc.forecastNextPeriod([]), null);
        assert.equal(Calc.forecastNextPeriod(hist([50])), null);
        assert.equal(Calc.forecastNextPeriod(null), null);
        assert.equal(Calc.forecastNextPeriod(hist([50, 0])), null);
    });
    test('average of last 3 periods', () => {
        const f = Calc.forecastNextPeriod(hist([60, 70, 80, 1000]));
        assert.deepEqual(f, { amount: 70, basis: 'average', periodsUsed: 3 });
    });
    test('average of 2 when only 2 available', () => {
        assert.deepEqual(Calc.forecastNextPeriod(hist([60, 80])),
            { amount: 70, basis: 'average', periodsUsed: 2 });
    });
    test('same month last year wins over average', () => {
        const history = [
            { date: 'Декабрь 2026', total: 90 },
            { date: 'Ноябрь 2026', total: 80 },
            { date: 'Январь 2026', total: 55 }
        ];
        assert.deepEqual(Calc.forecastNextPeriod(history),
            { amount: 55, basis: 'same-month-last-year', periodsUsed: 1 });
    });
    test('ET labels work for same-month lookup', () => {
        const history = [
            { date: 'Detsember 2026', total: 90 },
            { date: 'November 2026', total: 80 },
            { date: 'Jaanuar 2026', total: 55 }
        ];
        assert.equal(Calc.forecastNextPeriod(history).amount, 55);
    });
});

describe('splitBill', () => {
    test('equal split sums exactly to total', () => {
        const parts = Calc.splitBill(100, [1, 1, 1]);
        assert.deepEqual(parts, [33.34, 33.33, 33.33]);
        assert.equal(+parts.reduce((a, b) => a + b, 0).toFixed(2), 100);
    });
    test('custom percentage shares', () => {
        assert.deepEqual(Calc.splitBill(90, [60, 40]), [54, 36]);
        assert.deepEqual(Calc.splitBill(10, [1, 2]), [3.33, 6.67]);
    });
    test('single person pays all, zero total splits to zeros', () => {
        assert.deepEqual(Calc.splitBill(42.5, [1]), [42.5]);
        assert.deepEqual(Calc.splitBill(0, [1, 1]), [0, 0]);
    });
    test('invalid input returns empty', () => {
        assert.deepEqual(Calc.splitBill(100, []), []);
        assert.deepEqual(Calc.splitBill(100, [0, -1, NaN]), []);
        assert.deepEqual(Calc.splitBill(-5, [1]), []);
        assert.deepEqual(Calc.splitBill('abc', [1]), []);
    });
});

describe('extractReadingFromText', () => {
    test('picks the longest digit sequence', () => {
        assert.equal(Calc.extractReadingFromText('m3 00123456 2026'), '123456');
        assert.equal(Calc.extractReadingFromText('123.456 kWh'), '123.456');
        assert.equal(Calc.extractReadingFromText('näit 00105,500'), '105.5');
    });
    test('no digits -> null', () => {
        assert.equal(Calc.extractReadingFromText('no numbers'), null);
        assert.equal(Calc.extractReadingFromText(''), null);
        assert.equal(Calc.extractReadingFromText(null), null);
        assert.equal(Calc.extractReadingFromText('12'), null);
    });
});

describe('budgetProgress', () => {
    test('under budget: remaining and percent', () => {
        assert.deepEqual(Calc.budgetProgress(60, 80, 70), {
            goal: 80, total: 60, forecast: 70, remaining: 20,
            percent: 75, forecastPercent: 88,
            status: 'under', forecastStatus: 'under'
        });
    });
    test('over budget, forecast over too', () => {
        const p = Calc.budgetProgress(95.5, 80, 100);
        assert.equal(p.remaining, -15.5);
        assert.equal(p.percent, 119);
        assert.equal(p.status, 'over');
        assert.equal(p.forecastStatus, 'over');
    });
    test('exactly at goal is under, no forecast is null-safe', () => {
        const p = Calc.budgetProgress(80, 80, null);
        assert.equal(p.status, 'under');
        assert.equal(p.remaining, 0);
        assert.equal(p.forecast, null);
        assert.equal(p.forecastPercent, null);
    });
    test('no/invalid goal -> null', () => {
        assert.equal(Calc.budgetProgress(60, ''), null);
        assert.equal(Calc.budgetProgress(60, 0), null);
        assert.equal(Calc.budgetProgress(60, -10), null);
        assert.equal(Calc.budgetProgress(60, 'abc'), null);
    });
});
