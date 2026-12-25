/* Calculation tests for Arved. Run with `npm test` — plain Node
   (node:test + node:assert), no extra dependencies. */
'use strict';

const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const Calc = require('../calc.js');

const RU_MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
    'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const ET_MONTHS = ['Jaanuar', 'Veebruar', 'Märts', 'Aprill', 'Mai', 'Juuni',
    'Juuli', 'August', 'September', 'Oktoober', 'November', 'Detsember'];

describe('fmtWater / fmtMoney', () => {
    test('water is shown with 3 decimals', () => {
        assert.equal(Calc.fmtWater(5), '5.000');
        assert.equal(Calc.fmtWater(5.1234), '5.123');
        assert.equal(Calc.fmtWater('2.5'), '2.500');
    });

    test('money is shown with 2 decimals', () => {
        assert.equal(Calc.fmtMoney(12), '12.00');
        assert.equal(Calc.fmtMoney(12.345), '12.35');
        assert.equal(Calc.fmtMoney(0), '0.00');
    });
});

describe('computeReadings', () => {
    const base = {
        waterTariff: '4.50', elecTariff: '0.20',
        prevWater: '100.000', currWater: '105.500',
        prevElec: '1000', currElec: '1250'
    };

    test('typical month: diffs, costs and total', () => {
        const s = Calc.computeReadings(base);
        assert.equal(s.waterDiff, 5.5);
        assert.equal(s.waterCost, 24.75);      // 5.5 m³ × 4.50 €
        assert.equal(s.elecDiff, 250);
        assert.equal(s.elecCost, 50);          // 250 kWh × 0.20 €
        assert.equal(s.total, 74.75);
        assert.equal(s.hasError, false);
        assert.equal(s.isComplete, true);
        assert.equal(s.wTariff, 4.5);
        assert.equal(s.eTariff, 0.2);
    });

    test('water diff is rounded to 3 decimals before pricing', () => {
        const s = Calc.computeReadings({ ...base, prevWater: '10.0004', currWater: '10.0016' });
        assert.equal(s.waterDiff, 0.001);
    });

    test('electricity diff is rounded to whole kWh', () => {
        const s = Calc.computeReadings({ ...base, prevElec: '1000.4', currElec: '1100.6' });
        assert.equal(s.elecDiff, 100);
        const s2 = Calc.computeReadings({ ...base, prevElec: '1000', currElec: '1100.5' });
        assert.equal(s2.elecDiff, 101); // Math.round halves up
    });

    test('costs are rounded to cents', () => {
        const s = Calc.computeReadings({
            waterTariff: '3.333', elecTariff: '0.123',
            prevWater: '0', currWater: '1',
            prevElec: '0', currElec: '10'
        });
        assert.equal(s.waterCost, 3.33);
        assert.equal(s.elecCost, 1.23);
        assert.equal(s.total, 4.56);
    });

    test('zero consumption costs nothing and is not an error', () => {
        const s = Calc.computeReadings({ ...base, currWater: '100', currElec: '1000' });
        assert.equal(s.waterDiff, 0);
        assert.equal(s.elecDiff, 0);
        assert.equal(s.total, 0);
        assert.equal(s.hasError, false);
        assert.equal(s.isComplete, true);
    });

    test('current below previous is an error and contributes 0', () => {
        const s = Calc.computeReadings({ ...base, currWater: '99', currElec: '900' });
        assert.equal(s.hasWaterError, true);
        assert.equal(s.hasElecError, true);
        assert.equal(s.hasError, true);
        assert.equal(s.waterDiff, 0);
        assert.equal(s.elecCost, 0);
        assert.equal(s.total, 0);
        assert.equal(s.isComplete, true); // filled in, just wrong
    });

    test('one bad meter does not zero the other', () => {
        const s = Calc.computeReadings({ ...base, currWater: '99' });
        assert.equal(s.hasWaterError, true);
        assert.equal(s.hasElecError, false);
        assert.equal(s.total, 50); // electricity only
    });

    test('missing readings: incomplete, zero diffs, no error', () => {
        const s = Calc.computeReadings({ ...base, currWater: '', currElec: '' });
        assert.equal(s.isComplete, false);
        assert.equal(s.hasError, false);
        assert.equal(s.waterDiff, 0);
        assert.equal(s.total, 0);
    });

    test('garbage input behaves like missing input', () => {
        const s = Calc.computeReadings({
            waterTariff: 'abc', elecTariff: '',
            prevWater: 'x', currWater: 'y', prevElec: '', currElec: '5'
        });
        assert.equal(s.wTariff, 0);
        assert.equal(s.eTariff, 0);
        assert.equal(s.isComplete, false);
        assert.equal(s.total, 0);
    });

    test('negative tariffs are clamped to 0', () => {
        const s = Calc.computeReadings({ ...base, waterTariff: '-4.50', elecTariff: '-1' });
        assert.equal(s.wTariff, 0);
        assert.equal(s.eTariff, 0);
        assert.equal(s.total, 0);
        assert.equal(s.waterDiff, 5.5); // consumption still counted
    });

    test('numeric (non-string) inputs work too', () => {
        const s = Calc.computeReadings({
            waterTariff: 2, elecTariff: 0.5,
            prevWater: 10, currWater: 13, prevElec: 100, currElec: 200
        });
        assert.equal(s.total, 6 + 50);
    });
});

