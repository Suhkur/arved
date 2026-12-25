/* CSV export tests for Arved. Run with `npm test` — plain Node
   (node:test + node:assert), no extra dependencies. */
'use strict';

const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const Calc = require('../calc.js');

// History entries exactly as handleSaveRecord() in index.html stores them,
// newest first.
const HISTORY = [
    {
        id: '2', createdAt: 2, date: 'Декабрь 2026',
        prevWater: 105.5, currWater: 110.25, waterDiff: 4.75,
        prevElec: 1250, currElec: 1490, elecDiff: 240,
        waterTariff: 2.31, elecTariff: 0.24, total: 68.57
    },
    {
        id: '1', createdAt: 1, date: 'Ноябрь 2026',
        prevWater: 100, currWater: 105.5, waterDiff: 5.5,
        prevElec: 1000, currElec: 1250, elecDiff: 250,
        waterTariff: 2.31, elecTariff: 0.24, total: 72.71
    }
];

function lines(csv) {
    return csv.replace(/^\uFEFF/, '').split('\r\n').filter(Boolean);
}

describe('historyToCsv', () => {
    test('starts with a UTF-8 BOM and uses CRLF line endings', () => {
        const csv = Calc.historyToCsv(HISTORY);
        assert.equal(csv.charCodeAt(0), 0xFEFF);
        assert.ok(csv.endsWith('\r\n'));
        assert.equal(csv.split('\r\n').length, 4); // header + 2 rows + trailing
    });

    test('semicolon delimiter, comma decimals, oldest period first', () => {
        const [header, nov, dec] = lines(Calc.historyToCsv(HISTORY));
        assert.equal(header.split(';').length, 12);
        // 5.5 m³ × 2.31 = 12.71 €, 250 kWh × 0.24 = 60.00 €
        assert.equal(nov, 'Ноябрь 2026;100,000;105,500;5,500;2,31;12,71;1000;1250;250;0,24;60,00;72,71');
        // 4.75 m³ × 2.31 = 10.97 €, 240 kWh × 0.24 = 57.60 €
        assert.equal(dec, 'Декабрь 2026;105,500;110,250;4,750;2,31;10,97;1250;1490;240;0,24;57,60;68,57');
    });

    test('localized headers are used when 12 labels are given', () => {
        const labels = ['Periood', 'Vesi eelmine', 'Vesi praegune', 'Vesi tarbimine',
            'Vee tariif', 'Vee summa', 'Elekter eelmine', 'Elekter praegune',
            'Elekter tarbimine', 'Elektri tariif', 'Elektri summa', 'Kokku'];
        const [header] = lines(Calc.historyToCsv(HISTORY, labels));
        assert.equal(header, labels.join(';'));
    });

    test('wrong number of labels falls back to default headers', () => {
        const [header] = lines(Calc.historyToCsv(HISTORY, ['only', 'two']));
        assert.ok(header.startsWith('Period;'));
    });

    test('empty history exports just the header row', () => {
        assert.equal(lines(Calc.historyToCsv([])).length, 1);
        assert.equal(lines(Calc.historyToCsv(null)).length, 1);
        assert.equal(lines(Calc.historyToCsv(undefined)).length, 1);
    });

    test('period labels with delimiter, quote or newline are quoted', () => {
        const csv = Calc.historyToCsv([
            { date: 'a;b"c\nd', prevWater: 1, currWater: 2, waterDiff: 1, prevElec: 3, currElec: 4, elecDiff: 1, total: 1 }
        ]);
        assert.ok(csv.includes('"a;b""c\nd";'));
    });

    test('period label that looks like a formula is neutralised', () => {
        const csv = Calc.historyToCsv([
            { date: '=SUM(A1:A9)', prevWater: 1, currWater: 2, waterDiff: 1, prevElec: 3, currElec: 4, elecDiff: 1, total: 1 }
        ]);
        assert.ok(lines(csv)[1].startsWith("'=SUM(A1:A9);"));
    });

    test('entry without tariffs gets empty tariff/cost cells, total kept', () => {
        const csv = Calc.historyToCsv([
            { date: 'Oktoober 2026', prevWater: 90, currWater: 95.25, waterDiff: 5.25, prevElec: 800, currElec: 1000, elecDiff: 200, total: 60.13 }
        ]);
        assert.equal(lines(csv)[1], 'Oktoober 2026;90,000;95,250;5,250;;;800;1000;200;;;60,13');
    });

    test('missing readings become empty cells, not NaN', () => {
        const csv = Calc.historyToCsv([{ date: 'Январь 2027' }]);
        assert.equal(lines(csv)[1], 'Январь 2027;;;;;;;;;;;');
        assert.ok(!csv.includes('NaN'));
    });

    test('does not mutate the history order', () => {
        const copy = HISTORY.slice();
        Calc.historyToCsv(HISTORY);
        assert.deepEqual(HISTORY, copy);
    });
});
