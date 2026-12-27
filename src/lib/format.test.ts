import { describe, expect, it } from 'vitest';
import {
  formatBytes,
  formatDuration,
  formatElapsed,
  formatPercent,
  formatRelativeTime,
  formatTime,
  kindFromFilename,
} from './format';

describe('formatBytes', () => {
  it('formats invalid and negative values as an em dash', () => {
    expect(formatBytes(-1)).toBe('—');
    expect(formatBytes(Number.NaN)).toBe('—');
    expect(formatBytes(Number.POSITIVE_INFINITY)).toBe('—');
  });

  it('formats byte values below 1 KiB', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1)).toBe('1 B');
    expect(formatBytes(512.4)).toBe('512 B');
    expect(formatBytes(1023)).toBe('1023 B');
    expect(formatBytes(1023.6)).toBe('1024 B');
  });

  it('scales through KB, MB, GB and TB with precision tiers', () => {
    expect(formatBytes(1024)).toBe('1.00 KB');
    expect(formatBytes(1536)).toBe('1.50 KB');
    expect(formatBytes(10 * 1024)).toBe('10.0 KB');
    expect(formatBytes(100 * 1024)).toBe('100 KB');
    expect(formatBytes(1024 ** 2)).toBe('1.00 MB');
    expect(formatBytes(1024 ** 2 * 12.5)).toBe('12.5 MB');
    expect(formatBytes(1024 ** 3)).toBe('1.00 GB');
    expect(formatBytes(1024 ** 4)).toBe('1.00 TB');
  });

  it('keeps well-known binary rounding values deterministic', () => {
    expect(formatBytes(5 * 1024 ** 2)).toBe('5.00 MB');
    expect(formatBytes(20 * 1024 ** 3)).toBe('20.0 GB');
    expect(formatBytes(250 * 1024 ** 2)).toBe('250 MB');
  });
});

describe('formatDuration', () => {
  it('formats invalid and negative values as an em dash', () => {
    expect(formatDuration(-5)).toBe('—');
    expect(formatDuration(Number.NaN)).toBe('—');
    expect(formatDuration(Number.POSITIVE_INFINITY)).toBe('—');
  });

  it('formats sub-second durations in milliseconds', () => {
    expect(formatDuration(0)).toBe('0 ms');
    expect(formatDuration(12.4)).toBe('12 ms');
    expect(formatDuration(999)).toBe('999 ms');
    expect(formatDuration(999.6)).toBe('1000 ms');
  });

  it('formats seconds with one decimal below ten seconds', () => {
    expect(formatDuration(1000)).toBe('1.0 s');
    expect(formatDuration(1500)).toBe('1.5 s');
    expect(formatDuration(9500)).toBe('9.5 s');
    expect(formatDuration(9999)).toBe('10.0 s');
  });

  it('formats whole seconds from ten seconds up to a minute', () => {
    expect(formatDuration(10_000)).toBe('10 s');
    expect(formatDuration(12_600)).toBe('13 s');
    expect(formatDuration(59_000)).toBe('59 s');
  });

  it('formats minutes and seconds', () => {
    expect(formatDuration(60_000)).toBe('1m 00s');
    expect(formatDuration(90_000)).toBe('1m 30s');
    expect(formatDuration(3_599_000)).toBe('59m 59s');
  });

  it('formats hours and minutes', () => {
    expect(formatDuration(3_600_000)).toBe('1h 00m');
    expect(formatDuration(3_720_000)).toBe('1h 02m');
    expect(formatDuration(86_400_000)).toBe('24h 00m');
    expect(formatDuration(90_061_000)).toBe('25h 01m');
  });
});

describe('formatElapsed', () => {
  it('formats mm:ss and h:mm:ss clocks', () => {
    expect(formatElapsed(0)).toBe('0:00');
    expect(formatElapsed(7_000)).toBe('0:07');
    expect(formatElapsed(102_000)).toBe('1:42');
    expect(formatElapsed(3_600_000)).toBe('1:00:00');
    expect(formatElapsed(3_729_000)).toBe('1:02:09');
  });

  it('clamps negative values to zero and floors partial seconds', () => {
    expect(formatElapsed(-5000)).toBe('0:00');
    expect(formatElapsed(999)).toBe('0:00');
    expect(formatElapsed(1999)).toBe('0:01');
  });
});