describe('trendInfo', () => {
    test('increase: up arrow and rounded percent', () => {
        const t = Calc.trendInfo(150, 100);
        assert.equal(t.pct, 50);
        assert.equal(t.arrow, '▲');
        assert.equal(t.isUp, true);
        assert.equal(t.rounded, 50);
    });

    test('decrease: down arrow', () => {
        const t = Calc.trendInfo(80, 100);
        assert.equal(t.pct, -20);
        assert.equal(t.arrow, '▼');
        assert.equal(t.isUp, false);
        assert.equal(t.rounded, 20);
    });

    test('tiny change rounds to 0 (shown as ≈ 0%)', () => {
        assert.equal(Calc.trendInfo(100.4, 100).rounded, 0);
    });

    test('no comparison when either side is 0 or missing', () => {
        assert.equal(Calc.trendInfo(100, 0), null);
        assert.equal(Calc.trendInfo(0, 100), null);
        assert.equal(Calc.trendInfo(100, undefined), null);
        assert.equal(Calc.trendInfo(undefined, 100), null);
    });
});

describe('sanityIssues', () => {
    const history = [{ waterDiff: 5, elecDiff: 200 }]; // newest first

    test('normal consumption raises nothing', () => {
        assert.deepEqual(Calc.sanityIssues(6, 250, history), []);
    });

    test('3x the previous period is a jump (boundary inclusive)', () => {
        const issues = Calc.sanityIssues(15, 250, history);
        assert.equal(issues.length, 1);
        assert.equal(issues[0].kind, 'water');
        assert.equal(issues[0].type, 'jump');
        assert.equal(issues[0].factor, 3);
    });

    test('just under 3x is fine', () => {
        assert.deepEqual(Calc.sanityIssues(14.9, 599, history), []);
    });

    test('electricity jump is reported too', () => {
        const issues = Calc.sanityIssues(5, 1000, history);
        assert.deepEqual(issues.map(i => [i.kind, i.type, i.factor]), [['elec', 'jump', 5]]);
    });

    test('both meters can warn at once', () => {
        const issues = Calc.sanityIssues(20, 1000, history);
        assert.deepEqual(issues.map(i => i.kind), ['water', 'elec']);
    });

    test('hard thresholds without history: 200 m³ / 5000 kWh', () => {
        assert.deepEqual(Calc.sanityIssues(199.999, 4999, []), []);
        const issues = Calc.sanityIssues(200, 5000, []);
        assert.deepEqual(issues.map(i => [i.kind, i.type]), [['water', 'huge'], ['elec', 'huge']]);
    });

    test('jump takes precedence over huge', () => {
        const issues = Calc.sanityIssues(300, 250, history); // 60x and > 200
        assert.equal(issues.length, 1);
        assert.equal(issues[0].type, 'jump');
    });

    test('comparison uses newest entry with positive water diff', () => {
        const mixed = [
            { waterDiff: 0, elecDiff: 9999 },  // skipped
            { waterDiff: 5, elecDiff: 200 }
        ];
        assert.deepEqual(Calc.sanityIssues(6, 250, mixed), []);
        assert.equal(Calc.sanityIssues(15, 250, mixed)[0].type, 'jump');
    });

    test('zero or missing diffs never warn', () => {
        assert.deepEqual(Calc.sanityIssues(0, 0, history), []);
        assert.deepEqual(Calc.sanityIssues(NaN, undefined, history), []);
        assert.deepEqual(Calc.sanityIssues(5, 200, undefined), []);
    });
});

