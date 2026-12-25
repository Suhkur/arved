/* CSV import tests for Arved. Run with `npm test` — plain Node
   (node:test + node:assert), no extra dependencies. */
'use strict';

const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const Calc = require('../calc.js');

const RU_HEADERS = ['Период', 'Холодная вода, предыдущее (м³)', 'Холодная вода, текущее (м³)',
    'Холодная вода, расход (м³)', 'Тариф холодной воды (€/м³)', 'Сумма за холодную воду (€)',
    'Горячая вода, предыдущее (м³)', 'Горячая вода, текущее (м³)',
    'Горячая вода, расход (м³)', 'Тариф горячей воды (€/м³)', 'Сумма за горячую воду (€)',
    'Электричество, предыдущее (kWh)', 'Электричество, текущее (kWh)',
    'Электричество, расход (kWh)', 'Тариф электричества (€/kWh)',
    'Сумма за электричество (€)', 'Тип тарифа электричества',
    'Биржевая цена (€/kWh)', 'Маржа продавца (€/kWh)', 'Сетевая плата (€/kWh)',
    'Тип отопления', 'Тариф отопления (€/м²)', 'Площадь квартиры (м²)',
    'Сумма за отопление (€)', 'Прочие расходы (€)', 'Итого (€)'];
const ET_HEADERS = ['Periood', 'Külm vesi, eelmine (m³)', 'Külm vesi, praegune (m³)',
    'Külm vesi, tarbimine (m³)', 'Külma vee tariif (€/m³)', 'Külma vee summa (€)',
    'Soe vesi, eelmine (m³)', 'Soe vesi, praegune (m³)',
    'Soe vesi, tarbimine (m³)', 'Sooja vee tariif (€/m³)', 'Sooja vee summa (€)',
    'Elekter, eelmine (kWh)', 'Elekter, praegune (kWh)',
    'Elekter, tarbimine (kWh)', 'Elektri tariif (€/kWh)',
    'Elektri summa (€)', 'Elektri tariifi tüüp',
    'Börsihind (€/kWh)', 'Müüja marginaal (€/kWh)', 'Võrgutasu (€/kWh)',
    'Kütte tüüp', 'Kütte tariif (€/m²)', 'Korteri pind (m²)',
    'Kütte summa (€)', 'Muud kulud (€)', 'Kokku (€)'];

// Newest first, exactly as stored.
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

function stripMeta(entry) {
    const { id, createdAt, ...rest } = entry;
    return rest;
}