describe('formatRelativeTime', () => {
  const now = Date.UTC(2026, 11, 27, 12, 0, 0);

  function ago(ms: number): string {
    return new Date(now - ms).toISOString();
  }

  it('returns an empty string for unparseable input', () => {
    expect(formatRelativeTime('not-a-date', now)).toBe('');
  });

  it('treats anything below 45 seconds (and future dates) as just now', () => {
    expect(formatRelativeTime(ago(0), now)).toBe('just now');
    expect(formatRelativeTime(ago(44_999), now)).toBe('just now');
    expect(formatRelativeTime(ago(-60_000), now)).toBe('just now');
  });

  it('formats minutes', () => {
    expect(formatRelativeTime(ago(45_000), now)).toBe('1m ago');
    expect(formatRelativeTime(ago(60_000), now)).toBe('1m ago');
    expect(formatRelativeTime(ago(5 * 60_000), now)).toBe('5m ago');
    expect(formatRelativeTime(ago(59 * 60_000), now)).toBe('59m ago');
  });

  it('formats hours', () => {
    expect(formatRelativeTime(ago(60 * 60_000), now)).toBe('1h ago');
    expect(formatRelativeTime(ago(5 * 3600_000), now)).toBe('5h ago');
    expect(formatRelativeTime(ago(23 * 3600_000), now)).toBe('23h ago');
  });

  it('formats days below a week', () => {
    expect(formatRelativeTime(ago(24 * 3600_000), now)).toBe('1d ago');
    expect(formatRelativeTime(ago(6 * 24 * 3600_000), now)).toBe('6d ago');
  });

  it('falls back to a short month/day for older dates', () => {
    const old = new Date(2026, 10, 15, 12, 0, 0);
    expect(formatRelativeTime(old.toISOString(), now)).toBe('Nov 15');
  });
});

describe('formatTime', () => {
  it('returns an empty string for invalid input', () => {
    expect(formatTime('nope')).toBe('');
  });

  it('formats a local 24h clock time', () => {
    const afternoon = new Date(2026, 0, 5, 14, 5, 0);
    expect(formatTime(afternoon.toISOString())).toBe('14:05');
    const morning = new Date(2026, 0, 5, 9, 7, 0);
    expect(formatTime(morning.toISOString())).toBe('09:07');
  });
});

describe('formatPercent', () => {
  it('formats fractions as percentages with requested precision', () => {
    expect(formatPercent(0)).toBe('0%');
    expect(formatPercent(0.5)).toBe('50%');
    expect(formatPercent(1)).toBe('100%');
    expect(formatPercent(0.1234, 1)).toBe('12.3%');
    expect(formatPercent(0.1234, 2)).toBe('12.34%');
    expect(formatPercent(-0.25)).toBe('-25%');
  });

  it('returns an em dash for non-finite values', () => {
    expect(formatPercent(Number.NaN)).toBe('—');
    expect(formatPercent(Number.POSITIVE_INFINITY)).toBe('—');
  });
});

describe('kindFromFilename', () => {
  it('maps CAD and 3D print files', () => {
    expect(kindFromFilename('bracket.step')).toBe('step');
    expect(kindFromFilename('bracket.stp')).toBe('step');
    expect(kindFromFilename('model.3mf')).toBe('3mf');
  });

  it('maps image formats to the png kind', () => {
    expect(kindFromFilename('render.png')).toBe('png');
    expect(kindFromFilename('photo.jpg')).toBe('png');
    expect(kindFromFilename('photo.jpeg')).toBe('png');
    expect(kindFromFilename('photo.webp')).toBe('png');
    expect(kindFromFilename('vector.svg')).toBe('png');
  });

  it('maps archive, data and document formats', () => {
    expect(kindFromFilename('bundle.zip')).toBe('zip');
    expect(kindFromFilename('table.csv')).toBe('csv');
    expect(kindFromFilename('report.pdf')).toBe('pdf');
    expect(kindFromFilename('readme.md')).toBe('md');
    expect(kindFromFilename('letter.doc')).toBe('doc');
    expect(kindFromFilename('letter.docx')).toBe('doc');
    expect(kindFromFilename('sheet.xls')).toBe('sheet');
    expect(kindFromFilename('sheet.xlsx')).toBe('sheet');
  });

  it('is case-insensitive', () => {
    expect(kindFromFilename('MODEL.STEP')).toBe('step');
    expect(kindFromFilename('Mesh.3MF')).toBe('3mf');
    expect(kindFromFilename('Image.PNG')).toBe('png');
    expect(kindFromFilename('Notes.Md')).toBe('md');
    expect(kindFromFilename('Data.CSV')).toBe('csv');
  });

  it('uses the last extension and maps unknown or missing extensions to other', () => {
    expect(kindFromFilename('a.b.3mf')).toBe('3mf');
    expect(kindFromFilename('file.txt')).toBe('other');
    expect(kindFromFilename('file.json')).toBe('other');
    expect(kindFromFilename('README')).toBe('other');
    expect(kindFromFilename('trailing.')).toBe('other');
    expect(kindFromFilename('')).toBe('other');
  });
});
