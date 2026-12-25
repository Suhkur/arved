/* ------------------------------------------------------------------
   Arved — pure calculation logic, shared by index.html and the tests
   in test/calc.test.js. No DOM, no storage, no dependencies: every
   function takes plain values and returns plain values, so the money
   math can be verified with `npm test` (plain Node, node:test).

   Loaded in the browser as a classic script before the app script in
   index.html (exposes window.ArvedCalc) and required from Node tests
   via module.exports. Keep it next to sw.js / index.html and listed
   in the service worker precache so the app still works offline.
   ------------------------------------------------------------------ */
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
    root.ArvedCalc = api;
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    // Форматирование чисел
    function fmtWater(num) {
        return Number(num).toFixed(3);
    }

    function fmtMoney(num) {
        return Number(num).toFixed(2);
    }

    /* Основной расчёт: расход и суммы по двум счётчикам.
       Inputs are the raw field values (strings or numbers), exactly as
       calculate() in index.html read them: tariffs are clamped to >= 0,
       an unparsable tariff counts as 0, water diff is rounded to 3
       decimals, electricity diff to whole kWh, costs and total to
       cents. A current reading below the previous one is an error and
       contributes 0; missing readings contribute 0 and make the result
       incomplete. */
    function computeReadings(input) {
        const wTariff = Math.max(0, parseFloat(input.waterTariff) || 0);
        const eTariff = Math.max(0, parseFloat(input.elecTariff) || 0);

        const pWater = parseFloat(input.prevWater);
        const cWater = parseFloat(input.currWater);
        const pElec = parseFloat(input.prevElec);
        const cElec = parseFloat(input.currElec);

        let waterDiff = 0;
        let waterCost = 0;
        let hasWaterError = false;

        if (!isNaN(pWater) && !isNaN(cWater)) {
            if (cWater < pWater) {
                hasWaterError = true;
            } else {
                waterDiff = +(cWater - pWater).toFixed(3);
                waterCost = +(waterDiff * wTariff).toFixed(2);
            }
        }

        let elecDiff = 0;
        let elecCost = 0;
        let hasElecError = false;

        if (!isNaN(pElec) && !isNaN(cElec)) {
            if (cElec < pElec) {
                hasElecError = true;
            } else {
                elecDiff = Math.round(cElec - pElec);
                elecCost = +(elecDiff * eTariff).toFixed(2);
            }
        }

        const total = +(waterCost + elecCost).toFixed(2);

        return {
            hasError: hasWaterError || hasElecError,
            hasWaterError,
            hasElecError,
            isComplete: !isNaN(pWater) && !isNaN(cWater) && !isNaN(pElec) && !isNaN(cElec),
            pWater, cWater, waterDiff, waterCost, wTariff,
            pElec, cElec, elecDiff, elecCost, eTariff,
            total
        };
    }

    /* Сравнение расхода с предыдущим сохранённым периодом.
       Returns null when there is nothing to compare (either side 0 or
       missing), otherwise the percent change and how renderTrend
       presents it. */
    function trendInfo(currentDiff, previousDiff) {
        if (!previousDiff || !currentDiff) return null;

        const pct = ((currentDiff - previousDiff) / previousDiff) * 100;
        return {
            pct,
            arrow: pct > 0 ? '▲' : '▼',
            isUp: pct > 0,
            rounded: Math.round(Math.abs(pct))
        };
    }

    /* Предупреждение о подозрительно большом расходе.
       Compared against the most recent history entry with a positive
       water diff (history is newest-first). A reading at least 3x the
       previous period is a 'jump'; otherwise a diff at or above the
       hard threshold (200 m³ water, 5000 kWh electricity) is 'huge'.
       Jump takes precedence when both apply. */
    function sanityIssues(waterDiff, elecDiff, historyData) {
        const last = (historyData || []).find(x => x.waterDiff > 0);
        const issues = [];

        const rules = [
            { kind: 'water', diff: waterDiff, prev: last ? Number(last.waterDiff) : 0, hard: 200 },
            { kind: 'elec', diff: elecDiff, prev: last ? Number(last.elecDiff) : 0, hard: 5000 }
        ];

        rules.forEach(rule => {
            if (!rule.diff || rule.diff <= 0) return;

            const factor = rule.prev > 0 ? rule.diff / rule.prev : 0;
            const jumped = rule.prev > 0 && factor >= 3;
            const huge = rule.diff >= rule.hard;

            if (jumped) {
                issues.push({ kind: rule.kind, type: 'jump', diff: rule.diff, prev: rule.prev, factor });
            } else if (huge) {
                issues.push({ kind: rule.kind, type: 'huge', diff: rule.diff, prev: rule.prev, hard: rule.hard });
            }
        });

        return issues;
    }

    // Показания при заселении: unparsable fields fall back to defaults.
    function parseBase(waterValue, elecValue, defaults) {
        const w = parseFloat(waterValue);
        const e = parseFloat(elecValue);
        return {
            water: isNaN(w) ? defaults.water : w,
            elec: isNaN(e) ? defaults.elec : e
        };
    }

    /* Расход с момента заселения. Uses the current reading when present,
       otherwise the previous one. A side is null (shown as "—") when the
       base is not positive or the result would be negative/missing. */
    function sinceMoveIn(base, pWater, cWater, pElec, cElec) {
        const waterNow = !isNaN(cWater) ? cWater : pWater;
        const elecNow = !isNaN(cElec) ? cElec : pElec;

        const sinceWater = isNaN(waterNow) ? NaN : waterNow - base.water;
        const sinceElec = isNaN(elecNow) ? NaN : elecNow - base.elec;

        return {
            water: (base.water > 0 && sinceWater >= 0) ? sinceWater : null,
            elec: (base.elec > 0 && sinceElec >= 0) ? sinceElec : null
        };
    }

    // Название текущего месяца на выбранном языке ("Декабрь 2026").
    function defaultPeriodName(months, now) {
        const date = now || new Date();
        return `${months[date.getMonth()]} ${date.getFullYear()}`;
    }

    /* Month names in both UI languages, for parsing saved labels only.
       A period saved while the UI was in one language must still parse
       after switching to the other, so parsing accepts RU and ET names
       regardless of the current language; the result is rendered in the
       caller's `months`. No name is shared between the two lists with a
       different meaning, so a flat lookup is unambiguous. */
    const MONTH_NAMES = [
        ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
            'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'],
        ['Jaanuar', 'Veebruar', 'Märts', 'Aprill', 'Mai', 'Juuni',
            'Juuli', 'August', 'September', 'Oktoober', 'November', 'Detsember']
    ];

    function monthIndex(name) {
        const wanted = name.trim().toLowerCase();
        for (const list of MONTH_NAMES) {
            const idx = list.findIndex(m => m.toLowerCase() === wanted);
            if (idx >= 0) return idx;
        }
        return -1;
    }

    /* Следующий период после сохранённой записи. Parses "<Month> <Year>"
       with the month name in either RU or ET (see MONTH_NAMES above);
       anything unparsable falls back to the month after `now`.
       December rolls over to January of next year. */
    function nextPeriodName(fromLabel, months, now) {
        const date = now || new Date();
        const raw = (fromLabel || '').trim();
        const spaceAt = raw.lastIndexOf(' ');

        if (spaceAt > 0) {
            const name = raw.slice(0, spaceAt);
            const year = parseInt(raw.slice(spaceAt + 1), 10);
            const idx = monthIndex(name);

            if (idx >= 0 && !isNaN(year)) {
                const nextIdx = (idx + 1) % 12;
                return `${months[nextIdx]} ${nextIdx === 0 ? year + 1 : year}`;
            }
        }

        const nextIdx = (date.getMonth() + 1) % 12;
        return `${months[nextIdx]} ${nextIdx === 0 ? date.getFullYear() + 1 : date.getFullYear()}`;
    }

    // Короткая подпись периода для графика: "Декабрь 2026" -> "Дек 26".
    function chartLabel(date) {
        const full = String(date || '');
        const m = full.match(/^([^\s]+)\s+(\d{4})$/);
        if (m) return `${m[1].slice(0, 3)} ${m[2].slice(2)}`;
        return full.slice(0, 6);
    }

    /* Экспорт истории в CSV.
       Format choices, for Excel/LibreOffice in RU/ET locales:
       - UTF-8 BOM up front, so Cyrillic and ä/ö/ü survive opening the
         file by double-click (Excel otherwise guesses a legacy codepage).
       - Semicolon delimiter with comma as the decimal separator, the
         combination those locales expect; a comma delimiter would make
         every decimal number split into two columns.
       - CRLF line endings, fields quoted when they contain the
         delimiter, a quote or a line break (quotes doubled, RFC 4180).
       - Text starting with = + - @ is prefixed with an apostrophe so a
         period label can never be interpreted as a spreadsheet formula.
       History is stored newest-first; the export is oldest-first so it
       reads chronologically. Per-meter costs are not stored in history
       entries, so they are recomputed exactly as computeReadings does
       (diff x tariff, rounded to cents); an entry without a tariff
       (older saves) gets empty tariff/cost cells rather than invented
       numbers. `labels` supplies the localized column headers. */
    const CSV_HEADERS_FALLBACK = [
        'Period',
        'Water prev (m³)', 'Water curr (m³)', 'Water diff (m³)',
        'Water tariff (€/m³)', 'Water cost (€)',
        'Electricity prev (kWh)', 'Electricity curr (kWh)',
        'Electricity diff (kWh)', 'Electricity tariff (€/kWh)',
        'Electricity cost (€)', 'Total (€)'
    ];

    function csvCell(value) {
        let text = value === null || value === undefined ? '' : String(value);
        if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
        if (/[";\r\n]/.test(text)) text = `"${text.replace(/"/g, '""')}"`;
        return text;
    }

    // Число с запятой как десятичным разделителем; пустая ячейка, если
    // значения нет. `decimals` фиксирует точность (вода 3, деньги 2);
    // без него лишние нули в конце отбрасываются (тарифы).
    function csvNum(value, decimals) {
        const num = Number(value);
        if (value === null || value === undefined || value === '' || !isFinite(num)) return '';
        let text = decimals === undefined
            ? String(Math.round(num * 10000) / 10000)
            : num.toFixed(decimals);
        return text.replace('.', ',');
    }

    function csvCost(diff, tariff) {
        const d = Number(diff);
        const t = Number(tariff);
        if (!isFinite(d) || tariff === null || tariff === undefined || tariff === '' || !isFinite(t)) return '';
        return csvNum(+(d * t).toFixed(2), 2);
    }

    function historyToCsv(historyData, labels) {
        const headers = (Array.isArray(labels) && labels.length === CSV_HEADERS_FALLBACK.length)
            ? labels
            : CSV_HEADERS_FALLBACK;
        const rows = [headers.map(csvCell).join(';')];

        (historyData || []).slice().reverse().forEach(item => {
            const entry = item || {};
            rows.push([
                csvCell(entry.date),
                csvNum(entry.prevWater, 3),
                csvNum(entry.currWater, 3),
                csvNum(entry.waterDiff, 3),
                csvNum(entry.waterTariff),
                csvCost(entry.waterDiff, entry.waterTariff),
                csvNum(entry.prevElec, 0),
                csvNum(entry.currElec, 0),
                csvNum(entry.elecDiff, 0),
                csvNum(entry.elecTariff),
                csvCost(entry.elecDiff, entry.elecTariff),
                csvNum(entry.total, 2)
            ].join(';'));
        });

        return '\uFEFF' + rows.join('\r\n') + '\r\n';
    }

    /* Импорт истории из CSV — обратная операция к historyToCsv.
       Accepts the exact export format (UTF-8 BOM, semicolon delimiter,
       comma decimals, CRLF, RFC 4180 quoting, RU or ET headers) and is
       tolerant about the rest: comma delimiter with dot decimals,
       mixed decimal separators, spaces as thousand separators, extra
       whitespace, empty lines and a trailing delimiter. Headers must
       be present (either language, regardless of UI language) — a
       file without a recognisable header row is rejected whole, so a
       random CSV can never half-import into the history.

       Returns { entries, skipped, error }:
       - entries: parsed history entries in file order (export writes
         oldest first), with the stored field names. id/createdAt are
         assigned by mergeHistory, not here.
       - skipped: data rows that were present but invalid (missing or
         unparsable readings, current below previous, wrong column
         count). Empty lines are not counted.
       - error: null, or 'empty' / 'missing-header' / 'no-valid-rows'
         when nothing could be imported at all.
       Per-meter cost columns are ignored (they are recomputed on
       export); diffs and total are recomputed from readings+tariffs
       exactly as computeReadings does when tariffs are present, and
       taken from the file when they are not (older entries). */
    const CSV_HEADERS_RU = [
        'Период', 'Вода, предыдущее (м³)', 'Вода, текущее (м³)', 'Вода, расход (м³)',
        'Тариф воды (€/м³)', 'Сумма за воду (€)', 'Электричество, предыдущее (kWh)',
        'Электричество, текущее (kWh)', 'Электричество, расход (kWh)',
        'Тариф электричества (€/kWh)', 'Сумма за электричество (€)', 'Итого (€)'
    ];
    const CSV_HEADERS_ET = [
        'Periood', 'Vesi, eelmine (m³)', 'Vesi, praegune (m³)', 'Vesi, tarbimine (m³)',
        'Vee tariif (€/m³)', 'Vee summa (€)', 'Elekter, eelmine (kWh)',
        'Elekter, praegune (kWh)', 'Elekter, tarbimine (kWh)',
        'Elektri tariif (€/kWh)', 'Elektri summa (€)', 'Kokku (€)'
    ];
    const CSV_HEADER_SETS = [CSV_HEADERS_FALLBACK, CSV_HEADERS_RU, CSV_HEADERS_ET];

    function normalizeHeader(cell) {
        return String(cell || '').replace(/^\uFEFF/, '').trim().toLowerCase();
    }

    function isCsvHeaderRow(cells) {
        if (!cells || cells.length < 2) return false;
        const normalized = cells.map(normalizeHeader);
        while (normalized.length > 0 && normalized[normalized.length - 1] === '') normalized.pop();
        return CSV_HEADER_SETS.some(set =>
            set.length === normalized.length &&
            set.every((header, i) => normalizeHeader(header) === normalized[i]));
    }

    // RFC 4180 tokenizer: quoted fields may contain the delimiter,
    // doubled quotes and line breaks. Returns an array of rows, each
    // an array of raw string cells.
    function tokenizeCsv(text, delimiter) {
        const rows = [];
        let row = [];
        let cell = '';
        let inQuotes = false;

        for (let i = 0; i < text.length; i++) {
            const ch = text[i];
            if (inQuotes) {
                if (ch === '"') {
                    if (text[i + 1] === '"') { cell += '"'; i++; }
                    else inQuotes = false;
                } else {
                    cell += ch;
                }
            } else if (ch === '"' && cell.trim() === '') {
                inQuotes = true;
                cell = '';
            } else if (ch === delimiter) {
                row.push(cell);
                cell = '';
            } else if (ch === '\n' || ch === '\r') {
                if (ch === '\r' && text[i + 1] === '\n') i++;
                row.push(cell);
                cell = '';
                rows.push(row);
                row = [];
            } else {
                cell += ch;
            }
        }
        if (cell !== '' || row.length > 0) {
            row.push(cell);
            rows.push(row);
        }
        return rows;
    }

    // Delimiter from the header line: whichever of ; or , appears more
    // often outside quotes. Export writes ; (RU/ET Excel), a file
    // re-saved by a US-locale spreadsheet comes back with ,.
    function detectCsvDelimiter(text) {
        const firstLine = text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)
            .find(line => line.trim() !== '') || '';
        let semicolons = 0;
        let commas = 0;
        let inQuotes = false;
        for (const ch of firstLine) {
            if (ch === '"') inQuotes = !inQuotes;
            else if (!inQuotes && ch === ';') semicolons++;
            else if (!inQuotes && ch === ',') commas++;
        }
        return commas > semicolons ? ',' : ';';
    }

    /* Число из CSV-ячейки: пробелы (включая неразрывные) — разделители
       тысяч, десятичный разделитель — запятая или точка; если есть оба,
       десятичный — последний. Пустая ячейка -> null, мусор -> NaN. */
    function parseCsvNumber(value) {
        let text = String(value === null || value === undefined ? '' : value)
            .replace(/[\s\u00A0\u202F]/g, '')
            .replace(/€$/, '');
        if (text === '') return null;
        if (text.includes(',') && text.includes('.')) {
            text = text.lastIndexOf(',') > text.lastIndexOf('.')
                ? text.replace(/\./g, '').replace(',', '.')
                : text.replace(/,/g, '');
        } else {
            text = text.replace(',', '.');
        }
        if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(text)) return NaN;
        return Number(text);
    }

    function csvRowToEntry(cells) {
        // Trailing delimiter / empty extra cells are fine; real extra
        // data means this is not our format.
        const trimmed = cells.slice();
        while (trimmed.length > 12 && trimmed[trimmed.length - 1].trim() === '') trimmed.pop();
        if (trimmed.length > 12) return null;
        while (trimmed.length < 12) trimmed.push('');

        let date = trimmed[0].trim();
        // Undo the formula neutralisation historyToCsv applies.
        if (/^'[=+\-@]/.test(date)) date = date.slice(1);
        if (date === '') return null;

        const num = i => parseCsvNumber(trimmed[i]);
        const prevWater = num(1);
        const currWater = num(2);
        const waterDiffFile = num(3);
        const waterTariff = num(4);
        const prevElec = num(6);
        const currElec = num(7);
        const elecDiffFile = num(8);
        const elecTariff = num(9);
        const totalFile = num(11);

        const required = [prevWater, currWater, waterDiffFile, prevElec, currElec, elecDiffFile, totalFile];
        if (required.some(v => v === null || isNaN(v) || v < 0)) return null;
        if (currWater < prevWater || currElec < prevElec) return null;
        if ((waterTariff !== null && (isNaN(waterTariff) || waterTariff < 0)) ||
            (elecTariff !== null && (isNaN(elecTariff) || elecTariff < 0))) return null;

        const entry = {
            date,
            prevWater,
            currWater,
            waterDiff: +(currWater - prevWater).toFixed(3),
            prevElec: Math.round(prevElec),
            currElec: Math.round(currElec),
            elecDiff: Math.round(currElec - prevElec)
        };
        if (waterTariff !== null) entry.waterTariff = waterTariff;
        if (elecTariff !== null) entry.elecTariff = elecTariff;

        // With both tariffs the total is recomputed exactly as
        // computeReadings does; without them the file's total stands.
        entry.total = (waterTariff !== null && elecTariff !== null)
            ? +(+(entry.waterDiff * waterTariff).toFixed(2) +
                +(entry.elecDiff * elecTariff).toFixed(2)).toFixed(2)
            : +totalFile.toFixed(2);
        return entry;
    }

    function parseCsvHistory(text) {
        const raw = String(text === null || text === undefined ? '' : text)
            .replace(/^\uFEFF/, '');
        if (raw.trim() === '') return { entries: [], skipped: 0, error: 'empty' };

        const rows = tokenizeCsv(raw, detectCsvDelimiter(raw))
            .filter(row => row.some(cell => cell.trim() !== ''));
        if (rows.length === 0) return { entries: [], skipped: 0, error: 'empty' };
        if (!isCsvHeaderRow(rows[0])) {
            return { entries: [], skipped: 0, error: 'missing-header' };
        }

        const entries = [];
        let skipped = 0;
        rows.slice(1).forEach(row => {
            const entry = csvRowToEntry(row);
            if (entry) entries.push(entry);
            else skipped++;
        });

        if (entries.length === 0) return { entries: [], skipped, error: 'no-valid-rows' };
        return { entries, skipped, error: null };
    }

    /* Ключ периода для сортировки истории (новые первыми, как хранится):
       "Декабрь 2026" / "Detsember 2026" в любом языке, а также даты
       вида 25.12.2026 и 2026-12-25. null — период не распознать. */
    function periodSortKey(label) {
        const raw = String(label || '').trim().replace(/\s+/g, ' ');
        const spaceAt = raw.lastIndexOf(' ');
        if (spaceAt > 0) {
            const idx = monthIndex(raw.slice(0, spaceAt));
            const year = parseInt(raw.slice(spaceAt + 1), 10);
            if (idx >= 0 && !isNaN(year)) return year * 12 + idx;
        }
        let m = raw.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
        if (m) return Number(m[3]) * 12 + (Number(m[2]) - 1);
        m = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
        if (m) return Number(m[1]) * 12 + (Number(m[2]) - 1);
        return null;
    }

    function normalizePeriodLabel(label) {
        return String(label || '').trim().replace(/\s+/g, ' ').toLowerCase();
    }

    /* Слияние импортированной истории с существующей. Existing history
       is never wiped: an imported entry replaces the existing entry
       with the same period label (keeping its id/createdAt), new
       periods are added, untouched periods stay. A period repeated
       inside the file itself: the later row wins. The result is
       sorted newest-first by period (unrecognisable labels keep their
       relative order at the end). Pure: inputs are not mutated;
       `now` is injectable for tests. */
    function mergeHistory(existing, imported, now) {
        const stamp = typeof now === 'number' ? now : Date.now();
        const result = (existing || []).map(item => ({ ...item }));
        const indexByPeriod = new Map();
        result.forEach((item, i) => indexByPeriod.set(normalizePeriodLabel(item.date), i));

        let added = 0;
        let updated = 0;
        (imported || []).forEach((entry, i) => {
            const key = normalizePeriodLabel(entry.date);
            if (indexByPeriod.has(key)) {
                const at = indexByPeriod.get(key);
                result[at] = { ...result[at], ...entry, id: result[at].id, createdAt: result[at].createdAt };
                updated++;
            } else {
                indexByPeriod.set(key, result.length);
                result.push({
                    id: `import-${stamp}-${i}`,
                    createdAt: stamp + i,
                    ...entry
                });
                added++;
            }
        });

        const decorated = result.map((item, i) => ({ item, i, key: periodSortKey(item.date) }));
        decorated.sort((a, b) => {
            if (a.key !== null && b.key !== null && a.key !== b.key) return b.key - a.key;
            if (a.key !== null && b.key === null) return -1;
            if (a.key === null && b.key !== null) return 1;
            return a.i - b.i;
        });

        return { history: decorated.map(d => d.item), added, updated };
    }

    return {
        fmtWater,
        fmtMoney,
        computeReadings,
        trendInfo,
        sanityIssues,
        parseBase,
        sinceMoveIn,
        defaultPeriodName,
        nextPeriodName,
        chartLabel,
        historyToCsv,
        parseCsvHistory,
        mergeHistory
    };
});