describe('parseCsvHistory', () => {
    test('round-trip: history -> CSV -> parse gives the same entries', () => {
        for (const headers of [undefined, RU_HEADERS, ET_HEADERS]) {
            const parsed = Calc.parseCsvHistory(Calc.historyToCsv(HISTORY, headers));
            assert.equal(parsed.error, null);
            assert.equal(parsed.skipped, 0);
            // Export is oldest-first, so parsed order is reversed.
            assert.deepEqual(parsed.entries, HISTORY.slice().reverse().map(stripMeta));
        }
    });

    test('round-trip through merge restores newest-first history', () => {
        const parsed = Calc.parseCsvHistory(Calc.historyToCsv(HISTORY, RU_HEADERS));
        const merged = Calc.mergeHistory([], parsed.entries, 1000);
        assert.equal(merged.added, 2);
        assert.equal(merged.updated, 0);
        assert.deepEqual(merged.history.map(stripMeta), HISTORY.map(stripMeta));
    });

    test('entry without tariffs round-trips, total taken from file', () => {
        const history = [{
            date: 'Oktoober 2026', prevWater: 90, currWater: 95.25, waterDiff: 5.25,
            prevElec: 800, currElec: 1000, elecDiff: 200, total: 60.13
        }];
        const parsed = Calc.parseCsvHistory(Calc.historyToCsv(history, ET_HEADERS));
        assert.equal(parsed.error, null);
        assert.deepEqual(parsed.entries, history);
    });

    test('comma delimiter with dot decimals (US-locale re-save)', () => {
        const csv = [
            'Period,Water prev (m³),Water curr (m³),Water diff (m³),Water tariff (€/m³),Water cost (€),Electricity prev (kWh),Electricity curr (kWh),Electricity diff (kWh),Electricity tariff (€/kWh),Electricity cost (€),Total (€)',
            'November 2026,100.000,105.500,5.500,2.31,12.71,1000,1250,250,0.24,60.00,72.71'
        ].join('\n');
        const parsed = Calc.parseCsvHistory(csv);
        assert.equal(parsed.error, null);
        assert.equal(parsed.entries[0].currWater, 105.5);
        assert.equal(parsed.entries[0].total, 72.71);
    });

    test('tolerates whitespace, empty lines, trailing delimiter, spaced numbers', () => {
        const csv = '\uFEFF' + RU_HEADERS.join(';') + ';\r\n' +
            '\r\n' +
            '  Ноябрь 2026 ; 100,000 ;105,500;5,500;2,31;12,71;;;;;;1 000;1 250;250;0,24;60,00;fixed;;;;;;;;;72,71;\r\n' +
            '\n';
        const parsed = Calc.parseCsvHistory(csv);
        assert.equal(parsed.error, null);
        assert.equal(parsed.skipped, 0);
        assert.equal(parsed.entries.length, 1);
        assert.equal(parsed.entries[0].date, 'Ноябрь 2026');
        assert.equal(parsed.entries[0].prevElec, 1000);
        assert.equal(parsed.entries[0].currElec, 1250);
    });

    test('mixed decimal separators in one file', () => {
        const csv = RU_HEADERS.join(';') + '\n' +
            'Ноябрь 2026;100.000;105,500;5.500;2,31;12.71;;;;;;1000;1250;250;0.24;60,00;fixed;;;;;;;;;72.71\n';
        const parsed = Calc.parseCsvHistory(csv);
        assert.equal(parsed.error, null);
        assert.equal(parsed.entries[0].waterTariff, 2.31);
        assert.equal(parsed.entries[0].elecTariff, 0.24);
        assert.equal(parsed.entries[0].total, 72.71);
    });

    test('quoted period with delimiter, quote and newline survives', () => {
        const history = [{
            date: 'a;b"c\nd', prevWater: 1, currWater: 2, waterDiff: 1,
            prevElec: 3, currElec: 4, elecDiff: 1,
            waterTariff: 2, elecTariff: 0.5, total: 2.5
        }];
        const parsed = Calc.parseCsvHistory(Calc.historyToCsv(history, RU_HEADERS));
        assert.equal(parsed.error, null);
        assert.deepEqual(parsed.entries, history);
    });

    test('formula-neutralised period label is restored', () => {
        const csv = RU_HEADERS.join(';') + '\n' +
            "'=SUM(A1:A9);1,000;2,000;1,000;;;;;;;;3;4;1;;;;;;;;;;;;1,00\n";
        const parsed = Calc.parseCsvHistory(csv);
        assert.equal(parsed.error, null);
        assert.equal(parsed.entries[0].date, '=SUM(A1:A9)');
    });

    test('invalid rows are skipped and counted, valid rows kept', () => {
        const csv = RU_HEADERS.join(';') + '\n' +
            'Ноябрь 2026;100,000;105,500;5,500;2,31;12,71;;;;;;1000;1250;250;0,24;60,00;fixed;;;;;;;;;72,71\n' +
            'Декабрь 2026;105,500;100,000;-5,500;2,31;;;;;;;1250;1490;240;0,24;;fixed;;;;;;;;;68,57\n' + // curr < prev
            'Январь 2027;abc;110,000;5,000;2,31;;;;;;;1490;1700;210;0,24;;fixed;;;;;;;;;50,00\n' +        // garbage number
            ';110,000;115,000;5,000;2,31;;;;;;;1700;1900;200;0,24;;fixed;;;;;;;;;50,00\n' +              // no period
            'Февраль 2027;115,000;120,000;5,000;2,31;;;;;;;1900;2100;200;0,24;;fixed;;;;;;;;;50,00;extra\n'; // extra data
        const parsed = Calc.parseCsvHistory(csv);
        assert.equal(parsed.error, null);
        assert.equal(parsed.entries.length, 1);
        assert.equal(parsed.skipped, 4);
    });

    test('empty file and header-only file are clear errors', () => {
        assert.deepEqual(Calc.parseCsvHistory(''), { entries: [], skipped: 0, error: 'empty' });
        assert.deepEqual(Calc.parseCsvHistory('  \n \r\n'), { entries: [], skipped: 0, error: 'empty' });
        assert.deepEqual(Calc.parseCsvHistory(null), { entries: [], skipped: 0, error: 'empty' });
        const headerOnly = Calc.parseCsvHistory(RU_HEADERS.join(';') + '\r\n');
        assert.equal(headerOnly.error, 'no-valid-rows');
        assert.equal(headerOnly.skipped, 0);
    });

    test('missing or foreign headers reject the whole file', () => {
        const noHeader = 'Ноябрь 2026;100,000;105,500;5,500;2,31;12,71;;;;;;1000;1250;250;0,24;60,00;fixed;;;;;;;;;72,71\n';
        assert.equal(Calc.parseCsvHistory(noHeader).error, 'missing-header');
        assert.equal(Calc.parseCsvHistory('a;b;c\n1;2;3\n').error, 'missing-header');
        assert.equal(Calc.parseCsvHistory('hello world').error, 'missing-header');
    });

    test('all rows invalid -> no-valid-rows with skipped count', () => {
        const csv = ET_HEADERS.join(';') + '\n' +
            'November 2026;x;y;z;;;;;;;;;;;;;;;;;;;;;\n';
        const parsed = Calc.parseCsvHistory(csv);
        assert.equal(parsed.error, 'no-valid-rows');
        assert.equal(parsed.skipped, 1);
    });
});