describe('parseBase', () => {
    test('parses typed values', () => {
        assert.deepEqual(Calc.parseBase('123.456', '7890', { water: 0, elec: 0 }),
            { water: 123.456, elec: 7890, hot: 0 });
    });

    test('empty/garbage fields fall back to defaults', () => {
        assert.deepEqual(Calc.parseBase('', 'abc', { water: 0, elec: 0 }),
            { water: 0, elec: 0, hot: 0 });
    });
});

describe('sinceMoveIn', () => {
    const base = { water: 100, elec: 1000 };

    test('consumption since move-in from current readings', () => {
        assert.deepEqual(Calc.sinceMoveIn(base, 110, 115.5, 1200, 1500),
            { water: 15.5, elec: 500, hot: null });
    });

    test('falls back to previous reading when current is missing', () => {
        assert.deepEqual(Calc.sinceMoveIn(base, 110, NaN, 1200, NaN),
            { water: 10, elec: 200, hot: null });
    });

    test('no base entered yet -> null (shown as —)', () => {
        assert.deepEqual(Calc.sinceMoveIn({ water: 0, elec: 0, hot: null }, 110, 115, 1200, 1500),
            { water: null, elec: null, hot: null });
    });

    test('reading below base -> null, not negative', () => {
        assert.deepEqual(Calc.sinceMoveIn(base, 90, 95, 900, 950),
            { water: null, elec: null, hot: null });
    });

    test('exactly at base is 0, still shown', () => {
        assert.deepEqual(Calc.sinceMoveIn(base, 100, 100, 1000, 1000),
            { water: 0, elec: 0, hot: null });
    });
});

describe('period names', () => {
    test('default period is the current month', () => {
        assert.equal(Calc.defaultPeriodName(RU_MONTHS, new Date(2026, 11, 25)), 'Декабрь 2026');
        assert.equal(Calc.defaultPeriodName(ET_MONTHS, new Date(2026, 0, 1)), 'Jaanuar 2026');
    });

    test('next period advances one month', () => {
        assert.equal(Calc.nextPeriodName('Декабрь 2026', RU_MONTHS), 'Январь 2027');
        assert.equal(Calc.nextPeriodName('Ноябрь 2026', RU_MONTHS), 'Декабрь 2026');
        assert.equal(Calc.nextPeriodName('Detsember 2026', ET_MONTHS), 'Jaanuar 2027');
    });

    test('extra whitespace in the label is tolerated', () => {
        assert.equal(Calc.nextPeriodName('  Март 2026 ', RU_MONTHS), 'Апрель 2026');
    });

    test('unparsable label falls back to next month after now', () => {
        const now = new Date(2026, 11, 25); // December
        assert.equal(Calc.nextPeriodName('25.12.2026', RU_MONTHS, now), 'Январь 2027');
        assert.equal(Calc.nextPeriodName('', RU_MONTHS, now), 'Январь 2027');
        assert.equal(Calc.nextPeriodName(null, RU_MONTHS, new Date(2026, 5, 15)), 'Июль 2026');
    });

    test('month name from the other language still parses', () => {
        // A label saved in one UI language must advance correctly after
        // switching to the other; the result uses the current language.
        const now = new Date(2026, 0, 10);
        assert.equal(Calc.nextPeriodName('Detsember 2025', RU_MONTHS, now), 'Январь 2026');
        assert.equal(Calc.nextPeriodName('Декабрь 2025', ET_MONTHS, now), 'Jaanuar 2026');
        assert.equal(Calc.nextPeriodName('Märts 2026', RU_MONTHS, now), 'Апрель 2026');
        assert.equal(Calc.nextPeriodName('Март 2026', ET_MONTHS, now), 'Aprill 2026');
    });
});

describe('chartLabel', () => {
    test('month + year shortens to 3 letters + 2-digit year', () => {
        assert.equal(Calc.chartLabel('Декабрь 2026'), 'Дек 26');
        assert.equal(Calc.chartLabel('Detsember 2026'), 'Det 26');
    });

    test('other labels are truncated to 6 chars', () => {
        assert.equal(Calc.chartLabel('25.12.2026'), '25.12.');
        assert.equal(Calc.chartLabel(''), '');
        assert.equal(Calc.chartLabel(null), '');
    });
});
