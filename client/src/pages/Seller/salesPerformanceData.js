export function alignBuckets(rows) {
  const series = { current: [], previous: [] };
  for (const row of rows) series[row.period]?.push(row);
  for (const values of Object.values(series)) {
    values.sort((a, b) => Date.parse(a.bucket_at) - Date.parse(b.bucket_at));
  }
  return Array.from({ length: Math.max(series.current.length, series.previous.length) }, (_, index) => ({
    current: series.current[index] ?? null,
    previous: series.previous[index] ?? null,
  }));
}

export function bucketChange(current, previous) {
  if (!current || !previous) return null;
  const before = Number(previous.value);
  const difference = (Math.round(Number(current.value) * 100) - Math.round(before * 100)) / 100;
  return { difference, percent: before === 0 ? null : difference / before * 100 };
}

export function bucketsToCsv(buckets, timezone) {
  const lines = [['bucket', 'timezone', 'current_timestamp', 'current_order_value', 'previous_timestamp', 'previous_order_value', 'difference', 'percentage_change']];
  buckets.forEach(({ current, previous }, index) => {
    const change = bucketChange(current, previous);
    lines.push([index + 1, timezone, current?.bucket_at, current?.value, previous?.bucket_at, previous?.value,
      change?.difference.toFixed(2), change?.percent?.toFixed(2)]);
  });
  return lines.map((line) => line.map((value) => '"' + String(value ?? '').replaceAll('"', '""') + '"').join(',')).join('\r\n');
}