describe('mergeHistory', () => {
    test('same period updates in place, keeping id/createdAt; others untouched', () => {
        const imported = [{
            date: 'ноябрь 2026', // case-insensitive period match
            prevWater: 100, currWater: 106, waterDiff: 6,
            prevElec: 1000, currElec: 1300, elecDiff: 300,
            waterTariff: 2.31, elecTariff: 0.24, total: 85.86
        }];
        const merged = Calc.mergeHistory(HISTORY, imported, 5000);
        assert.equal(merged.added, 0);
        assert.equal(merged.updated, 1);
        assert.equal(merged.history.length, 2);
        const nov = merged.history.find(x => x.id === '1');
        assert.equal(nov.currWater, 106);
        assert.equal(nov.createdAt, 1);
        assert.deepEqual(merged.history.find(x => x.id === '2'), HISTORY[0]);
    });

    test('new periods are added and result sorted newest-first', () => {
        const imported = [
            { date: 'Oktoober 2026', prevWater: 90, currWater: 100, waterDiff: 10, prevElec: 800, currElec: 1000, elecDiff: 200, total: 60 },
            { date: 'Январь 2027', prevWater: 110.25, currWater: 115, waterDiff: 4.75, prevElec: 1490, currElec: 1700, elecDiff: 210, total: 61 }
        ];
        const merged = Calc.mergeHistory(HISTORY, imported, 5000);
        assert.equal(merged.added, 2);
        assert.deepEqual(merged.history.map(x => x.date),
            ['Январь 2027', 'Декабрь 2026', 'Ноябрь 2026', 'Oktoober 2026']);
        assert.ok(merged.history[0].id.startsWith('import-'));
    });

    test('period repeated inside the file: later row wins', () => {
        const row = total => ({
            date: 'Март 2027', prevWater: 120, currWater: 125, waterDiff: 5,
            prevElec: 2100, currElec: 2300, elecDiff: 200, total
        });
        const merged = Calc.mergeHistory([], [row(50), row(55)], 5000);
        assert.equal(merged.added, 1);
        assert.equal(merged.updated, 1);
        assert.equal(merged.history.length, 1);
        assert.equal(merged.history[0].total, 55);
    });

    test('does not mutate existing or imported arrays', () => {
        const existing = HISTORY.map(x => ({ ...x }));
        const imported = [{ date: 'Январь 2027', prevWater: 1, currWater: 2, waterDiff: 1, prevElec: 3, currElec: 4, elecDiff: 1, total: 1 }];
        const merged = Calc.mergeHistory(existing, imported, 5000);
        assert.equal(existing.length, 2);
        assert.deepEqual(existing, HISTORY);
        assert.equal(imported[0].id, undefined);
        assert.equal(merged.history.length, 3);
    });

    test('empty import leaves history as-is', () => {
        const merged = Calc.mergeHistory(HISTORY, [], 5000);
        assert.equal(merged.added, 0);
        assert.equal(merged.updated, 0);
        assert.deepEqual(merged.history, HISTORY);
    });
});
